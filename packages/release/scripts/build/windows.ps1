param(
  [ValidateSet('windows-x64-msvc', 'windows-arm64-msvc')][string]$HostId = 'windows-x64-msvc',
  [Parameter(Mandatory = $true)][string]$CatalogDirectory,
  [Parameter(Mandatory = $true)][string]$OutputDirectory,
  [switch]$SkipDesktop,
  [switch]$IncrementalInference,
  [switch]$PortableOnly
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$toolchainArch = if ($HostId -eq 'windows-arm64-msvc') { 'arm64' } else { 'amd64' }
. (Join-Path $PSScriptRoot '../../../daemon-management/scripts/windows-toolchain.ps1') -Architecture $toolchainArch
$cmakeRoot = Join-Path $env:VSINSTALLDIR 'Common7\IDE\CommonExtensions\Microsoft\CMake'
$env:CMAKE_GENERATOR = 'Ninja'
$env:PATH = "$(Join-Path $cmakeRoot 'CMake\bin');$(Join-Path $cmakeRoot 'Ninja');$env:PATH"
if (-not $SkipDesktop) {
  $env:PATH = "${env:ProgramFiles(x86)}\NSIS;$env:PATH"
}
# npm's global Bun shim is bun.cmd / bun.ps1; resolve the real bun.exe when needed.
if (-not (Get-Command bun.exe -ErrorAction SilentlyContinue)) {
  $npmBun = Join-Path $env:APPDATA 'npm\node_modules\bun\bin\bun.exe'
  $userBun = Join-Path $env:USERPROFILE '.bun\bin\bun.exe'
  if (Test-Path -LiteralPath $npmBun) {
    $env:PATH = "$(Split-Path -Parent $npmBun);$env:PATH"
  } elseif (Test-Path -LiteralPath $userBun) {
    $env:PATH = "$(Split-Path -Parent $userBun);$env:PATH"
  }
}
$requiredTools = @('cmake.exe', 'ninja.exe', 'node.exe', 'bun.exe', 'cargo.exe')
if (-not $SkipDesktop) { $requiredTools += 'makensis.exe' }
foreach ($tool in $requiredTools) {
  Get-Command $tool -ErrorAction Stop | Out-Null
}
# Prefer PowerShell 7 when present; Windows PowerShell 5.1 is enough for this driver.
if (-not (Get-Command pwsh.exe -ErrorAction SilentlyContinue) -and -not (Get-Command powershell.exe -ErrorAction SilentlyContinue)) {
  throw 'PowerShell is required (pwsh.exe or powershell.exe).'
}

# Node-API headers are a workspace dependency; the matching Windows import library
# is a build input, never an installed application dependency.
$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..\..\..'))
$inputDirectory = Join-Path ([IO.Path]::GetTempPath()) ('magnitude-windows-build-' + [guid]::NewGuid())
New-Item -ItemType Directory $inputDirectory | Out-Null
$previousLibrary = $env:MAGNITUDE_NODE_LIBRARY
try {
  if ($env:MAGNITUDE_WINDOWS_DISTRIBUTION -eq 'artifact-signing') {
    . (Join-Path $PSScriptRoot 'windows-signing-setup.ps1') -Directory $inputDirectory
  }
  $nodeVersion = (& node.exe -p process.versions.node).Trim()
  if ($LASTEXITCODE -ne 0) { throw 'Could not determine the Node build version.' }
  $nodeArch = if ($HostId -eq 'windows-arm64-msvc') { 'win-arm64' } else { 'win-x64' }
  $nodeBase = "https://nodejs.org/download/release/v$nodeVersion"
  $cacheDirectory = Join-Path $repoRoot ("inference\target\node-lib\v$nodeVersion-$nodeArch")
  $cachedLibrary = Join-Path $cacheDirectory 'node.lib'
  $library = Join-Path $inputDirectory 'node.lib'
  if (-not (Test-Path -LiteralPath $cachedLibrary)) {
    New-Item -ItemType Directory -Force -Path $cacheDirectory | Out-Null
    $download = Join-Path $cacheDirectory 'node.lib.download'
    Invoke-WebRequest -UseBasicParsing "$nodeBase/$nodeArch/node.lib" -OutFile $download
    $checksums = (Invoke-WebRequest -UseBasicParsing "$nodeBase/SHASUMS256.txt").Content
    $checksumPattern = '(?m)^([a-f0-9]{64})\s+' + [regex]::Escape($nodeArch) + '/node\.lib\r?$'
    $checksum = [regex]::Match($checksums, $checksumPattern)
    if (!$checksum.Success -or (Get-FileHash $download -Algorithm SHA256).Hash.ToLowerInvariant() -ne $checksum.Groups[1].Value) {
      Remove-Item -LiteralPath $download -Force -ErrorAction SilentlyContinue
      throw 'Node import library integrity check failed.'
    }
    Move-Item -LiteralPath $download -Destination $cachedLibrary -Force
  }
  Copy-Item -LiteralPath $cachedLibrary -Destination $library -Force
  $env:MAGNITUDE_NODE_LIBRARY = $library
  if (Get-Command sccache -ErrorAction SilentlyContinue) {
    try { & sccache --start-server } catch {}
  }
  $hostArgs = @((Join-Path $PSScriptRoot 'host.ts'), $HostId, $CatalogDirectory, $OutputDirectory)
  if ($SkipDesktop) { $hostArgs += '--skip-desktop' }
  if ($IncrementalInference) { $hostArgs += '--incremental-inference' }
  if ($PortableOnly) { $hostArgs += '--portable-only' }
  & bun.exe @hostArgs
  if ($LASTEXITCODE -ne 0) { throw "Windows host build failed with exit $LASTEXITCODE." }
} finally {
  if (Get-Command sccache -ErrorAction SilentlyContinue) {
    try { & sccache --show-stats } catch {}
  }
  $env:MAGNITUDE_NODE_LIBRARY = $previousLibrary
  Remove-Item -LiteralPath $inputDirectory -Recurse -Force
}
