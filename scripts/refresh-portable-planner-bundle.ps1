<#
.SYNOPSIS
  Manually refresh model-planner-inputs.bundle via catalog-tool (Hub). Never run from serve/build.

.DESCRIPTION
  Portable RED LINE: build-portable*.ps1 and portable serve must not dial Hub. When you
  intentionally need a Hub-complete curated planner bundle (rare; local GGUF does not need it),
  run this script alone with -AllowHub.

  Writes under the chosen PortableRoot (MAGNITUDE_HOME layout) and optionally mirrors into
  inference/target/catalog-inputs for the next package. Never %USERPROFILE%\.magnitude.

.EXAMPLE
  pwsh -NoProfile -File scripts/refresh-portable-planner-bundle.ps1 `
    -AllowHub `
    -PortableRoot D:\MagnitudeRuntime

.EXAMPLE
  pwsh -NoProfile -File scripts/refresh-portable-planner-bundle.ps1 `
    -AllowHub `
    -PortableRoot F:\Magnitude\magnitude\release\portable-windows `
    -AlsoUpdateCatalogInputs
#>
param(
  [Parameter(Mandatory = $true)]
  [string]$PortableRoot,

  # Required acknowledgement: this invocation dials Hugging Face for curated catalog headers.
  [switch]$AllowHub,

  # Also write inference/target/catalog-inputs/model-planner-inputs.bundle for the next portable build.
  [switch]$AlsoUpdateCatalogInputs,

  [ValidateSet('dev', 'release')]
  [string]$CargoProfile = 'release'
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

if (-not $AllowHub) {
  throw @"
Refused: this tool dials Hugging Face to resolve curated catalog headers.
Pass -AllowHub only when you intentionally want that (not needed for local GGUF).
See docs/portable-planner-bundle.md.
"@
}

$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
. (Join-Path $PSScriptRoot 'portable-windows-stage.ps1')

$PortableRoot = [IO.Path]::GetFullPath($PortableRoot)
$inferenceRoot = Join-Path $repoRoot 'inference'
$dataDir = Join-Path $PortableRoot '.magnitude'
$modelStore = Join-Path $dataDir 'models'
$cacheRoot = Join-Path $dataDir 'cache'
$catalogDir = Join-Path $dataDir 'engine\catalog'
$bundle = Join-Path $catalogDir 'model-planner-inputs.bundle'
$scratchStore = Join-Path $inferenceRoot 'target\portable-catalog-store\models'
$scratchCache = Join-Path $inferenceRoot 'target\portable-catalog-store\cache'

Assert-PortableBuildPath -Path $PortableRoot -Label 'PortableRoot'
Assert-PortableBuildPath -Path $modelStore -Label 'catalog model-store'
Assert-PortableBuildPath -Path $cacheRoot -Label 'catalog cache-root'
Assert-PortableBuildPath -Path $bundle -Label 'catalog bundle output'
Assert-PortableBuildPath -Path $scratchStore -Label 'catalog scratch model-store'
Assert-PortableBuildPath -Path $scratchCache -Label 'catalog scratch cache-root'

New-Item -ItemType Directory -Force -Path $modelStore, $cacheRoot, $catalogDir, $scratchStore, $scratchCache | Out-Null

Write-Host '==> refresh-portable-planner-bundle (manual; dials Hub)'
Write-Host "  Repo:          $repoRoot"
Write-Host "  PortableRoot:  $PortableRoot"
Write-Host "  Bundle:        $bundle"
Write-Host "  Scratch store: $scratchStore"
Write-Host '  Note: child process clears MAGNITUDE_HOME / PORTABLE / DISABLE_HF_HUB so Hub can run.'

$cargoArgs = @('run', '-p', 'magnitude-service-catalog-tool')
if ($CargoProfile -eq 'release') { $cargoArgs += '--release' }
$cargoArgs += @(
  '--', 'build-bundle',
  '--output', $bundle,
  '--model-store', $scratchStore,
  '--cache-root', $scratchCache
)

Push-Location $inferenceRoot
$saved = @{
  MAGNITUDE_HOME = $env:MAGNITUDE_HOME
  MAGNITUDE_PORTABLE = $env:MAGNITUDE_PORTABLE
  MAGNITUDE_DISABLE_HF_HUB = $env:MAGNITUDE_DISABLE_HF_HUB
}
try {
  Remove-Item Env:MAGNITUDE_HOME -ErrorAction SilentlyContinue
  Remove-Item Env:MAGNITUDE_PORTABLE -ErrorAction SilentlyContinue
  Remove-Item Env:MAGNITUDE_DISABLE_HF_HUB -ErrorAction SilentlyContinue
  & cargo @cargoArgs
  if ($LASTEXITCODE -ne 0) {
    throw "catalog-tool build-bundle failed with exit $LASTEXITCODE"
  }
} finally {
  foreach ($key in $saved.Keys) {
    if ($null -eq $saved[$key]) {
      Remove-Item "Env:$key" -ErrorAction SilentlyContinue
    } else {
      Set-Item -Path "Env:$key" -Value $saved[$key]
    }
  }
  Pop-Location
}

if ($AlsoUpdateCatalogInputs) {
  $inputsDir = Join-Path $inferenceRoot 'target\catalog-inputs'
  $inputsBundle = Join-Path $inputsDir 'model-planner-inputs.bundle'
  Assert-PortableBuildPath -Path $inputsBundle -Label 'catalog-inputs bundle'
  New-Item -ItemType Directory -Force -Path $inputsDir | Out-Null
  Copy-Item -LiteralPath $bundle -Destination $inputsBundle -Force
  Write-Host "==> mirrored to $inputsBundle"
}

Write-Host ''
Write-Host 'Done. Planner bundle refreshed under PortableRoot (Hub was used for curated headers only).'
Write-Host '  Local GGUF Measure/Load does not require this step.'
Write-Host '  Docs: docs/portable-planner-bundle.md'
