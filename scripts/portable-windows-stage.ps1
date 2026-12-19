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
    [string]$ModelsDirectory = '',
    [switch]$Fresh
  )

  # A runtime may have created a backup while the host build was running.
  Assert-PortableStagingRoot -PortableRoot $PortableRoot
  $archive = Join-Path $HostOutput ("magnitude-cli-only-" + $HostId + '.tar.gz')
  if (-not (Test-Path -LiteralPath $archive)) {
    throw "CLI-only archive missing: $archive"
  }

  $versionJson = Get-Content -Raw (Join-Path $RepoRoot 'packages\launcher\package.json') | ConvertFrom-Json
  $version = [string]$versionJson.version
  if (-not $version) { throw 'packages/launcher/package.json has no version' }

  # A release zip must not inherit files from a previous incremental stage.
  if ($Fresh -and (Test-Path -LiteralPath $PortableRoot)) {
    Remove-Item -LiteralPath $PortableRoot -Recurse -Force
  }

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

  # Fresh portable seed only (no machine-specific paths inherited from a previous serve).
  # portablePackageVersion lets first-run detect package upgrades vs same-version re-extract
  # when a complete config.backup.json is present (see packages/storage config-backup).
  $configPath = Join-Path $magnitudeDir 'config.json'
  $config = [ordered]@{
    autoDownloadUpdates = $false
    portablePackageVersion = $version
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

function Get-PortableForbiddenHomeRoots {
  # RED LINE: portable builds must never read/write the default user Magnitude home.
  $roots = [System.Collections.Generic.List[string]]::new()
  if ($env:USERPROFILE) {
    [void]$roots.Add([IO.Path]::GetFullPath((Join-Path $env:USERPROFILE '.magnitude')))
  }
  if ($env:HOME) {
    [void]$roots.Add([IO.Path]::GetFullPath((Join-Path $env:HOME '.magnitude')))
  }
  if ($env:LOCALAPPDATA) {
    [void]$roots.Add([IO.Path]::GetFullPath((Join-Path $env:LOCALAPPDATA 'Magnitude')))
  }
  return $roots
}

function Assert-PortableBuildPath {
  param(
    [Parameter(Mandatory = $true)][string]$Path,
    [Parameter(Mandatory = $true)][string]$Label
  )
  $full = [IO.Path]::GetFullPath($Path)
  foreach ($forbidden in Get-PortableForbiddenHomeRoots) {
    $prefix = $forbidden.TrimEnd('\', '/') + [IO.Path]::DirectorySeparatorChar
    if ($full.Equals($forbidden, [StringComparison]::OrdinalIgnoreCase) `
      -or $full.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) {
      throw @"
Portable RED LINE: $Label must not use the default user Magnitude home.
  path: $full
  forbidden: $forbidden
Use a repo-local scratch under inference/target/ or the chosen PortableRoot (MAGNITUDE_HOME) only.
"@
    }
  }
}

function Assert-PortableStagingRoot {
  param([Parameter(Mandatory = $true)][string]$PortableRoot)

  # A seed config.json is normal build output. A backup belongs to a configured installation.
  $backup = Join-Path $PortableRoot '.magnitude\config.backup.json'
  Assert-PortableBuildPath -Path $backup -Label 'Portable staging config backup'
  if (Test-Path -LiteralPath $backup -ErrorAction Stop) {
    throw "Refusing to overwrite a configured portable installation: $backup exists. Choose a separate -PortableRoot and copy the finished build over the stopped installation."
  }
}

function Resolve-PortableCatalogInputs {
  <#
  .SYNOPSIS
    Provide a planner bundle for packaging without any network download.

  .DESCRIPTION
    RED LINE: never dial Hub / download curated catalog headers during compile. Reuse or copy a
    local bundle only. Engine under MAGNITUDE_HOME tolerates incomplete curated headers; local GGUF
    still works.
  #>
  param(
    [Parameter(Mandatory = $true)][string]$RepoRoot,
    [Parameter(Mandatory = $true)][string]$CatalogOutputDir,
    [Parameter(Mandatory = $true)][string]$PortableRoot
  )

  $bundle = Join-Path $CatalogOutputDir 'model-planner-inputs.bundle'
  Assert-PortableBuildPath -Path $bundle -Label 'catalog bundle output'

  if (Test-Path -LiteralPath $bundle) {
    Write-Host '==> catalog bundle: reuse existing (no download during compile)'
    Write-Host "  $bundle"
    return
  }

  $fromPortable = Join-Path $PortableRoot '.magnitude\engine\catalog\model-planner-inputs.bundle'
  if (Test-Path -LiteralPath $fromPortable) {
    New-Item -ItemType Directory -Force -Path $CatalogOutputDir | Out-Null
    Copy-Item -LiteralPath $fromPortable -Destination $bundle -Force
    Write-Host '==> catalog bundle: copied from PortableRoot (no download during compile)'
    Write-Host "  from: $fromPortable"
    Write-Host "  to:   $bundle"
    return
  }

  throw @"
No planner bundle at:
  $bundle
Portable RED LINE: builds must not download curated catalog headers.
Place/copy model-planner-inputs.bundle at the path above (or under PortableRoot\.magnitude\engine\catalog\).
"@
}

function New-PortableWindowsZip {
  <#
  .SYNOPSIS
    Pack a portable MAGNITUDE_HOME tree into a zip Explorer can extract.

  .DESCRIPTION
    Zip root is the layout itself (cli/, .magnitude/, run-portable.cmd) so extract-over
    upgrade works. Children are listed explicitly — never `tar -C root .`, which writes a
    `./` directory entry that Windows Explorer Extract All cannot open.

    Stay on .zip (not .7z): Explorer opens zip natively; 7z needs a third-party tool.
  #>
  param(
    [Parameter(Mandatory = $true)][string]$PortableRoot,
    [Parameter(Mandatory = $true)][string]$ZipPath
  )

  Assert-PortableStagingRoot -PortableRoot $PortableRoot
  $PortableRoot = [IO.Path]::GetFullPath($PortableRoot).TrimEnd('\', '/')
  $ZipPath = [IO.Path]::GetFullPath($ZipPath)
  if (-not (Test-Path -LiteralPath $PortableRoot)) {
    throw "PortableRoot missing: $PortableRoot"
  }

  $names = @(Get-ChildItem -LiteralPath $PortableRoot -Force | ForEach-Object { $_.Name })
  if ($names.Count -eq 0) {
    throw "PortableRoot is empty: $PortableRoot"
  }

  $parent = Split-Path -Parent $ZipPath
  if ($parent -and -not (Test-Path -LiteralPath $parent)) {
    New-Item -ItemType Directory -Force -Path $parent | Out-Null
  }
  if (Test-Path -LiteralPath $ZipPath) {
    Remove-Item -LiteralPath $ZipPath -Force
  }

  Write-Host "  Entries: $($names -join ', ')"
  & tar.exe -a -cf $ZipPath -C $PortableRoot @names
  if ($LASTEXITCODE -ne 0) {
    throw "zip create failed with exit $LASTEXITCODE"
  }

  $listing = & tar.exe -tf $ZipPath
  if ($LASTEXITCODE -ne 0) {
    throw "zip list failed with exit $LASTEXITCODE"
  }
  $dotRoot = @($listing | Where-Object { $_ -eq '.' -or $_ -eq './' })
  if ($dotRoot.Count -gt 0) {
    throw "zip still contains a '.' root entry (Explorer-incompatible): $ZipPath"
  }
}

function Write-PortableExternalUpdateHints {
  <#
  .SYNOPSIS
    After a successful portable build, print tips for optional external updates — never download.
  #>
  param(
    [Parameter(Mandatory = $true)][string]$RepoRoot,
    [Parameter(Mandatory = $true)][string]$PortableRoot,
    [Parameter(Mandatory = $true)][string]$CatalogOutputDir
  )

  $modelsJson = Join-Path $RepoRoot 'inference\catalog\models.json'
  $bundle = Join-Path $CatalogOutputDir 'model-planner-inputs.bundle'
  $stagedBundle = Join-Path $PortableRoot '.magnitude\engine\catalog\model-planner-inputs.bundle'

  Write-Host ''
  Write-Host '==> External update hints (portable RED LINE: nothing was downloaded)'
  Write-Host '  Compile/serve must not dial Hub, magnitude.dev, or other product remotes.'

  $hintCatalog = $false
  if ((Test-Path -LiteralPath $modelsJson) -and (Test-Path -LiteralPath $bundle)) {
    $catalogTime = (Get-Item -LiteralPath $modelsJson).LastWriteTimeUtc
    $bundleTime = (Get-Item -LiteralPath $bundle).LastWriteTimeUtc
    if ($catalogTime -gt $bundleTime) {
      $hintCatalog = $true
      Write-Host "  NOTE: inference/catalog/models.json is newer than the planner bundle ($bundle)."
      Write-Host '  Curated Explore headers may be incomplete; local GGUF is unaffected.'
      Write-Host '  Optional Hub refresh (manual only):'
      Write-Host "    pwsh -File scripts/refresh-portable-planner-bundle.ps1 -AllowHub -PortableRoot `"$PortableRoot`" -AlsoUpdateCatalogInputs"
      Write-Host '  Docs: docs/portable-planner-bundle.md'
    }
  } elseif (-not (Test-Path -LiteralPath $bundle) -and -not (Test-Path -LiteralPath $stagedBundle)) {
    $hintCatalog = $true
    Write-Host '  NOTE: no planner bundle found for packaging; stage may be incomplete.'
    Write-Host '  Docs: docs/portable-planner-bundle.md'
  }

  if (-not $hintCatalog) {
    Write-Host '  Planner bundle present; no catalog freshness tip.'
  }
  Write-Host '  Hosted CLI/Desktop installers (install.ps1/sh) stay refused on this branch.'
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
