# Portable planner bundle (manual catalog-tool)

How to refresh `model-planner-inputs.bundle` on the `portable` branch **without** violating the no-download RED LINE on normal build/serve.

Product gates: [portable.md](./portable.md) (RED LINE). Upgrade judgment: [portable-upgrade-judge.md](./portable-upgrade-judge.md). Upgrade policy: [portable-merge.md](./portable-merge.md). Loader implementation and [offline regression with a previous bundle](./portable-modules/inference.md#planner-bundle--override). Catalog and planner bundles stay optional: a rebase may take official catalog metadata, but must not run Hub refresh.

## Local build input

Both Windows builds use `Resolve-PortableCatalogInputs` in [portable-windows-stage.ps1](../scripts/portable-windows-stage.ps1), in this order:

1. Reuse `inference/target/catalog-inputs/model-planner-inputs.bundle` if present.
2. Otherwise copy the bundle from `<PortableRoot>/.magnitude/engine/catalog/` into that repo directory.
3. If neither file exists, stop. Copy a known local bundle into the repo input directory before retrying. Do not point staging at a live installation to obtain its bundle.

`-RebuildCatalog` does not download anything and `-SkipCatalogBundle` does not bypass this check. `clean-portable-windows.ps1 -Deep` removes the repo input directory. Keep a separate copy before cleaning.

## Do you need a refresh?

**Usually no.** After an overwrite upgrade, the engine checks the installed bundle against its compiled catalog before local model discovery. Portable mode uses only matching entries. A missing variant or an outdated target or separate drafter revision does not block local GGUF startup, even if no curated entries remain.

This selection happens in memory on every start. `run-portable.cmd` does not need a migration tool, a version marker or a network connection. The engine does not rewrite the bundle, user settings, chat history or model files to resolve catalog drift. Missing files, unreadable manifests and inconsistent bundle contents are still errors. Check `.magnitude/logs/inference.log` for the underlying error if the service exits before becoming ready.

Run a refresh only when you **intentionally** want the on-disk planner bundle to include every curated header declared in `inference/catalog/models.json` (rare on this fork; Explore/Hub UX is stripped).

## RED LINE

| Context | Catalog-tool / Hub |
|---------|-------------------|
| Incremental and release builds / host packaging | **Never** — reuse/copy only; post-build **hints** |
| `run-portable.cmd` / serve | **Never** — upgrade notice logs a tip only |
| This manual script | **Only** with `-AllowHub` (explicit) |

Never use `%USERPROFILE%\.magnitude`, `~/.magnitude` or `%LOCALAPPDATA%\Magnitude` for inputs, outputs or scratch data. Outputs go to the chosen `PortableRoot` and optionally `inference/target/catalog-inputs/`.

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
2. Temporarily clears `MAGNITUDE_HOME` / `MAGNITUDE_PORTABLE` / `MAGNITUDE_DISABLE_HF_HUB` while running catalog-tool and restores them in `finally`.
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
