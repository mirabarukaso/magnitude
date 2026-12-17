# Magnitude (`portable` branch)

Portable Windows **CLI + embedded browser UI** for running local GGUF models. No Electron Desktop shell, no NSIS / LocalAppData installer, no Hugging Face Hub, no cloud provider catalogs / cloud inference gateways. Allowed outbound: non-HF web search (when configured) and **loopback-only** OTLP.

How to build, run, and call the API: **[docs/portable.md](docs/portable.md)** · OpenAI routes: **[docs/openai-api.md](docs/openai-api.md)** · Merging / rebasing `main`: **[docs/portable-merge.md](docs/portable-merge.md)** (strip checklist before shipping).

## vs `main`

### Removed

| Area | On `main` | On `portable` |
|------|-----------|---------------|
| Desktop app | Electron Desktop + NSIS / Linux packages | Sources and packaging removed; not built |
| Product docs site | Mintlify `docs/*.mdx` (docs.magnitude.dev style) | Replaced by this README + `docs/portable.md` (+ `docs/openai-api.md`) |
| GitHub Actions / Changesets | Release, Docker, Desktop, integrations CI; `.changeset` | Removed on this branch (local portable build only) |
| Extra packages | `acn-dashboard`, `markdown-cst`, `integrations/*`, Docker packaging | Removed |
| Install footprint | `%LOCALAPPDATA%`, uninstall registry, PATH registration | Not used; `MAGNITUDE_HOME` via relocatable `run-portable.cmd` |
| First-run onboarding | “Start with a model” modal | Skipped |
| Hugging Face Hub | Search, pull, login, OAuth, hub metadata / file downloads, upstream update sweeps | Hard-rejected in CLI / ACN / engine; HF catalog not attached; download start / resume refused |
| Explore / Popular / recommendations | Curated Explore + “Popular on Hugging Face” + recommend feeds | Removed from UI and ACN feeds |
| Hub-backed drafter catalog | Hub reach to list / pin drafters | Hub-free local listing only (on-disk / absolute paths / already installed) |
| Cloud provider catalog | Remote provider model catalogs refresh over the network | Portable refresh is a no-op; local offerings only |
| Cloud inference gateways | Codex / Hermes / Claude Code proxies to cloud APIs | Routes not registered; local OpenAI / Anthropic → ICN only |
| Update trust in CLI-only | Hosted update JSON in some packages | CLI-only payload has no update-configuration / trust JSON |

### Disabled

| Area | On `main` | On `portable` |
|------|-----------|---------------|
| Startup model work | Auto assessment pool, enrichment, download resume | Idle until `models assess` (`run-model-work`) or Load triggers on-demand assess; adding a folder does not start Measuring |
| Hosted updates | `serve` may check magnitude.dev; `magnitude update` | Checks skipped; `update` refused |
| Engine binary fetch | May fall back to GitHub Release | Local Installation only (`MAGNITUDE_ICN_PATH` / staged `engine/`) |
| External model discovery | May scan HF / LM Studio / llama.cpp / Ollama caches | Off under portable / discovery flags |
| Default auto-download updates | Often treated as on | Forced off in portable `config.json` |
| Remote OTLP | `MAGNITUDE_OTEL*` / `OTEL_EXPORTER_OTLP_*` may point anywhere | Non-loopback endpoints ignored; export only to localhost / `127.0.0.0/8` / `::1` |
| Context / fit gate | Non-fitting context rungs rejected | Portable allows any ladder rung; fit is advisory |
| DoesNotFit load | Assessment refuses Load | Warning in UI; Load still allowed (Unsupported still refused) |

### Added / kept

| Area | On `portable` |
|------|----------------|
| Portable home | Relocatable `run-portable.cmd` (`MAGNITUDE_HOME=%~dp0`), Windows Job via `magnitude-launcher.exe` |
| Build / clean | Incremental: `scripts/build-portable-cli-windows.ps1`; clean: `scripts/clean-portable-windows.ps1` |
| Publish artifact | `scripts/build-release-portable-windows.ps1` → `release/dist/magnitude-portable-windows-*.zip` (extract-and-run; host tarballs discarded) |
| Browser UI | Models + Settings + API (no Explore / HF / Desktop update chrome) |
| On-demand Measure | **Measure** = fast fit check; first **Load** does hardware measurement + kernel compile (one-time). Speed may use observed decode after first gen. VRAM/RAM change → Measure again. |
| Local file picks | Projector / chat-template Path choices with browser file picker |
| OpenAI surface | `/inference/v1` + llama-style `/props`; see `docs/openai-api.md` |
| Non-HF web search | Exa-style tool search when configured (not Hugging Face) |
| Loopback OTLP | Optional local collector only (`127.0.0.1` / `localhost`) |

## Engineering notes

Repo-wide agent guidance remains in [AGENTS.md](AGENTS.md) and package READMEs (unchanged English engineering docs).

**Upgrading from `main`:** rebase or merge, then run the strip checklist in [docs/portable-merge.md](docs/portable-merge.md) before the next portable build. Assume Hub / Explore / cloud catalog / remote OTLP / HF UI copy will reappear and cut them again.
