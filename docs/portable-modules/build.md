# Build and distribution

[Module map](README.md) · [Build and clean](../portable.md#build-and-clean) · [Release smoke checks](../portable-release.md#smoke-before-publish)

## Removed trees — REMOVE

These are repository-relative **upstream** paths. Check additions and renames as well as modify/delete conflicts. A deletion patch cannot name a file created later.

- Desktop and installer: `desktop/`, `packages/release/native/windows-installer.*`, `packages/release/resources/windows/desktop.nsi`, `packages/release/scripts/build/desktop*.ts` and `build/windows-installer.ps1` under the same scripts directory.
- Unshipped workspaces and integrations: `packages/acn-dashboard/`, `packages/markdown-cst/`, `integrations/`, `scripts/dev-pi*`, `scripts/prepare-integrations.ts` and `scripts/accept-integrations.ts`.
- Official Agent V1 and already-deleted packages: `packages/agent/`, files / skills / side-panel sources, and the obsolete trees `packages/ai/`, `providers/`, `tracing/`, `event-core/`, `harness/`, `skills/`, `roles/`, `scratchpad/`, `shell-classifier/`, `dom-extract/`, `vcs/`. Do not restore them. Loopback OTLP stays in `packages/acn/src/tracing.ts` and Rust telemetry.
- Publication automation: `.github/actions/`, `.github/workflows/`, `.changeset/`, Changesets release scripts and patches, `packaging/docker/`, `packages/release/scripts/docker/` and `.dockerignore`.
- Hosted documentation: Mintlify pages and navigation under `docs/`. Keep the fork's Markdown runbooks and module map.

**Check:** inspect the candidate for reintroduced paths, then check [workspace scripts](../../package.json), [release scripts](../../packages/release/package.json), `bun.lock`, imports and build targets for references. Do not delete a shared dependency just because the removed app used it.

```powershell
git ls-tree -r --name-only HEAD -- desktop integrations packages/acn-dashboard packages/markdown-cst .github/actions .github/workflows .changeset packaging/docker packages/release/scripts/docker
git diff --name-status main HEAD -- package.json bun.lock packages/release
```

The first command should print nothing. It does not check individual files, renamed directories or uncommitted changes.

## Shared release tooling — DISABLE

- [Host build](../../packages/release/scripts/build/host.ts) and [assembly](../../packages/release/scripts/assemble.ts): keep CLI/service and local engine packaging. Preserve Desktop refusal and exclude Docker assembly. `--portable-only` checks the CLI-only and ICN-base archives without invoking `smokeInstallation`. It does **not** prove an old bundle loads; use the [loader check](inference.md#planner-bundle--override).
- [Windows](../../packages/release/resources/install.ps1) and [Unix](../../packages/release/resources/install.sh) hosted installers refuse to run unless `MAGNITUDE_ALLOW_OFFICIAL_INSTALLER=1`. Review the guard statically. Do not invoke either installer from a portable workflow.
- Keep `packages/daemon-management/src/desktop-native/`: it also owns [portable paths](../../packages/daemon-management/src/desktop-native/magnitude-paths.ts) and headless startup. A `desktop` substring alone is not a removal rule.

**Check:** follow each Windows entry point into the host build and assembly. Verify that adding a new target does not make it a default, and that package versions still follow the [candidate checks](../portable-merge.md#verify-the-candidate).

## Windows staging and launch — PRESERVE

Both the [incremental build](../../scripts/build-portable-cli-windows.ps1) and the [release build](../../scripts/build-release-portable-windows.ps1) use [the shared staging script](../../scripts/portable-windows-stage.ps1).

1. `Assert-PortableBuildPath` excludes default user data roots. `Assert-PortableStagingRoot` accepts a seed but stops on `.magnitude/config.backup.json` before compilation or replacement and again at staging. Never remove the backup to pass this check.
2. `Resolve-PortableCatalogInputs` must [reuse or copy a local bundle](../portable-planner-bundle.md#local-build-input) before destructive staging. Missing input stops the build. `Write-PortableExternalUpdateHints` is informational only.
3. `Stage-PortableWindowsLayout` generates `run-portable.cmd`. Keep `cli/current`, the [native launcher](../../packages/daemon-management/native/windows-cli-main.c), the local engine declaration and the [runtime flags](runtime.md#portable-detection--preserve) together. Edit the generator, not the output.
4. `New-PortableWindowsZip` packages the staged tree. Keep the seed compatible with [config recovery](state.md#overwrite-recovery--preserve); never package a live data directory.

**Check:** use disposable roots to distinguish seed-only output from a backup-bearing tree. The latter must be rejected before cleanup. Check both default and explicit `-PortableRoot` paths. The separate clean script is not a staging guard.

## Cache paths — OVERRIDE

Review [derived-cache cleanup](../../scripts/clear-derived-cache.ts) and [Seismic artifact resolution](../../inference/seismic/runtime/src/artifacts.rs) when upstream changes platform defaults. Keep explicit portable cache roots ahead of OS defaults. Without portable data variables, cleanup must use repository scratch space, never the user's Magnitude home. Inspect path resolution without running a destructive cleanup.
