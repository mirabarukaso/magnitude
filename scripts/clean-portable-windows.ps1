<#
.SYNOPSIS
  Clean portable Windows build outputs (and optionally compile intermediates).

.DESCRIPTION
  Default: delete everything under release/ (host artifact dirs + default portable-windows).
  If -PortableRoot points outside release/, that tree is removed too.
  -Deep also removes release-only Rust targets, bun binaries, web/dist, and native dist.

  Does not run a full cargo clean (avoids wiping unrelated debug profiles).

.EXAMPLE
  pwsh -File scripts/clean-portable-windows.ps1

.EXAMPLE
  pwsh -File scripts/clean-portable-windows.ps1 -Deep

.EXAMPLE
  pwsh -File scripts/clean-portable-windows.ps1 -PortableRoot D:\MagnitudeRuntime
#>
param(
  [switch]$Deep,
  [string]$PortableRoot = ''
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
Set-Location $repoRoot

$releaseRoot = Join-Path $repoRoot 'release'
$defaultPortable = Join-Path $releaseRoot 'portable-windows'
if (-not $PortableRoot) {
  $PortableRoot = $defaultPortable
}
$PortableRoot = [IO.Path]::GetFullPath($PortableRoot)

function Remove-Tree([string]$Path, [string]$Label) {
  if (-not (Test-Path -LiteralPath $Path)) {
    Write-Host "  skip (missing): $Label"
    return
  }
  Write-Host "  remove: $Path"
  Remove-Item -LiteralPath $Path -Recurse -Force
}

Write-Host "==> Repo: $repoRoot"
Write-Host "==> Cleaning release outputs under $releaseRoot"
Write-Warning "Default clean removes release/portable-windows (including .magnitude data if staged there)."

if (Test-Path -LiteralPath $releaseRoot) {
  Get-ChildItem -LiteralPath $releaseRoot -Force | ForEach-Object {
    Remove-Tree $_.FullName $_.Name
  }
} else {
  Write-Host "  skip (missing): release/"
  New-Item -ItemType Directory -Force -Path $releaseRoot | Out-Null
}

# External portable root (not already wiped as a child of release/).
$releasePrefix = $releaseRoot.TrimEnd('\', '/') + [IO.Path]::DirectorySeparatorChar
if ($PortableRoot.StartsWith($releasePrefix, [StringComparison]::OrdinalIgnoreCase) `
  -or $PortableRoot.Equals($releaseRoot, [StringComparison]::OrdinalIgnoreCase)) {
  Write-Host "==> PortableRoot is under release/; already cleared with release/"
} else {
  Write-Host "==> Cleaning external PortableRoot: $PortableRoot"
  Write-Warning "This deletes the portable tree (cli/, .magnitude/, run-portable.cmd)."
  Remove-Tree $PortableRoot 'PortableRoot'
}

if ($Deep) {
  Write-Host '==> Deep: compile intermediates'
  Get-ChildItem -LiteralPath (Join-Path $repoRoot 'inference\target') -Directory -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -like 'release-windows-*-msvc' } |
    ForEach-Object { Remove-Tree $_.FullName $_.Name }

  Remove-Tree (Join-Path $repoRoot 'inference\target\portable-catalog-store') 'portable-catalog-store'
  Remove-Tree (Join-Path $repoRoot 'inference\target\catalog-inputs') 'catalog-inputs'

  $binDir = Join-Path $repoRoot 'bin'
  if (Test-Path -LiteralPath $binDir) {
    Get-ChildItem -LiteralPath $binDir -Force -ErrorAction SilentlyContinue |
      Where-Object {
        $_.Name -like 'magnitude-cli*' -or $_.Name -like 'magnitude-service*'
      } |
      ForEach-Object { Remove-Tree $_.FullName $_.Name }
  } else {
    Write-Host '  skip (missing): bin/'
  }

  Remove-Tree (Join-Path $repoRoot 'web\dist') 'web/dist'
  Remove-Tree (Join-Path $repoRoot 'packages\daemon-management\dist\native') 'daemon-management native dist'
}

Write-Host ''
Write-Host 'Clean done.'
if (-not $Deep) {
  Write-Host 'Tip: pass -Deep to also remove inference/target/release-windows-*-msvc, bin CLI/service, web/dist, native dist.'
}
Write-Host 'Local: release/portable-windows. Publish: release/dist/*.zip via build-release-portable-windows.ps1.'
