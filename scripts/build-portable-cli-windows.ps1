<#
.SYNOPSIS
  One-click Windows CLI-only portable build (skips Desktop / NSIS).

.DESCRIPTION
  Builds via windows.ps1 into release/<host>/, stages a MAGNITUDE_HOME layout under
  release/portable-windows (or -PortableRoot), then deletes the host tarball directory.
  The only deliverable is the portable tree. Skips Electron Desktop / NSIS; the CLI-only
  payload does not include update-configuration.json / update-trust.json.
  run-portable.cmd uses %~dp0 so the tree is relocatable.

.EXAMPLE
  pwsh -File scripts/build-portable-cli-windows.ps1

.EXAMPLE
  pwsh -File scripts/build-portable-cli-windows.ps1 -PortableRoot D:\MagnitudeRuntime
#>
param(
  [ValidateSet('windows-x64-msvc', 'windows-arm64-msvc')][string]$HostId = 'windows-x64-msvc',
  [string]$PortableRoot = '',
  [string]$ModelsDirectory = '',
  [switch]$SkipCatalogBundle
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
Set-Location $repoRoot

if (-not $PortableRoot) {
  $PortableRoot = Join-Path $repoRoot 'release\portable-windows'
}
$PortableRoot = [IO.Path]::GetFullPath($PortableRoot)
$output = Join-Path $repoRoot ("release\" + $HostId)
$catalog = Join-Path $repoRoot 'inference\target\catalog-inputs'

Write-Host "==> Repo: $repoRoot"
Write-Host "==> Host: $HostId"
Write-Host "==> Output: $output"
Write-Host "==> Portable root: $PortableRoot"

function Resolve-BunExe {
  # Prefer the official installer (~/.bun, typically 1.4.x) over a stale npm global
  # shim (%APPDATA%\npm → often an older bun.exe still first on PATH).
  $candidates = [System.Collections.Generic.List[string]]::new()
  $userBun = Join-Path $env:USERPROFILE '.bun\bin\bun.exe'
  if (Test-Path -LiteralPath $userBun) { [void]$candidates.Add($userBun) }
  $direct = Get-Command bun.exe -ErrorAction SilentlyContinue
  if ($direct -and $direct.Source -and (Test-Path -LiteralPath $direct.Source)) {
    [void]$candidates.Add($direct.Source)
  }
  $npmBun = Join-Path $env:APPDATA 'npm\node_modules\bun\bin\bun.exe'
  if (Test-Path -LiteralPath $npmBun) { [void]$candidates.Add($npmBun) }

  $seen = @{}
  foreach ($path in $candidates) {
    if ($seen.ContainsKey($path)) { continue }
    $seen[$path] = $true
    try {
      $ver = (& $path -v).Trim()
      if ($ver -like '1.4.*') { return $path }
    } catch { }
  }
  if ($candidates.Count -gt 0) { return $candidates[0] }
  throw 'bun.exe not found. Install Bun 1.4.x (https://bun.sh) or ensure ~/.bun\bin is on PATH.'
}

$bunExe = Resolve-BunExe
$env:PATH = "$(Split-Path -Parent $bunExe);$env:PATH"
Write-Host "==> Bun: $bunExe"

# Bun 1.4.2 is the workspace packageManager; warn if mismatched.
$bunVersion = (& $bunExe -v).Trim()
if ($bunVersion -notlike '1.4.*') {
  Write-Warning "Workspace expects Bun 1.4.x (packageManager bun@1.4.2); found $bunVersion. Continue at your own risk."
}

Write-Host '==> bun install'
& $bunExe install --frozen-lockfile
if ($LASTEXITCODE -ne 0) { throw "bun install failed with exit $LASTEXITCODE" }

if (-not $SkipCatalogBundle) {
  Write-Host '==> catalog bundle'
  & $bunExe run icn:catalog:build-bundle
  if ($LASTEXITCODE -ne 0) { throw "catalog:build-bundle failed with exit $LASTEXITCODE" }
}

Write-Host '==> Windows CLI-only host build (--skip-desktop)'
$shell = if (Get-Command pwsh.exe -ErrorAction SilentlyContinue) { 'pwsh.exe' } else { 'powershell.exe' }
& $shell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $repoRoot 'packages\release\scripts\build\windows.ps1') `
  -HostId $HostId `
  -CatalogDirectory $catalog `
  -OutputDirectory $output `
  -SkipDesktop
if ($LASTEXITCODE -ne 0) { throw "windows.ps1 failed with exit $LASTEXITCODE" }

$archive = Join-Path $output ("magnitude-cli-only-" + $HostId + '.tar.gz')
if (-not (Test-Path -LiteralPath $archive)) {
  throw "CLI-only archive missing: $archive"
}

$versionJson = Get-Content -Raw (Join-Path $repoRoot 'packages\launcher\package.json') | ConvertFrom-Json
$version = [string]$versionJson.version
if (-not $version) { throw 'packages/launcher/package.json has no version' }

$cliVersionDir = Join-Path $PortableRoot ("cli\" + $version)
Write-Host "==> Staging portable layout at $PortableRoot"
New-Item -ItemType Directory -Force -Path (Join-Path $PortableRoot '.magnitude') | Out-Null
# Replace the version folder so stale Desktop-only files (update-*.json) never linger.
if (Test-Path -LiteralPath $cliVersionDir) {
  Remove-Item -LiteralPath $cliVersionDir -Recurse -Force
}
New-Item -ItemType Directory -Force -Path $cliVersionDir | Out-Null

# Prefer tar.exe (Windows 10+); fall back to bun.
$stageTmp = Join-Path $PortableRoot ('.stage-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $stageTmp | Out-Null
try {
  & tar.exe -xzf $archive -C $stageTmp
  if ($LASTEXITCODE -ne 0) { throw "tar extract failed with exit $LASTEXITCODE" }
  Get-ChildItem -LiteralPath $stageTmp -Force | ForEach-Object {
    Move-Item -LiteralPath $_.FullName -Destination (Join-Path $cliVersionDir $_.Name)
  }
} finally {
  Remove-Item -LiteralPath $stageTmp -Recurse -Force -ErrorAction SilentlyContinue
}

# Stage the inference engine locally so portable never HTTP-fetches icn-base from GitHub Releases.
$icnArchive = Join-Path $output ("magnitude-icn-base-" + $HostId + '.tar.gz')
$engineDir = Join-Path $PortableRoot '.magnitude\engine'
if (-not (Test-Path -LiteralPath $icnArchive)) {
  throw "ICN base archive missing (required for portable Installation binarySource): $icnArchive"
}
Write-Host "==> Staging local engine at $engineDir"
if (Test-Path -LiteralPath $engineDir) {
  Remove-Item -LiteralPath $engineDir -Recurse -Force
}
New-Item -ItemType Directory -Force -Path $engineDir | Out-Null
& tar.exe -xzf $icnArchive -C $engineDir
if ($LASTEXITCODE -ne 0) { throw "icn-base extract failed with exit $LASTEXITCODE" }
$icnArtifact = Join-Path $output ("icn-base-" + $HostId + '.artifact.json')
$nativeBuild = 'portable'
if (Test-Path -LiteralPath $icnArtifact) {
  $artifact = Get-Content -Raw -LiteralPath $icnArtifact | ConvertFrom-Json
  if ($artifact.nativeBuild) { $nativeBuild = [string]$artifact.nativeBuild }
  elseif ($artifact.PSObject.Properties['nativeBuild']) { $nativeBuild = [string]$artifact.nativeBuild }
}
# Match packages/icn IcnInstallationDeclaration (schemaVersion + nativeBuild).
("{`"nativeBuild`":`"$nativeBuild`",`"schemaVersion`":1}`n") | Set-Content -LiteralPath (Join-Path $engineDir 'installation.json') -Encoding ascii -NoNewline

# Windows official layout: cli\current is a one-line version file (not a symlink).
$currentPointer = Join-Path $PortableRoot 'cli\current'
if (Test-Path -LiteralPath $currentPointer) {
  Remove-Item -LiteralPath $currentPointer -Recurse -Force
}
Set-Content -LiteralPath $currentPointer -Value $version -NoNewline -Encoding ascii

# Shippable .magnitude: engine (already staged) + minimal config + empty models/.
# Drop runtime residue from prior runs under the same PortableRoot (cache/logs/state/sqlite).
$magnitudeDir = Join-Path $PortableRoot '.magnitude'
foreach ($name in @('cache', 'logs', 'state', 'chats.sqlite', 'serving-usage.sqlite')) {
  $stale = Join-Path $magnitudeDir $name
  if (Test-Path -LiteralPath $stale) {
    Remove-Item -LiteralPath $stale -Recurse -Force
  }
}
New-Item -ItemType Directory -Force -Path (Join-Path $magnitudeDir 'models') | Out-Null

# Fresh portable config only (no machine-specific paths inherited from a previous serve).
$configPath = Join-Path $magnitudeDir 'config.json'
$config = [ordered]@{
  autoDownloadUpdates = $false
}
if ($ModelsDirectory) {
  $config.modelsDirectory = [IO.Path]::GetFullPath($ModelsDirectory)
}
($config | ConvertTo-Json -Depth 5) + "`n" | Set-Content -LiteralPath $configPath -Encoding utf8

# Relocatable helper: paths inherit from this script's directory (no baked absolutes).
# Models directory from -ModelsDirectory lives only in config.json when set at build time.
$envExample = @"
@echo off
setlocal
REM Portable Magnitude CLI — start serve via magnitude-launcher.exe (Job containment).
REM MAGNITUDE_HOME is this script's folder so the tree can be moved freely.
set "MAGNITUDE_HOME=%~dp0"
if "%MAGNITUDE_HOME:~-1%"=="\" set "MAGNITUDE_HOME=%MAGNITUDE_HOME:~0,-1%"

set "MAGNITUDE_PORTABLE=1"
set "MAGNITUDE_MANUAL_MODEL_WORK=1"
set "MAGNITUDE_DISABLE_EXTERNAL_MODEL_DISCOVERY=1"
set "MAGNITUDE_DISABLE_HF_HUB=1"
set "MAGNITUDE_DATA_DIR=%MAGNITUDE_HOME%\.magnitude"
set "MAGNITUDE_ICN_PATH=%MAGNITUDE_DATA_DIR%\engine\installation.json"
REM Optional: set MAGNITUDE_MODELS_DIR before calling, or set modelsDirectory in .magnitude\config.json

if not exist "%MAGNITUDE_HOME%\cli\current" (
  echo Missing cli\current under %MAGNITUDE_HOME%
  exit /b 1
)
set /p MAG_CLI_VER=<"%MAGNITUDE_HOME%\cli\current"
set "MAG_LAUNCHER=%MAGNITUDE_HOME%\cli\%MAG_CLI_VER%\magnitude-launcher.exe"
if not exist "%MAG_LAUNCHER%" (
  echo Missing launcher: %MAG_LAUNCHER%
  exit /b 1
)

"%MAG_LAUNCHER%" --version
if "%~1"=="" (
  "%MAG_LAUNCHER%" serve
) else (
  "%MAG_LAUNCHER%" %*
)
"@
Set-Content -LiteralPath (Join-Path $PortableRoot 'run-portable.cmd') -Value $envExample -Encoding ascii

# Do not bake an absolute magnitude-home sidecar; MAGNITUDE_HOME from run-portable.cmd is authoritative.
$launcherHome = Join-Path $cliVersionDir 'magnitude-home'
if (Test-Path -LiteralPath $launcherHome) {
  Remove-Item -LiteralPath $launcherHome -Force
}

# Keep only CLI-only payload files in the version folder (drop any leftover Desktop / install sidecars).
$keepCli = @(
  'magnitude.exe',
  'magnitude-service.exe',
  'magnitude-launcher.exe',
  'desktop-host.node',
  'LICENSE'
)
Get-ChildItem -LiteralPath $cliVersionDir -Force | Where-Object {
  $keepCli -notcontains $_.Name
} | ForEach-Object {
  Remove-Item -LiteralPath $_.FullName -Recurse -Force
}

Write-Host "==> Removing intermediate host artifacts at $output (deliverable is the portable tree only)"
if (Test-Path -LiteralPath $output) {
  Remove-Item -LiteralPath $output -Recurse -Force
}

Write-Host ''
Write-Host 'Portable CLI ready.'
Write-Host "  Deliverable: $PortableRoot"
Write-Host "  Helper: $PortableRoot\run-portable.cmd (relocatable; double-click or run with args)"
Write-Host "  Data: $PortableRoot\.magnitude"
Write-Host 'See docs/portable.md'
