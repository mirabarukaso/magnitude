<#
.SYNOPSIS
  Shared staging for the portable Windows MAGNITUDE_HOME layout.

.DESCRIPTION
  Dot-sourced by the incremental and release portable build scripts. Expects
  $repoRoot, $HostId, $PortableRoot, $output, and optional $ModelsDirectory.
#>

function Stage-PortableWindowsLayout {
  param(
    [Parameter(Mandatory = $true)][string]$RepoRoot,
    [Parameter(Mandatory = $true)][ValidateSet('windows-x64-msvc', 'windows-arm64-msvc')][string]$HostId,
    [Parameter(Mandatory = $true)][string]$HostOutput,
    [Parameter(Mandatory = $true)][string]$PortableRoot,
    [string]$ModelsDirectory = ''
  )

  $archive = Join-Path $HostOutput ("magnitude-cli-only-" + $HostId + '.tar.gz')
  if (-not (Test-Path -LiteralPath $archive)) {
    throw "CLI-only archive missing: $archive"
  }

  $versionJson = Get-Content -Raw (Join-Path $RepoRoot 'packages\launcher\package.json') | ConvertFrom-Json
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

  # Prefer tar.exe (Windows 10+); fall back would be unnecessary for this host path.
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
  $icnArchive = Join-Path $HostOutput ("magnitude-icn-base-" + $HostId + '.tar.gz')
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
  $icnArtifact = Join-Path $HostOutput ("icn-base-" + $HostId + '.artifact.json')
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

  return $version
}

function Resolve-PortableBunExe {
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
