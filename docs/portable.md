# Portable Magnitude (Windows CLI)

This branch ships a **portable CLI + embedded browser UI** only. There is no Electron Desktop app, no NSIS installer, no Hugging Face Hub integration, and no in-process Agent runtime. Data and binaries live under a root you choose (`MAGNITUDE_HOME`).

Comparison with `main`: see the root [README](../README.md). Publishing a fork GitHub Release: [portable-release.md](./portable-release.md).

## What it is

| Included | Not included |
|----------|--------------|
| `magnitude-launcher` / `magnitude serve` | Electron Desktop / NSIS / LocalAppData install |
| Browser UI: Models, lightweight Chat, Settings, API | Explore catalog, Popular on Hugging Face, HF login, Agent V1, files panel, skills |
| Local GGUF models from configured directories | Hub search / pull / OAuth |
| OpenAI-compatible `/inference/v1` for local clients and external agents | Hosted auto-update checks against magnitude.dev; in-process agent, files or skills |
| Local engine via Installation (`MAGNITUDE_ICN_PATH`) | Fetching ICN binaries from GitHub Releases |
| Non-HF web search (e.g. Exa) when configured | Cloud provider catalog refresh / cloud inference gateways |
| OTLP export to **loopback only** | OTLP (or any Hub/download) to remote hosts |

The service binary (`magnitude-service`) embeds the web UI at compile time. CLI `serve` starts that service; you need both in the package.

## RED LINE — no unauthorized downloads (compile or serve)

**Never** dial Hub, magnitude.dev, or other product remotes during portable **compile** or **serve**. Do not “helpfully” refresh curated catalog headers, pull models, or run catalog-tool as a side effect.

| Forbidden | Examples |
|-----------|----------|
| Default user Magnitude home I/O | `%USERPROFILE%\.magnitude`, `~/.magnitude`, `%LOCALAPPDATA%\Magnitude` |
| Network product downloads | Hub resolve / catalog-tool `build-bundle` / install.ps1 hosted fetch during build or first run |
| Silent “upgrade” side effects | Engine/runtime rewrite outside the chosen `PortableRoot` |

