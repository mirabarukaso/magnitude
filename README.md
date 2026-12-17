# Magnitude (`portable` branch)

Portable Windows **CLI + embedded browser UI** for running local GGUF models. No Electron Desktop shell, no NSIS / LocalAppData installer, no Hugging Face Hub.

How to build, run, and call the API: **[docs/portable.md](docs/portable.md)**.

## vs `main`

### Removed

| Area | On `main` | On `portable` |
|------|-----------|---------------|
| Desktop app | Electron Desktop + NSIS / Linux packages | Sources and packaging removed; not built |
| Product docs site | Mintlify `docs/*.mdx` (docs.magnitude.dev style) | Replaced by this README + `docs/portable.md` |
| GitHub Actions / Changesets | Release, Docker, Desktop, integrations CI; `.changeset` | Removed on this branch (local portable build only) |
| Extra packages | `acn-dashboard`, `markdown-cst`, `integrations/*`, Docker packaging | Removed |
| Install footprint | `%LOCALAPPDATA%`, uninstall registry, PATH registration | Not used; `MAGNITUDE_HOME` via relocatable `run-portable.cmd` |
| First-run onboarding | “Start with a model” modal | Skipped |
| Hugging Face Hub | Search, pull, login, OAuth, hub downloads | Hard-rejected in CLI / ACN / engine |
| Explore / Popular | Curated Explore + “Popular on Hugging Face” | Removed from UI and feeds |
| Update trust in CLI-only | Hosted update JSON in some packages | CLI-only payload has no update-configuration / trust JSON |

### Disabled

| Area | On `main` | On `portable` |
|------|-----------|---------------|
| Startup model work | Auto assessment pool, enrichment, download resume | Idle until `models assess` (`run-model-work`) or Load triggers on-demand assess; adding a folder does not start Measuring |
| Hosted updates | `serve` may check magnitude.dev; `magnitude update` | Checks skipped; `update` refused |
| Engine binary fetch | May fall back to GitHub Release | Local Installation only (`MAGNITUDE_ICN_PATH` / staged `engine/`) |
| External model discovery | May scan HF / LM Studio / llama.cpp / Ollama caches | Off under portable / discovery flags |
| Default auto-download updates | Often treated as on | Forced off in portable `config.json` |
| Context / fit gate | Non-fitting context rungs rejected | Portable allows any ladder rung; fit is advisory |
| DoesNotFit load | Assessment refuses Load | Warning in UI; Load still allowed (Unsupported still refused) |

### Added

| Area | On `portable` |
|------|----------------|
| Portable home | Relocatable `run-portable.cmd` (`MAGNITUDE_HOME=%~dp0`), Windows Job via `magnitude-launcher.exe` |
| Build / clean | Incremental: `scripts/build-portable-cli-windows.ps1`; clean: `scripts/clean-portable-windows.ps1` |
| Publish artifact | `scripts/build-release-portable-windows.ps1` → `release/dist/magnitude-portable-windows-*.zip` (extract-and-run; host tarballs discarded) |
| Browser UI | Models + Settings + API (no Explore / HF / Desktop update chrome) |
| On-demand Measure | **Measure** = fast fit check; first **Load** does hardware measurement + kernel compile (one-time). Speed says “After first load” until then. VRAM/RAM change → Measure again. |
| Local file picks | Projector / chat-template Path choices with browser file picker |
| OpenAI surface | `/inference/v1` + llama-style `/props`; provisional listing before Fits |

## Engineering notes

Repo-wide agent guidance remains in [AGENTS.md](AGENTS.md) and package READMEs (unchanged English engineering docs).
