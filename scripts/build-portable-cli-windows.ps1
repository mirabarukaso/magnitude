<#
.SYNOPSIS
  Fast/incremental Windows portable CLI build for local iteration.

.DESCRIPTION
  Highest-ROI compile path for portable Windows:
  - keeps inference/target/release-<host>/ (Cargo incremental)
  - builds only cli-only + icn-base archives (--portable-only)
  - caches node.lib under inference/target/node-lib/
  Stages upgrade files under release/portable-windows (or -PortableRoot).
  Refuses a staging tree that contains .magnitude\config.backup.json.
  For a clean publishable zip, use scripts/build-release-portable-windows.ps1.

.EXAMPLE
  pwsh -File scripts/build-portable-cli-windows.ps1

.EXAMPLE
  pwsh -File scripts/build-portable-cli-windows.ps1 -PortableRoot D:\BuildScratch\MagnitudeStage
#>
param(
  [ValidateSet('windows-x64-msvc', 'windows-arm64-msvc')][string]$HostId = 'windows-x64-msvc',
  [string]$PortableRoot = '',
  [string]$ModelsDirectory = '',
  # Deprecated: catalog-tool / Hub downloads are never run from this script (RED LINE).
  [switch]$RebuildCatalog,
  [switch]$SkipCatalogBundle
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
Assert-PortableStagingRoot -PortableRoot $PortableRoot
$output = Join-Path $repoRoot ("release\" + $HostId)
$catalog = Join-Path $repoRoot 'inference\target\catalog-inputs'

Write-Host "==> Repo: $repoRoot"
Write-Host "==> Host: $HostId"
Write-Host "==> Output: $output"
Write-Host "==> Portable root: $PortableRoot"
Write-Host '==> Mode: incremental inference + portable-only artifacts'

$bunExe = Resolve-PortableBunExe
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

if ($RebuildCatalog) {
  Write-Warning 'Portable RED LINE: -RebuildCatalog no longer downloads. A tip is printed after the build if the planner bundle looks stale; use scripts/refresh-portable-planner-bundle.ps1 -AllowHub (docs/portable-planner-bundle.md).'
}
Resolve-PortableCatalogInputs `
  -RepoRoot $repoRoot `
  -CatalogOutputDir $catalog `
  -PortableRoot $PortableRoot

Write-Host '==> Windows CLI-only host build (--skip-desktop --incremental-inference --portable-only)'
$shell = if (Get-Command pwsh.exe -ErrorAction SilentlyContinue) { 'pwsh.exe' } else { 'powershell.exe' }
& $shell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $repoRoot 'packages\release\scripts\build\windows.ps1') `
  -HostId $HostId `
  -CatalogDirectory $catalog `
  -OutputDirectory $output `
  -SkipDesktop `
  -IncrementalInference `
  -PortableOnly
if ($LASTEXITCODE -ne 0) { throw "windows.ps1 failed with exit $LASTEXITCODE" }

[void](Stage-PortableWindowsLayout `
  -RepoRoot $repoRoot `
  -HostId $HostId `
  -HostOutput $output `
  -PortableRoot $PortableRoot `
  -ModelsDirectory $ModelsDirectory)

Write-Host "==> Removing intermediate host artifacts at $output (deliverable is the portable tree only)"
if (Test-Path -LiteralPath $output) {
  Remove-Item -LiteralPath $output -Recurse -Force
}

Write-PortableExternalUpdateHints `
  -RepoRoot $repoRoot `
  -PortableRoot $PortableRoot `
  -CatalogOutputDir $catalog

Write-Host ''
Write-Host 'Portable CLI ready (incremental).'
Write-Host "  Deliverable: $PortableRoot"
Write-Host "  Helper: $PortableRoot\run-portable.cmd (relocatable; double-click or run with args)"
Write-Host "  Data: $PortableRoot\.magnitude"
Write-Host '  Release zip: scripts/build-release-portable-windows.ps1'
Write-Host 'See docs/portable.md'
