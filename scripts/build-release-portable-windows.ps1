<#
.SYNOPSIS
  Full Windows portable release build that ships only a zip.

.DESCRIPTION
  Clean release inference build (wipes inference/target/release-<host>/), builds
  portable-only host artifacts, stages MAGNITUDE_HOME, then packs a single zip whose
  root is the portable layout (cli/, .magnitude/, run-portable.cmd). Extract over an
  existing install to overwrite. Intermediate host tarballs and the staged tree under
  release/portable-windows are removed after the zip is written.

.EXAMPLE
  pwsh -File scripts/build-release-portable-windows.ps1

.EXAMPLE
  pwsh -File scripts/build-release-portable-windows.ps1 -ZipPath D:\dist\magnitude-portable.zip
#>
param(
  [ValidateSet('windows-x64-msvc', 'windows-arm64-msvc')][string]$HostId = 'windows-x64-msvc',
  [string]$PortableRoot = '',
  [string]$ModelsDirectory = '',
  [string]$ZipPath = '',
  # Deprecated: catalog-tool / Hub downloads are never run from this script (RED LINE).
  [switch]$RebuildCatalog,
  [switch]$SkipCatalogBundle,
  [switch]$KeepPortableRoot
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
Set-Location $repoRoot
. (Join-Path $PSScriptRoot 'portable-windows-stage.ps1')

if (-not $PortableRoot) {
  $PortableRoot = Join-Path $repoRoot 'release\portable-windows'
}
$PortableRoot = [IO.Path]::GetFullPath($PortableRoot)
$output = Join-Path $repoRoot ("release\" + $HostId)
$catalog = Join-Path $repoRoot 'inference\target\catalog-inputs'
$distRoot = Join-Path $repoRoot 'release\dist'

Write-Host "==> Repo: $repoRoot"
Write-Host "==> Host: $HostId"
Write-Host "==> Output: $output"
Write-Host "==> Portable root: $PortableRoot"
Write-Host '==> Mode: full release inference + portable-only artifacts + zip'

$bunExe = Resolve-PortableBunExe
$env:PATH = "$(Split-Path -Parent $bunExe);$env:PATH"
Write-Host "==> Bun: $bunExe"

$bunVersion = (& $bunExe -v).Trim()
if ($bunVersion -notlike '1.4.*') {
  Write-Warning "Workspace expects Bun 1.4.x (packageManager bun@1.4.2); found $bunVersion. Continue at your own risk."
}

Write-Host '==> bun install'
& $bunExe install --frozen-lockfile
if ($LASTEXITCODE -ne 0) { throw "bun install failed with exit $LASTEXITCODE" }

if ($RebuildCatalog) {
  Write-Warning 'Portable RED LINE: -RebuildCatalog no longer downloads. A tip is printed after the build if the planner bundle looks stale; use scripts/refresh-portable-planner-bundle.ps1 -AllowHub (docs/portable-planner-bundle.md).'
}
Resolve-PortableCatalogInputs `
  -RepoRoot $repoRoot `
  -CatalogOutputDir $catalog `
  -PortableRoot $PortableRoot

Write-Host '==> Windows CLI-only host build (--skip-desktop --portable-only; clean inference target)'
$shell = if (Get-Command pwsh.exe -ErrorAction SilentlyContinue) { 'pwsh.exe' } else { 'powershell.exe' }
& $shell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $repoRoot 'packages\release\scripts\build\windows.ps1') `
  -HostId $HostId `
  -CatalogDirectory $catalog `
  -OutputDirectory $output `
  -SkipDesktop `
  -PortableOnly
if ($LASTEXITCODE -ne 0) { throw "windows.ps1 failed with exit $LASTEXITCODE" }

# Fresh staging tree so the zip never inherits stale files from a prior incremental stage.
if (Test-Path -LiteralPath $PortableRoot) {
  Remove-Item -LiteralPath $PortableRoot -Recurse -Force
}
$version = Stage-PortableWindowsLayout `
  -RepoRoot $repoRoot `
  -HostId $HostId `
  -HostOutput $output `
  -PortableRoot $PortableRoot `
  -ModelsDirectory $ModelsDirectory

Write-PortableExternalUpdateHints `
  -RepoRoot $repoRoot `
  -PortableRoot $PortableRoot `
  -CatalogOutputDir $catalog

if (-not $ZipPath) {
  New-Item -ItemType Directory -Force -Path $distRoot | Out-Null
  $ZipPath = Join-Path $distRoot ("magnitude-portable-windows-" + $version + '-' + $HostId + '.zip')
}
$ZipPath = [IO.Path]::GetFullPath($ZipPath)
$zipParent = Split-Path -Parent $ZipPath
if ($zipParent -and -not (Test-Path -LiteralPath $zipParent)) {
  New-Item -ItemType Directory -Force -Path $zipParent | Out-Null
}
if (Test-Path -LiteralPath $ZipPath) {
  Remove-Item -LiteralPath $ZipPath -Force
}

Write-Host "==> Packing portable zip at $ZipPath"
# Zip root = MAGNITUDE_HOME layout so extract-over-old-version works.
# -C + . includes dot entries (e.g. .magnitude) without relying on shell globbing.
& tar.exe -a -cf $ZipPath -C $PortableRoot .
if ($LASTEXITCODE -ne 0) { throw "zip create failed with exit $LASTEXITCODE" }

Write-Host "==> Removing intermediate host artifacts at $output"
if (Test-Path -LiteralPath $output) {
  Remove-Item -LiteralPath $output -Recurse -Force
}
if (-not $KeepPortableRoot) {
  Write-Host "==> Removing staged portable tree at $PortableRoot (zip is the deliverable)"
  Remove-Item -LiteralPath $PortableRoot -Recurse -Force
}

Write-Host ''
Write-Host 'Portable release zip ready.'
Write-Host "  Deliverable: $ZipPath"
Write-Host '  Extract into an empty folder or over an existing MAGNITUDE_HOME to overwrite.'
Write-Host '  Then run run-portable.cmd'
Write-Host 'See docs/portable.md'
