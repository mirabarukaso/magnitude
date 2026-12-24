# Upgrading portable from official main

How to bring official `main` into the `portable` branch without reintroducing removed outbound surfaces, and without replacing the portable lightweight Chat tree with official Agent V1 / Session. Judge the incoming delta first: [portable-upgrade-judge.md](./portable-upgrade-judge.md).

Gates and product intent: root [README](../README.md) and [portable.md](./portable.md). Code owners, merge decisions and focused checks: [portable module map](./portable-modules/README.md). Chat protocol: [chat sessions](../packages/acn/docs/chat-sessions.md). After replay, follow the [rebase follow-up skill](../.cursor/skills/portable-rebase-followup/SKILL.md): strip unrelated surfaces, take core upgrades, and keep the full Chat contract in [chat-keep.md](../.cursor/skills/portable-rebase-followup/chat-keep.md). Publication is a separate [release workflow](./portable-release.md).

## Allowed outbound (only)

| Kind | Rule |
|------|------|
| Non-HF web search | Exa-style / configured tool search only — never Hugging Face APIs |
| Loopback OTLP | `localhost` / `127.0.0.0/8` / `::1` only (Rust service + ACN `TracingLayer`) |

Everything else that dials the network for product features is **out**.

## RED LINE — no default-home I/O during build

**Never** let compile, catalog-tool, or packaging read/write `%USERPROFILE%\.magnitude`, `~/.magnitude`, or `%LOCALAPPDATA%\Magnitude`. Upstream `catalog:build-bundle` historically ran during every build into those paths.

**Also:** portable compiles and serves must **never** download product remotes (Hub / catalog-tool / hosted installers). Default: `Resolve-PortableCatalogInputs` (reuse/copy only). After build, `Write-PortableExternalUpdateHints` may tip that `models.json` is newer than the planner bundle. Optional refresh: `scripts/refresh-portable-planner-bundle.ps1 -AllowHub` ([portable-planner-bundle.md](./portable-planner-bundle.md)). First-run upgrade notices log the same tip; they do not dial Hub.

**Engine / runtime upgrades:** produce artifacts in the repo → `Stage-PortableWindowsLayout` into the chosen `PortableRoot` (`MAGNITUDE_HOME`) → run from there.

