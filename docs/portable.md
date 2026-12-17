# Portable Magnitude (Windows CLI)

This branch ships a **portable CLI + embedded browser UI** only. There is no Electron Desktop app, no NSIS installer, and no Hugging Face Hub integration. Data and binaries live under a root you choose (`MAGNITUDE_HOME`).

Comparison with `main`: see the root [README](../README.md).

## What it is

| Included | Not included |
|----------|--------------|
| `magnitude-launcher` / `magnitude serve` | Electron Desktop / NSIS / LocalAppData install |
| Browser UI: Models, Settings, API | Explore catalog, Popular on Hugging Face, HF login |
| Local GGUF models from configured directories | Hub search / pull / OAuth |
| OpenAI-compatible `/inference/v1` | Hosted auto-update checks against magnitude.dev |
| Local engine via Installation (`MAGNITUDE_ICN_PATH`) | Fetching ICN binaries from GitHub Releases |

The service binary (`magnitude-service`) embeds the web UI at compile time. CLI `serve` starts that service; you need both in the package.

## Build and clean

Prerequisites: Visual Studio 2022 (C++), Rust (repo `rust-toolchain.toml`), Node, Bun 1.4.x, PowerShell 7, CMake/Ninja. **NSIS / Electron are not required.**

```powershell
# From the repo root
pwsh -NoProfile -File scripts/build-portable-cli-windows.ps1

pwsh -NoProfile -File scripts/build-portable-cli-windows.ps1 `
  -PortableRoot D:\MagnitudeRuntime `
  -ModelsDirectory E:\Models\Magnitude
```

| Output | Meaning |
|--------|---------|
| `release/portable-windows/` (or `-PortableRoot`) | **Only deliverable** — ready-to-run tree (CLI, service, engine, `run-portable.cmd`) |

Host tarballs under `release/<host>/` are build intermediates and are **deleted after staging**. Ship by copying or zipping the portable root. Do not publish Desktop/NSIS packages.

```powershell
# Wipe release/ outputs (including default portable-windows staging)
pwsh -NoProfile -File scripts/clean-portable-windows.ps1

# Also wipe an external PortableRoot
pwsh -NoProfile -File scripts/clean-portable-windows.ps1 -PortableRoot D:\MagnitudeRuntime

# Also wipe compile intermediates (release engine target, bun binaries, web/dist, native dist)
pwsh -NoProfile -File scripts/clean-portable-windows.ps1 -Deep
```

**Build note:** the one-shot host release path deletes `inference/target/release-<host>/` before a full `cargo build --release`, and always Bun-compiles CLI and ACN (including a full `web/` build). Small code changes still take a long full rebuild if you re-run the portable script.

## Layout and start

```text
<MAGNITUDE_HOME>/
  cli/<version>/          # magnitude.exe, magnitude-service.exe, magnitude-launcher.exe, desktop-host.node, LICENSE
  cli/current             # one-line version string (not a symlink on Windows)
  .magnitude/
    config.json           # autoDownloadUpdates=false (+ optional modelsDirectory from build)
    engine/               # local Installation (bin, catalog, runtime, installation.json)
    models/               # default empty model dir
  run-portable.cmd        # relocatable: sets MAGNITUDE_HOME from its own folder
```

Staging strips host tarballs, absolute `magnitude-home` sidecars, and prior-run residue (`cache` / `logs` / `state` / sqlite). Those runtime dirs appear again after you serve.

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
| `MAGNITUDE_PORTABLE=1` | Force portable gates (no external discovery, no HF Hub, manual model work) |
| `MAGNITUDE_MANUAL_MODEL_WORK=1` | Idle assessment / enrichment / download resume until requested |
| `MAGNITUDE_DISABLE_HF_HUB=1` | Engine refuses Hugging Face Hub HTTP |
| `MAGNITUDE_ICN_PATH` | Local engine `installation.json` (no GitHub Release fetch) |
| `MAGNITUDE_DISABLE_EXTERNAL_MODEL_DISCOVERY=1` | Disable external model-dir scanning only |
| `MAGNITUDE_STATE_DIR` | Optional override for `<data>\state` |
| `MAGNITUDE_CACHE_ROOT` | Engine / Seismic program cache (serve sets this under `<data>\cache`) |

## Models

- **Discovery:** local folders only (`modelsDirectory` / `MAGNITUDE_MODELS_DIR` / configured paths). Adding a folder **lists** models; it does **not** start Measuring or a full assessment pass.
- **No first-run “Start with a model”** onboarding screen on this branch.
- **No Hugging Face:** CLI/ACN/engine reject hub search, pull, login, and OAuth.
- **No Explore / recommend / families** on this branch.
- **Assessment:** startup does **not** force a full-library assessment. Background pool stays idle until:
  - `magnitude models assess` writes `<MAGNITUDE_DATA_DIR>/run-model-work` (starts the pool), or
  - **Load** on a model runs **on-demand `assess_one`** for that model’s current context choice.
- **DoesNotFit:** UI shows a warning; Load is still allowed (engine may still fail for memory). **Unsupported** still refuses Load.
- **Context:** portable UI and `setModelContext` allow any ladder rung; `fits` is advisory (“May not fit”), not a write lock.
- **Projector / chat template:** Auto / None / Path (and Off for template); Path uses a local file picker in the browser UI.
- Useful CLI: `magnitude models refresh` (relist only), `magnitude models assess`, `magnitude models list`.

## Web UI

Opened by `serve` (embedded app):

- **Models** — local list, Load/Stop, context / drafter / mmproj / chat-template / thinking controls
- **Settings** — theme, model locations, network; no login-at-startup / hosted update / HF account rows
- **API** — OpenAI-compatible access hints (Connections renamed for portable)

No Explore page, no Popular on Hugging Face, no Desktop chrome, no Start-with-a-model onboarding.

## OpenAI / llama-compatible API

Base URL (loopback by default; port from `MAGNITUDE_PORT` / config / allocation):

```text
http://127.0.0.1:<port>/inference/v1
```

| Route | Notes |
|-------|--------|
| `GET /health` | Service health |
| `GET /inference/v1/models` | Ready local models; Fits served context when assessed, else provisional inventory / Fixed / GGUF max. Assessed DoesNotFit / Unsupported are omitted from this list |
| `GET /props` and `GET /inference/props` | llama.cpp-style `{ n_ctx, total_slots, model, model_path, default_generation_settings.n_ctx }` |
| `POST /inference/v1/chat/completions` | Chat completions against a loadable local model |

Field tips for clients that ignore `context_length` on `/models` and only read `/props` when `/models` fails: prefer `data[].context_length` (or `top_provider.context_length`) when `/models` succeeds, or use `/props` `n_ctx`. Per-model projector / chat-template / thinking defaults apply as configured in the UI.

Not implemented: `GET /v1/models/{id}`, `/v1/completions`, `/embeddings`.

## Diff vs `main`

See the **Removed / Disabled / Added** tables in the [README](../README.md).
