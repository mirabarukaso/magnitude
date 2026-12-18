# Portable merge / upgrade playbook

How to bring official `main` into the `portable` branch without reintroducing removed outbound surfaces, and without replacing portable chat / fork features with upstream linear chat.

Gates and product intent: root [README](../README.md) and [portable.md](./portable.md). Chat tree protocol: [`packages/acn/docs/chat-sessions.md`](../packages/acn/docs/chat-sessions.md) (also linked from [AGENTS.md](../AGENTS.md)). After strip + rebuild, publish with [portable-release.md](./portable-release.md).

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

See [portable.md — RED LINE](./portable.md#red-line--build-must-not-touch-the-default-user-magnitude-home).

## Tiered upgrade workflow (A–D)

Classify every incoming path before resolving conflicts. Default merge style: **`git merge origin/main` into `portable`** (record conflict resolution in history), then finish strip in the **same** upgrade — not “merge now, strip later.”

| Tier | Take / keep | Action on conflict |
|------|-------------|--------------------|
| **A — Core** | `inference/engine/**`, `inference/seismic/**`, catalog / conversion (e.g. Mistral 5 / NemoChonk), service residency if touched | **Accept upstream.** Re-smoke Load / `prices_pending` after. |
| **B — Portable product** | `scripts/build-portable*.ps1`, `web/src/portable-strip.ts`, `**/portable.rs`, `isPortableRuntime`, OTLP loopback, Measure UX, Drafter hub-free | **Prefer portable.** |
| **C — Fork features** | [`packages/storage/src/config/config-backup.ts`](../packages/storage/src/config/config-backup.ts), auto-Measure in [`packages/acn/src/model-commands.ts`](../packages/acn/src/model-commands.ts), chat tree / UI | **Prefer portable.** Do **not** replace with `main` linear chat. |
| **D — Strip** | `.changeset`, `packages/release/**` NSIS / Desktop installer, revived Desktop / CI / Explore / HF / cloud routes, Mintlify `docs/*.mdx` | **Delete or re-gate** per README Removed / Disabled tables. |

**Low priority / re-strip (not portable product):** CLI HF pagination, harness connectors, Mintlify docs, Windows installer C sources — cut or leave gated; do not spend review time merging them as product.

```text
git fetch origin main
# confirm tip (note SHA)
git merge origin/main          # on portable; no force
# resolve by tiers A → B → C → D
# re-run strip checklist below
# smoke (see Smoke after upgrade)
# docs: keep this file + README “Upgrading from main” aligned
# publish: docs/portable-release.md  (do not push until reviewed)
```

Prefer **merge** when you need a single recorded conflict-resolution commit (matches prior portable upgrades). Prefer **rebase** only when history must stay linear — same strip obligations either way.

## Chat quarantine (list only — do not merge ACN chat from main)

Portable owns session **tree** protocol (edit / retry siblings, fork, active path). That is specified in [`packages/acn/docs/chat-sessions.md`](../packages/acn/docs/chat-sessions.md). Official `main` in recent ranges often has **no** changes under ACN / web chat; when it does, treat those paths as quarantine.

### Quarantine paths (conflict → prefer portable + chat-sessions.md)

- `packages/acn-protocol/src/schemas/session-event.ts`, `chat-message.ts`, `chat.ts`
- `packages/acn/src/chat/**`
- `packages/storage/src/chat/**`
- `web/src/components/chat/**`
- `packages/client-common/src/chat/**`

### Chat-adjacent upstream (engine only — take with Tier A)

These are **inference chat templates / grammar**, not ACN session protocol. Take them with the engine upgrade:

- `inference/engine/chat/**` (e.g. `templates.rs`, `artifacts.rs`, tool grammar tests)
- `inference/engine/templates/**` (native Jinja, float digits, patches under `provenance/patches/`)

After the conflict pass, record a short **Chat quarantine report**: any conflicted quarantine paths, and confirmation that ACN chat stayed on portable. If upstream touched only engine templates, say so explicitly.

## `config.backup` (Tier C)

Zip overwrite replaces seed `config.json`. Portable mirrors a complete config to `config.backup.json` and restores it on start when the live file is only a seed.

- Implementation: `packages/storage/src/config/config-backup.ts` + `storage.ts` (`configBackupFile` under `MAGNITUDE_HOME`)
- Product copy: [portable.md — Config overwrite safety](./portable.md#config-overwrite-safety)
- On merge conflict in storage config paths: **prefer portable**

## `prices_pending` auto-Measure + Load retry (Tier C)

Cold Load can refuse with `prices_pending` while hardware prices are missing/stale. Portable Load path: detect that refusal → run Measure **once** → retry Load.

- Implementation: `isPricesPendingFailure` + Load retry in `packages/acn/src/model-commands.ts`
- On merge conflict in model-commands Load path: **prefer portable**
- Focused check: `bun test src/model-commands.test.ts` under `packages/acn` (includes “measures once then retries Load”)

## Before every merge **or rebase** (mandatory overreach audit)

Do this on the **incoming tip**, then again on the **working tree after conflict resolution**. Same rules for `git merge` and `git rebase`.

1. **Read the README Removed / Disabled tables** — they are the strip checklist.
2. **Diff the incoming tip** (`git log portable..origin/main --oneline`, then classify by tier A–D).
3. **Assume new Hub / Explore / cloud / update / remote-telemetry / default-home code will land** and plan to delete or gate it before shipping a portable build.
4. **List chat-adjacent engine deltas**; quarantine ACN chat paths (do not merge `main` session tree).
5. **Run the overreach audit below** — fail the upgrade if any item is red.
6. **Do not merge-and-forget** — finish strip + audit in the same upgrade, or leave an explicit follow-up list of paths still to cut.

### Overreach audit (RED LINE — every upgrade)

Search the merge/rebase delta (`git diff <portable-tip>..<upstream-tip>` and the post-resolve tree) for:

| Check | How / where | Fail if |
|-------|-------------|---------|
| Default user home as model-store / cache | `rg '~/.magnitude|USERPROFILE.*\\.magnitude|homedir\\(\\).*magnitude' package.json inference/package.json scripts packages/release/resources` | Any **build** or **catalog** script still points store/cache at user home |
| Any product download (compile or serve) | No catalog-tool, no Hub, no install.ps1 in build/serve; hints → `refresh-portable-planner-bundle.ps1 -AllowHub` only; portable-only skips inference smoke | Auto Hub / first-run catalog refresh / `-RebuildCatalog` downloading |
| Hosted installer revived | `install.ps1` / `install.sh` entry must refuse unless `MAGNITUDE_ALLOW_OFFICIAL_INSTALLER=1` | Entry path installs into `%USERPROFILE%\.magnitude` / `~/.magnitude` without refuse |
| `cache:clear` / derived-cache scripts | `scripts/clear-derived-cache.ts` | Clears `homedir()/.magnitude` when `MAGNITUDE_HOME` / `MAGNITUDE_DATA_DIR` unset (must use repo scratch or portable data root) |
| Hub / download without gate | New call sites in `inference/service/models`, ACN HF, CLI pull | Missing `huggingface_hub_disabled` / `isPortableRuntime` refuse |
| Explore / cloud / update / remote OTLP | web Explore, recommendations, provider catalog, gateways, telemetry | Revived without `PORTABLE_STRIP_*` / loopback / portable no-op |
| Desktop / CI / Changesets / Mintlify | `desktop/`, `.github/workflows`, `.changeset`, `docs/*.mdx`, `windows-installer.c` | Paths reappear on the branch |
| Engine delivery | Only `Stage-PortableWindowsLayout` into chosen `PortableRoot` | Compile-time tool writes engine/runtime into default user home |

**Record in the upgrade reply:** which audit rows were checked, any hits, and how they were confined or refused.

## Strip checklist (re-run after conflict resolution)

### Must stay gone or hard-gated

| Surface | Typical locations | Portable expectation |
|---------|-------------------|----------------------|
| Hugging Face Hub HTTP | `inference/service/models` preview/download, `send_hub_request`, ACN HF account / search / pull | Refuse when `MAGNITUDE_PORTABLE` / `MAGNITUDE_HOME` / `MAGNITUDE_DISABLE_HF_HUB` |
| Explore / Popular / recommend feeds | `web/` Explore UI, ACN `recommendations`, engine Explore catalog attach | `PORTABLE_STRIP_EXPLORE`; empty Explore; no curated feeds |
| Hub-backed drafter catalog | `assess_auto_drafter_rungs`, `catalog_bundle_materials`, `drafter_list` Hub reach | Hub-free list only; never fail context options on catalog Hub resolve |
| Cloud provider catalog refresh | `provider-model-catalog.ts` | Refresh no-op; local offerings only |
| Cloud inference gateways | Codex / Hermes / Claude Code proxies in ACN server | Routes not registered |
| Hosted updates | CLI update, Desktop update chrome, magnitude.dev checks | Skipped / refused; portable Settings copy |
| Engine binary fetch | ACN ICN `Release` + GitHub Releases URL | Portable → local `Installation` only |
| External model discovery | HF / LM Studio / llama.cpp / Ollama cache scans | Off under portable env |
| Remote OTLP | `MAGNITUDE_OTEL*` / `OTEL_EXPORTER_OTLP_*`, ACN `tracing.ts`, Rust `telemetry.rs` | Non-loopback ignored |
| Desktop / NSIS / Changesets / Mintlify docs site | packaging, `.changeset`, `docs/*.mdx`, `windows-installer.c` | Not on this branch (`git rm` modify/delete conflicts that revive them) |
| Catalog-tool / Hub at build or serve | `build-portable*.ps1`, ACN first-run refresh, `MAGNITUDE_ALLOW_CATALOG_BUILD` | Must stay absent; tips after build only |
| Hosted CLI/Desktop installers | `packages/release/resources/install.ps1`, `install.sh` | Entry refuses unless `MAGNITUDE_ALLOW_OFFICIAL_INSTALLER=1`; never run from portable build |
| Derived-cache clear | `scripts/clear-derived-cache.ts` | `MAGNITUDE_DATA_DIR` / `MAGNITUDE_HOME` / repo `portable-catalog-store` only — never silent `homedir()/.magnitude` |
| HF paste / login UI copy | `candidate-errors.ts`, Drafter picker, Settings HF row | Portable copy: local GGUF / absolute path only |

### Portable detection (keep aligned)

Treat as portable when **any** of:

- `MAGNITUDE_HOME` non-empty
- `MAGNITUDE_PORTABLE=1` / `true`
- (engine) `MAGNITUDE_DISABLE_HF_HUB=1` for Hub refuse only

TypeScript: `isPortableRuntime` / `isMagnitudePortable`. Rust: `portable::is_portable` / `huggingface_hub_disabled`. UI compile flags: `PORTABLE_CLI_UI`, `PORTABLE_STRIP_EXPLORE`.

If one layer keys only on `MAGNITUDE_PORTABLE` and another on `MAGNITUDE_HOME`, Hub or Explore can leak after a merge — fix the mismatch before shipping.

### High-risk merge regressions (context / Drafter)

These broke after a `main` merge once; re-check them every upgrade:

1. **Context picker** — `assess_contexts` / `assess_auto_drafter_rungs` must not `?` through Hub `resolve_material` / `catalog_bundle_materials` under portable. Plain rungs must still load if Auto drafter assessment cannot run offline.
2. **Drafter picker** — list via `drafter_list_hub_free`; Embedded / Local / on-disk only. No “Paste a Hugging Face link…” copy (`candidate-errors` + picker placeholder).
3. **`model_target`** — catalog IDs without local release headers must not dial Hub; fall back to installed custom material or fail offline-cleanly.

## Smoke after upgrade

Cheapest checks that answer the question first; escalate only if something conflicted heavily.

1. **Strip presence** — no `.changeset/`, no `docs/*.mdx`, no Desktop tree, no `windows-installer.c`; `portable.rs` / `isPortableRuntime` / `portable-strip.ts` still agree on env.
2. **`config.backup`** — `bun test src/config/storage.test.ts` under `packages/storage` (backup + restore after portable seed overwrite).
3. **`prices_pending`** — `bun test src/model-commands.test.ts` under `packages/acn` (auto-Measure once + Load retry).
4. **Manual / product smoke** (when shipping a zip): config restore after overwrite → cold Load → Context dialog → Drafter dialog (embedded / local) → chat edit / retry / fork (verify **portable** chat still works; do **not** pull `main` ACN chat).
5. Optional: incremental `scripts/build-portable-cli-windows.ps1` if Tier A engine conflicts were large.

## Docs after an upgrade

- Update README Removed / Disabled / Added if the strip set changed.
- Keep this file’s tier table and strip checklist in sync with real gates (`portable.rs`, `portable-strip.ts`, ACN `isPortableRuntime`, OTLP loopback helpers).
- Point publish steps at [portable-release.md](./portable-release.md).

## Playbook summary

```text
fetch → classify (A–D + chat quarantine list) → merge origin/main
  → tiered resolve → strip → quarantine report → smoke → portable-release.md
```
