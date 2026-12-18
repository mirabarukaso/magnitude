# Portable planner bundle (manual catalog-tool)

How to refresh `model-planner-inputs.bundle` on the `portable` branch **without** violating the no-download RED LINE on normal build/serve.

Product gates: [portable.md](./portable.md) (RED LINE). Merge policy: [portable-merge.md](./portable-merge.md).

## Do you need this?

**Usually no.** Portable Measure / Load of local GGUF does **not** require a Hub-complete curated catalog. After merging `main`, an older planner bundle may omit new Explore entries (e.g. Mistral 5); under `MAGNITUDE_HOME` the engine **tolerates** that and keeps serving local models.

Run a refresh only when you **intentionally** want the on-disk planner bundle to include every curated header declared in `inference/catalog/models.json` (rare on this fork; Explore/Hub UX is stripped).

## RED LINE

| Context | Catalog-tool / Hub |
|---------|-------------------|
| `build-portable*.ps1` / host packaging | **Never** — reuse/copy only; post-build **hints** |
| `run-portable.cmd` / serve | **Never** — upgrade notice logs a tip only |
| This manual script | **Only** with `-AllowHub` (explicit) |

Never write `%USERPROFILE%\.magnitude` / `~/.magnitude`. Outputs go to the chosen `PortableRoot` and optional repo `inference/target/catalog-inputs/`.

## Tool

```powershell
# Refresh into an existing portable tree (dials Hub for curated headers)
pwsh -NoProfile -File scripts/refresh-portable-planner-bundle.ps1 `
  -AllowHub `
  -PortableRoot D:\MagnitudeRuntime

# Also mirror into inference/target/catalog-inputs for the next portable package
pwsh -NoProfile -File scripts/refresh-portable-planner-bundle.ps1 `
  -AllowHub `
  -PortableRoot D:\MagnitudeRuntime `
  -AlsoUpdateCatalogInputs
```

| Parameter | Meaning |
|-----------|---------|
| `-PortableRoot` | Target MAGNITUDE_HOME tree (required) |
| `-AllowHub` | Required acknowledgement that this run dials Hugging Face |
| `-AlsoUpdateCatalogInputs` | Copy the result to `inference/target/catalog-inputs/model-planner-inputs.bundle` |
| `-CargoProfile` | `release` (default) or `dev` |

Behavior:

1. Asserts paths are not under the default user Magnitude home.
2. Clears `MAGNITUDE_HOME` / `MAGNITUDE_PORTABLE` / `MAGNITUDE_DISABLE_HF_HUB` **only in the catalog-tool child** so Hub can run for this one-off.
3. Uses scratch store/cache under `inference/target/portable-catalog-store/` (repo-local).
4. Writes `PortableRoot\.magnitude\engine\catalog\model-planner-inputs.bundle`.
5. If the on-disk bundle already matches the compiled catalog, catalog-tool prints `already current` and exits quickly.

## After a normal portable build

`Write-PortableExternalUpdateHints` may say `models.json` is newer than the planner bundle. That is informational. Local GGUF is fine; use this script only if you want a full curated header set.

## Related paths

| Path | Role |
|------|------|
| `inference/catalog/models.json` + lock | Compiled curated catalog source |
| `inference/target/catalog-inputs/model-planner-inputs.bundle` | Packaging input (reuse/copy; no Hub in build) |
| `PortableRoot\.magnitude\engine\catalog\model-planner-inputs.bundle` | Runtime installation bundle |
| `scripts/refresh-portable-planner-bundle.ps1` | This manual tool |