**Allowed:** local reuse/copy of an existing `model-planner-inputs.bundle`; stage into the chosen `PortableRoot`; local GGUF under configured folders. Host build **skips** inference smoke under `--portable-only`. After an overwrite upgrade, the engine [skips stale curated revisions in memory](./portable-planner-bundle.md#do-you-need-a-refresh) before scanning local models. No pre-launch refresh is required.

**When an external update is truly needed:** after a successful build, scripts print **hints only**. Use the standalone tool (requires `-AllowHub`) — never from serve/build:

`scripts/refresh-portable-planner-bundle.ps1` — see [portable-planner-bundle.md](./portable-planner-bundle.md).

Do **not** run `install.ps1` / `install.sh` on this fork. Every **merge/rebase** must re-run the [overreach audit](./portable-merge.md#overreach-audit-red-line--every-upgrade).

## Build and clean

Prerequisites: Visual Studio 2022 (C++), Rust (repo `rust-toolchain.toml`), Node, Bun 1.4.x, PowerShell 7, CMake/Ninja. **NSIS / Electron are not required.**

**Build in `release/`, run elsewhere.** Both builds reuse `release/portable-windows/` as upgrade output by default. To upgrade, stop the service, back up your data, then copy the contents of the incremental output or extract the release zip over the installation. Merge folders and replace matching files; do not mirror or delete files absent from the build.

**Staging check:** both builds allow an existing seed `.magnitude/config.json`. If `.magnitude/config.backup.json` exists under the default or explicit `-PortableRoot`, they stop before compiling or replacing files. Choose another output directory; do not delete the backup. This check does not scan other installations or detect running processes. A fresh installation may not have a backup yet.

The incremental build replaces the engine and seed config and removes runtime state, including chat and usage databases. The release build deletes the staging tree before recreating it; `-KeepPortableRoot` only preserves the **new** tree after packaging. The separate clean script removes build outputs unconditionally.

Both builds require a [local planner bundle](./portable-planner-bundle.md#local-build-input). Missing curated entries are acceptable; a missing bundle file stops the build.

Two scripts:

| Script | Purpose |
|--------|---------|
| `scripts/build-portable-cli-windows.ps1` | **Local iteration** — incremental Rust (`target/release-<host>/` kept), portable-only artifacts (cli-only + icn-base), cached `node.lib` |
| `scripts/build-release-portable-windows.ps1` | **Publish** — clean release inference build, stages once, ships only a portable zip |

```powershell
# Stage the files to copy over a separate installation
pwsh -NoProfile -File scripts/build-portable-cli-windows.ps1

pwsh -NoProfile -File scripts/build-portable-cli-windows.ps1 `
  -PortableRoot D:\BuildScratch\MagnitudeStage `
  -ModelsDirectory E:\Models\Magnitude

# Release zip only (extract-and-run; can overwrite an old MAGNITUDE_HOME)
pwsh -NoProfile -File scripts/build-release-portable-windows.ps1

pwsh -NoProfile -File scripts/build-release-portable-windows.ps1 `
  -ZipPath D:\dist\magnitude-portable.zip
```

| Output | Meaning |
|--------|---------|
| `release/portable-windows/` (or `-PortableRoot`) | Incremental upgrade tree — copy `cli/`, `.magnitude/` and `run-portable.cmd` together |
| `release/dist/magnitude-portable-windows-<version>-<host>.zip` | Release deliverable — zip root is `cli/`, `.magnitude/`, `run-portable.cmd` (no `./` entry; Explorer-safe). Prefer `.zip` over `.7z` for native Extract All. |

Host tarballs under `release/<host>/` are build intermediates and are **deleted after staging**. The release script also removes the staged tree unless `-KeepPortableRoot` is set. Do not publish Desktop/NSIS packages.

```powershell
# Wipe release/ outputs (including default portable-windows staging)
pwsh -NoProfile -File scripts/clean-portable-windows.ps1

# Also delete an external staging directory
pwsh -NoProfile -File scripts/clean-portable-windows.ps1 -PortableRoot D:\BuildScratch\MagnitudeStage

# Also delete compile intermediates and the repo-local planner bundle
pwsh -NoProfile -File scripts/clean-portable-windows.ps1 -Deep
```

**Build notes:** the incremental script passes `--incremental-inference --portable-only` so Cargo does not wipe `inference/target/release-<host>/` and host packaging skips unused cli/acn archives. The release script omits `--incremental-inference` (clean target) but still uses `--portable-only`. Both reuse a checksum-verified `node.lib` cache under `inference/target/node-lib/` (toolchain only; not product Hub). Bun still recompiles CLI/ACN (including `web/`) on each run. Catalog-tool / Hub product downloads are **never** invoked; post-build hints only.

## Layout and start

```text
<MAGNITUDE_HOME>/
  cli/<version>/          # magnitude.exe, magnitude-service.exe, magnitude-launcher.exe, desktop-host.node, LICENSE
  cli/current             # one-line version string (not a symlink on Windows)
  .magnitude/
    config.json           # autoDownloadUpdates=false (+ optional modelsDirectory from build)
    config.backup.json    # runtime: last complete user config (not shipped in the zip)
    engine/               # local Installation (bin, catalog, runtime, installation.json)
    models/               # default empty model dir
  run-portable.cmd        # relocatable: sets MAGNITUDE_HOME from its own folder
```

Staging strips host tarballs, absolute `magnitude-home` sidecars, and prior-run residue (`cache` / `logs` / `state` / sqlite). Those runtime dirs appear again after you serve.

### Config overwrite safety

Extracting a new zip over an existing tree replaces `.magnitude/config.json` with the portable seed (`autoDownloadUpdates`, `portablePackageVersion`, optional `modelsDirectory`). To avoid losing hand-edited settings:

1. Every successful load or save of a **complete** config (any key beyond the portable seed) refreshes `.magnitude/config.backup.json` (including `portablePackageVersion` when stamped).
2. On the next start, if `config.json` looks like that seed **and** `config.backup.json` is present, complete, and readable, Magnitude restores the backup onto `config.json`, stamps the seed’s `portablePackageVersion`, and continues.
3. If the backup’s version differs from the seed (or the backup has **no** version = legacy upgrade), a notice flag may be left; first run **logs a tip only** (no download). Same-version re-extract restores settings only.

First-run seeds with no backup are left unchanged. Corrupt backups are ignored.

On Windows, **`serve` must go through `magnitude-launcher.exe`** (Job containment). Running `magnitude.exe serve` from the version folder is rejected.

Double-click or run `run-portable.cmd` (optional args pass through to the launcher). It sets `MAGNITUDE_HOME` to the script directory (`%~dp0`), derives data/engine paths, and resolves the launcher via `cli\current` — the folder can be moved without editing the script.

```cmd
run-portable.cmd
run-portable.cmd --version
```

### Model directories

- Default: `<MAGNITUDE_HOME>\.magnitude\models`
- Override: `MAGNITUDE_MODELS_DIR=…` or absolute `modelsDirectory` in `.magnitude\config.json`

Portable mode does **not** scan Hugging Face / LM Studio / llama.cpp / Ollama caches on the machine.

## Environment variables

| Variable | Role |
|----------|------|
| `MAGNITUDE_HOME` | Portable root; data defaults to `<HOME>\.magnitude` |
| `MAGNITUDE_DATA_DIR` | Explicit data root (wins over HOME default) |
| `MAGNITUDE_MODELS_DIR` | Model read/write root (may be outside HOME) |
| `MAGNITUDE_PORTABLE=1` or `true` | Force portable gates (no external discovery, no HF Hub, manual model work). Set `MAGNITUDE_HOME` too to relocate data. |
| `MAGNITUDE_MANUAL_MODEL_WORK=1` | Idle assessment / enrichment / download resume until requested |
| `MAGNITUDE_DISABLE_HF_HUB=1` | Engine refuses Hugging Face Hub HTTP |
| `MAGNITUDE_OTEL` / `MAGNITUDE_OTEL_ENDPOINT` / `OTEL_EXPORTER_OTLP_*` | OTLP export; **loopback hosts only** (non-local endpoints are ignored) |
| `MAGNITUDE_ICN_PATH` | Local engine `installation.json` (no GitHub Release fetch) |
| `MAGNITUDE_DISABLE_EXTERNAL_MODEL_DISCOVERY=1` | Disable external model-dir scanning only |
| `MAGNITUDE_STATE_DIR` | Optional override for `<data>\state` |
| `MAGNITUDE_CACHE_ROOT` | Engine / Seismic program cache (serve sets this under `<data>\cache`) |

## Models

This branch tracks official [0.3.51](https://github.com/magnitudedev/magnitude/commit/b7cd1c34201d93cfe3d48fa74602664d73d9f9f1). Supply compatible GGUF files and any separate projector or drafter locally. Catalog / planner-bundle files stay optional local inputs.

- **Discovery:** local folders only (`modelsDirectory` / `MAGNITUDE_MODELS_DIR` / configured paths). Adding a folder **lists** models; it does **not** start Measuring or a full assessment pass.
- **No first-run “Start with a model”** onboarding screen on this branch.
- **No Hugging Face:** CLI/ACN/engine reject hub search, pull, login, and OAuth.
- **No Explore / recommend / families** on this branch.
- **Assessment / Measure / first Load:**
  - **Measure** is a fast **fit check** (`assess_one`): memory placement / DoesNotFit. It is not the full hardware benchmark.
  - While Measure runs the row shows **Measuring…**. A fitting model then shows **Load**, even while hardware measurements are pending. Speed may say **After first load** until decode estimates exist.
  - Measure also **nudges** the standing hardware measurement job so it can finish in the background before you click Load.
  - **First Load** (cold machine) does the heavy one-time work: wait for hardware figures → compile kernels → optimize → load weights. Later loads skip that wait. Settings shows `Waiting for hardware measurements` then `Compiling kernels` / `Optimizing model` / etc.
  - **Est. tok/s on the model row:** after each finished Chat / OpenAI generation, ACN records observed decode speed and refreshes the card (including when Measure / auto-Measure already published a cost-model `Estimated` prior). One-token replies and jitter under ~0.5 tok/s do not refresh. Restart rehydrates the latest sample from serving-usage history while performance would otherwise still be Pending.
  - Changing VRAM/RAM rebuilds assessments → row returns to **Measure**.
  - **`prices_pending` on Load:** if Load is refused because standing hardware prices are missing or stale, ACN **Measures once automatically and retries Load** in the same request (no extra click). Portable Load waits until the instance is Ready or Failed so a `prices_pending` refusal that arrives after Loading is admitted still triggers that retry. Console: `… hardware prices pending — measuring, then retrying Load`. If Measure or the retry still fails, the usual error is shown.
  - **Chat / on-demand load:** switching models in Chat loads through inference acquire, not the Models Load button. If that model has no current assessment, portable admission **Measures it once** (`assess_one`) and then loads, so a prior Measure of another model does not leave Chat asking to Measure again.
  - Progress: serve console `[portable] Measure RPC …` / `assess_one …`; hardware nudge logged too. Copy in `.magnitude/logs/inference.log`.
  - `magnitude models assess` still writes `run-model-work` for the whole-library background pool.
- **DoesNotFit:** after Measure, the UI offers **Force load** with a warning. The engine can still run out of memory. **Unsupported** still refuses Load. Both assessed states are **omitted** from `GET /inference/v1/models`.
- **Drafter / MTP:** Hub-free listing (local / on-disk only). If Load fails with insufficient VRAM while a Drafter is attached, portable may shed the Drafter once and retry Load.
- **Context:** portable UI and `setModelContext` allow any ladder rung; `fits` is advisory (“May not fit”), not a write lock.
- **Projector / chat template:** Auto / None / Path (and Off for template); Path uses a local file picker in the browser UI.
- Useful CLI: `magnitude models refresh` (relist only), `magnitude models assess`, `magnitude models list`.

## Web UI

Opened by `serve` (embedded app):

- **Models** — local list, Measure/Load/Stop, context / drafter / mmproj / chat-template / thinking controls
- **Chat** — portable lightweight Chat, not official Agent V1. A new chat prefers the loaded model if available for chat, otherwise the first servable text model. The picker lists loaded models first and shows file names. Edit and Retry create siblings; the active node shows a `<index/N>` pager when siblings exist. Fork creates a new chat. Sidebar lists, rename and delete. Stop ends a running turn. The context ring opens usage stats. See [chat sessions](../packages/acn/docs/chat-sessions.md).
- **API vs Chat** — browser Chat stays on the portable tree. External agents and other front ends use `/inference/v1`. This branch does not provide agent, files or skills.
- **Appearance** — change font size (S–XXL) or **Chat content width** in the composer settings or **Settings → General**. Font size scales user text, replies, thinking and code through CSS variables. The default maximum width is 760 px; enter `-1` for full available width. These preferences are stored in the browser, not in `config.backup.json`. Later official UI CSS must not override the font-size variables.
- **Settings** — theme, model locations, network, memory limits (VRAM/RAM); no login-at-startup / hosted update / HF account rows
- **API** — OpenAI-compatible access hints (Connections renamed for portable)

No Explore page, no Popular on Hugging Face, no Desktop chrome, no Start-with-a-model onboarding, no Agent / files / skills UI.

## OpenAI / llama-compatible API

Full route list, request fields, and **JSON / SSE examples**: [openai-api.md](./openai-api.md).

Base URL (loopback by default; port from `MAGNITUDE_PORT` / config / allocation):

```text
http://127.0.0.1:<port>/inference/v1
```

| Route | Notes |
|-------|--------|
| `GET /health` | Service health |
| `GET /inference` | Plain-text banner (not `/`) |
| `GET /inference/v1/models` | Ready local models; Fits served context when assessed, else provisional inventory / Fixed / GGUF max. Assessed DoesNotFit / Unsupported are omitted from this list |
| `GET /props` and `GET /inference/props` | llama.cpp-style `{ n_ctx, total_slots, model, model_path, default_generation_settings.n_ctx }` |
| `POST /inference/v1/chat/completions` | Chat completions against a loadable local model (JSON + stream) |
| `POST` / `GET` `/inference/v1/responses` | OpenAI Responses API (same local generation path) |

Field tips for clients that ignore `context_length` on `/models` and only read `/props` when `/models` fails: prefer `data[].context_length` (or `top_provider.context_length`) when `/models` succeeds, or use `/props` `n_ctx`. Per-model projector / chat-template / thinking defaults apply as configured in the UI. No cloud Codex / Hermes / Claude Code proxies on this branch.

Not implemented: `GET /v1/models/{id}`, `/v1/completions`, `/embeddings`.

## Diff vs `main`

See the **Removed / Disabled / Added** tables in the [README](../README.md) for product differences and the [portable module map](./portable-modules/README.md) for source paths, rebase decisions and focused checks.

## Merging / rebasing upstream

Fetch official `main`, read the [current milestone](./portable-upgrade-judge.md#current-milestone), then fill the [upgrade judgment](./portable-upgrade-judge.md) **before** any rebase. Rebase when core inference or the shared runtime portable still ships has changed. If the incoming delta is only UI or already stripped surfaces, write the skip mark and stop. When a rebase is warranted, follow the [upgrade playbook](./portable-merge.md), then the [rebase follow-up skill](../.cursor/skills/portable-rebase-followup/SKILL.md): strip unrelated surfaces, take core upgrades, and keep Chat. Keep the lightweight Chat tree and the RED LINE: builds and serve must not download product assets or touch the default user Magnitude directories.

## Publishing

Fork, default branch, Release notes, checksums, and smoke checks: **[portable-release.md](./portable-release.md)**. File product issues at the [official Magnitude tracker](https://github.com/magnitudedev/magnitude/issues).