See [portable build and runtime restrictions](./portable.md#red-line--no-unauthorized-downloads-compile-or-serve).

## Local linear upgrade

Use a linear rebase for this branch. If a shared branch must retain its published history, agree on a merge before starting. Both workflows require the same audit. Do not publish as part of the local upgrade.

1. Check `git status -sb`, `git worktree list` and `git remote -v`. Start with a clean tree. Here `origin` is `magnitudedev/magnitude` and `fork` is the publishing remote. Verify the URLs, not just the names.
2. Run `git fetch origin main`. Record the old `main` and `portable` tips, the fetched SHA and `git merge-base portable origin/main`. Save both local tips as uniquely named backup branches. Stop if `git merge-base --is-ancestor main origin/main` fails: local `main` has commits outside the fetched history.
3. On `main`, run `git merge --ff-only origin/main`. Read the [current milestone](./portable-upgrade-judge.md#current-milestone). Inspect `git log --oneline portable..main` and `git diff --name-status <milestone-official-sha> main`. Fill the [upgrade judgment](./portable-upgrade-judge.md) **before** creating a temporary branch. If the verdict is `defer`, write the skip mark and stop. Classify remaining paths below and run the incoming audit **before** replay.
4. Create a temporary branch from the saved `portable` tip. Review `git log --reverse --no-merges <base>..HEAD` and `git log --merges <base>..HEAD`. A linear rebase skips merge commits. For each old merge, inspect `git show --cc <merge>` and compare its tree with both parents. Preserve manual resolutions, including deletions that later patches assume.
5. On the temporary branch, run `git rebase -i --no-update-refs --no-rebase-merges --onto main <base>`. Keep commits in order; insert `break` at historical merge boundaries when needed to verify the replay. `--no-update-refs` protects the original branches and backups from automatic ref updates.
6. At each conflict, record `git show -s --oneline REBASE_HEAD` and the unmerged paths from `git status --short` before resolving. During rebase, **ours** is the new base plus already replayed commits; **theirs** is the patch being replayed. Resolve by behavior, not by choosing one side for a whole directory. Pause for product decisions that the rules below do not settle.
7. Finish the strip, restore the Chat keep list, [verify the candidate](#verify-the-candidate) and run the [focused checks](#smoke-after-upgrade). Use the [rebase follow-up skill](../.cursor/skills/portable-rebase-followup/SKILL.md) for that pass. Only then move local `portable` to the verified commit, provided the old tip has not changed. Keep the backups. If the fork still has the old history, follow the [publication precautions](./portable-release.md#publishing-after-a-rebase).

## Tiered upgrade workflow (A–D)

Classify changes by responsibility. A file can contain both upstream engine work and portable behavior. Use the [module decisions](./portable-modules/README.md#how-to-resolve-a-change) for individual entry points, not whole-file conflict resolution.

| Tier | Take / keep | Action on conflict |
|------|-------------|--------------------|
| **A — Core** | `inference/engine/**`, `inference/seismic/**`, catalog, conversion, service residency | Take upstream fixes while preserving local template overrides, cache paths, offline gates and Load behavior. |
| **B — Portable product** | `scripts/build-portable*.ps1`, `web/src/portable-strip.ts`, `**/portable.rs`, `isPortableRuntime`, OTLP loopback, Measure UX, Drafter hub-free | **Prefer portable.** |
| **C — Fork features** | [`packages/storage/src/config/config-backup.ts`](../packages/storage/src/config/config-backup.ts), auto-Measure in [`packages/acn/src/model-commands.ts`](../packages/acn/src/model-commands.ts), lightweight Chat tree / UI | **Prefer portable.** Do **not** replace with official Agent V1 / Session. |
| **D — Strip** | `.changeset`, `packages/release/**` NSIS / Desktop installer, revived Desktop / CI / Explore / HF / cloud routes, Mintlify `docs/*.mdx`, Agent V1 (`packages/agent`, files, skills, side panel), packages official `main` already deleted (`ai`, `providers`, `tracing`, `event-core`, `harness`, `skills`, `roles`, `scratchpad`, `shell-classifier`, `dom-extract`, `vcs`) | **Delete or re-gate** per README Removed / Disabled tables. |

### Verify the candidate

- `git merge-base --is-ancestor main HEAD` must succeed. For a linear upgrade, `git rev-list --merges main..HEAD` must be empty. Compare the replayed subjects and order with the saved list; account for skipped or folded patches.
- Compare `git diff --name-status <old-portable> HEAD` with the incoming paths. Explain any changes outside that set. Review `git diff main HEAD` for lost portable features or unrelated upstream reversions. Check removed directories for **new** files that the original deletion patch never named.
- Review automatic merges separately. In `inference/engine/src/host.rs`, preserve both architecture-aware drafter binding and template Off/Path. In `packages/release/scripts/assemble.ts`, keep Desktop refusal and exclude Docker assembly. Keep the portable workspace set in `bun.lock`.
- Match the launcher version in `packages/launcher/package.json` and `bun.lock` to `cliVersion` in [release-plan.json](../packages/release/release-plan.json). Run `bun run packages/version/scripts/generate-version.ts` **without `--dev`**; verify the generated CLI version, ACN revision and RPC version. The development counter defaults to the user home.
- Run `git diff --check <old-portable> HEAD`. Distinguish inherited whitespace from new errors; do not trim meaningful context lines in vendored patch files.
- Report old and new tips, actual conflicts by commit and path, decisions, automatic merges reviewed, excluded changes, audit results and any checks not run.

## Chat quarantine (list only — do not merge official Session / Agent)

Portable owns the lightweight Chat **tree** protocol (edit / retry siblings, `<index/N>` pager, fork, active path). That is specified in [`packages/acn/docs/chat-sessions.md`](../packages/acn/docs/chat-sessions.md). Browser keep items, including loaded-model new chats and S–XXL font size, are listed in [chat-keep.md](../.cursor/skills/portable-rebase-followup/chat-keep.md). Official `main` since Agent V1 uses Session RPC, files, skills and a side panel. Those paths are quarantine: do not take them. Restore portable Chat under `packages/acn/src/chat/`, `packages/storage/src/chat/` and `web/src/components/chat/`. A clean Git merge of official Chat CSS is not enough: later rules must not override `--chat-font-size`.

Use the [session tree and UI paths](./portable-modules/state.md#session-tree--preserve) for quarantine. Take [engine templates, scheduling and grammar](./portable-modules/inference.md#engine-and-templates--upstream) with Tier A, retaining the documented overrides.

After the conflict pass, record a short **Chat quarantine report**: any conflicted quarantine paths, and confirmation that ACN chat stayed on the portable tree. If upstream touched only engine templates, say so explicitly. If Git deleted portable Chat because official `main` replaced it, restore the portable tree; a clean deletion is not a reason to adopt Agent V1.

Other Tier C contracts: preserve [seed overwrite recovery](./portable-modules/state.md#overwrite-recovery--preserve) and the [one-shot `prices_pending` retry](./portable-modules/inference.md#measure-and-load--override).

## Before every merge **or rebase** (mandatory overreach audit)

Do this on the **incoming tip**, then again on the **working tree after conflict resolution**. Same rules for `git merge` and `git rebase`.

1. **Read the README Removed / Disabled tables** — they are the strip checklist.
2. **Diff from the recorded merge base** to the fetched official tip, then classify by tier A–D. Use the [read-only comparison](./portable-modules/README.md#read-only-comparison) to identify overlaps with the fork.
3. **Assume new Hub / Explore / cloud / update / remote-telemetry / default-home code will land** and plan to delete or gate it before shipping a portable build.
4. **List chat-adjacent engine deltas**; quarantine ACN chat paths (do not merge `main` session tree).
5. **Run the overreach audit below** — fail the upgrade if any item is red.
6. **Finish the strip in the same upgrade.** If a gate is unresolved, keep the candidate separate and list the remaining paths.

### Overreach audit (RED LINE — every upgrade)

Search the incoming delta (`git diff <base> main`) and the resolved tree, including paths Git merged without a conflict:

| Check | How / where | Fail if |
|-------|-------------|---------|
| Default user home as model-store / cache | Search build scripts, package scripts and installer resources for `USERPROFILE`, `LOCALAPPDATA`, `homedir()` and `~/.magnitude` | Any build or catalog step uses a default Magnitude directory for data, rather than checking a forbidden path |
| Any product download (compile or serve) | No catalog-tool, no Hub, no install.ps1 in build/serve; hints → `refresh-portable-planner-bundle.ps1 -AllowHub` only; portable-only skips inference smoke | Auto Hub / first-run catalog refresh / `-RebuildCatalog` downloading |
| Hosted installer revived | `install.ps1` / `install.sh` entry must refuse unless `MAGNITUDE_ALLOW_OFFICIAL_INSTALLER=1` | Entry path installs into `%USERPROFILE%\.magnitude` / `~/.magnitude` without refuse |
| `cache:clear` / derived-cache scripts | `scripts/clear-derived-cache.ts` | Clears `homedir()/.magnitude` when `MAGNITUDE_HOME` / `MAGNITUDE_DATA_DIR` unset (must use repo scratch or portable data root) |
| Hub / download without gate | New call sites in `inference/service/models`, ACN HF, CLI pull | Missing `huggingface_hub_disabled` / `isPortableRuntime` refuse |
| Explore / cloud / update / remote OTLP | web Explore, recommendations, provider catalog, gateways, telemetry | Revived without `PORTABLE_STRIP_*` / loopback / portable no-op |
| Desktop / CI / Changesets / Mintlify / Docker / Agent V1 | `desktop/`, `.github/actions`, `.github/workflows`, `.changeset`, `docs/**/*.mdx`, `windows-installer.c`, `packaging/docker/`, `packages/agent`, files / skills / side panel | Removed paths or packaging entry points reappear |
| Engine delivery | Only `Stage-PortableWindowsLayout` into chosen `PortableRoot` | Compile-time tool writes engine/runtime into default user home |
| Upgrade output | Both builds call `Assert-PortableStagingRoot` before compilation and again at staging | Seed-only output cannot be reused, or a tree containing `.magnitude/config.backup.json` can be overwritten, deleted or packaged by a build |

**Record in the upgrade reply:** which audit rows were checked, any hits, and how they were confined or refused.

## Strip checklist (re-run after conflict resolution)

Review all four boundaries, including clean merges. Follow the linked source and check instructions:

1. [Build and distribution](./portable-modules/build.md) — removed trees and their references, hosted installer guards, portable-only packaging, staging and cache isolation.
2. [Runtime and network](./portable-modules/runtime.md) — aligned detection, no Hub, Explore, external discovery, hosted updates, engine downloads, cloud routes or remote OTLP.
3. [Inference and models](./portable-modules/inference.md) — re-check offline Context, Drafter and `model_target` every upgrade. For catalog, lock or loader changes, run the [previous-bundle regression](./portable-modules/inference.md#planner-bundle--override).
4. [Persistent state and chat](./portable-modules/state.md) — config recovery, notice-only upgrades, session replay, branch controls and Chat appearance. Confirm every item in [chat-keep.md](../.cursor/skills/portable-rebase-followup/chat-keep.md).

## Smoke after upgrade

Cheapest checks that answer the question first; escalate only if something conflicted heavily.

1. **Isolation** — use disposable data under a dedicated `MAGNITUDE_HOME`. Check CLI, ACN and engine detection and the UI strip flags. Test `portable external discovery` in `packages/acn/src/icn/discovery-roots.test.ts`.
2. **`config.backup`** — `bun test src/config/storage.test.ts` under `packages/storage` (backup + restore after portable seed overwrite).
3. **`prices_pending`** — `bun test src/model-commands.test.ts` under `packages/acn` (auto-Measure once + Load retry).
4. **Chat and models** — ACN and storage tests use `bun --bun vitest`. Target `src/chat/folds.test.ts`, sibling, edit-path and branch-selection cases in `src/chat/commands.test.ts`, parent round-trips, and `src/observed-decode-speed.test.ts` under `packages/acn`. In `web`, check portable Measure / Force load and advisory Context cases in `owned-models.test.tsx` and `context-picker.test.tsx`, plus Chat pager, loaded-model new chat and keep items in `chat.test.tsx` / `chat-loading.test.tsx`. After a CSS merge, confirm S–XXL still scales transcript text.
5. **Windows compilation** — follow [inference guidance](../inference/AGENTS.md) for OS changes. On a native x64 MSVC host with cached dependencies, run `cargo check --locked --offline -p magnitude-service-server -p magnitude-kernel-formation -p magnitude-engine-cli` from `inference/` in a VS developer shell. Record the target used. A compile check is not a model or zip smoke test.
6. **Before publishing** — run the [release smoke checks](./portable-release.md#smoke-before-publish) on an isolated copy. Follow [AGENTS.md](../AGENTS.md#running-checks-and-measurements) for hardware checks.

## Docs after an upgrade

- Update README Removed / Disabled / Added if the strip set changed.
- Update the [module map](./portable-modules/README.md#maintenance) when paths, symbols, gates or focused checks change. Keep the tier table and audit aligned with the decisions. Update [chat-sessions.md](../packages/acn/docs/chat-sessions.md) and the [Chat keep list](../.cursor/skills/portable-rebase-followup/chat-keep.md) when Chat behavior itself changed.
- Append the judgment record in [portable-upgrade-judge.md](./portable-upgrade-judge.md), including a skip mark when the verdict was `defer`.
- Point publish steps at [portable-release.md](./portable-release.md). GitHub compare of `portable` against official `main` remains large after a rebase.
