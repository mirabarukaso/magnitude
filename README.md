# Magnitude (`portable` branch)

**Unofficial portable fork build** of [Magnitude](https://github.com/magnitudedev/magnitude): Windows **CLI + embedded browser UI** for local GGUF models. This is **not** the official Magnitude Desktop app, NSIS installer, or hosted release channel.

No Electron Desktop shell, no NSIS / LocalAppData installer, no Hugging Face Hub, no cloud provider catalogs / cloud inference gateways, and no in-process Agent runtime. Allowed outbound: non-HF web search (when configured) and **loopback-only** OTLP. External agents talk to `/inference/v1`.

License: [Apache-2.0](LICENSE) (same as upstream).

**Docs:**

| Doc | Purpose |
|-----|---------|
| [docs/portable.md](docs/portable.md) | Build, layout, env, Models / Measure / Load, API overview |
| [docs/portable-planner-bundle.md](docs/portable-planner-bundle.md) | Manual Hub refresh of planner bundle (`-AllowHub` only) |
| [docs/openai-api.md](docs/openai-api.md) | OpenAI-compatible routes and examples |
| [docs/portable-upgrade-judge.md](docs/portable-upgrade-judge.md) | Decide whether incoming official `main` needs a rebase |
| [docs/portable-merge.md](docs/portable-merge.md) | Upgrade from `main`, preserve portable changes and verify the result |
| [`.cursor/skills/portable-rebase-followup`](.cursor/skills/portable-rebase-followup/SKILL.md) | After a rebase: strip unrelated surfaces, take core upgrades, keep Chat |
| [docs/portable-release.md](docs/portable-release.md) | Fork, default branch, GitHub Release, checksums, smoke test |

## Download and run

1. From **this fork’s** [GitHub Releases](../../releases) (after a release is published), download the portable zip only — e.g. `magnitude-portable-windows-<version>-windows-x64-msvc.zip`.
2. Extract into a folder (or over an existing portable tree to upgrade). Overwriting an old tree replaces seed `config.json`; a prior complete config is restored from `config.backup.json` on the next start when needed ([docs/portable.md](docs/portable.md#config-overwrite-safety)).
3. Run `run-portable.cmd`.
4. Point Model locations at a local GGUF folder; use **Measure** then **Load**. If Load hits missing/stale hardware prices, Measure runs once automatically and Load retries.

Details: [docs/portable-release.md](docs/portable-release.md) · day-to-day layout: [docs/portable.md](docs/portable.md).

## Support / Issues

Please file bugs and feature requests against the **official** Magnitude repository:

**https://github.com/magnitudedev/magnitude/issues**

Do not use this fork’s issue tracker for upstream product bugs. For portable-packaging questions that only apply to this fork’s zip or docs, prefer a short note in the Release discussion or a fork issue that clearly states it is fork-specific — still prefer the official tracker when the behavior exists on `main` as well.

## vs `main`

### Removed

| Area | On `main` | On `portable` |
|------|-----------|---------------|
| Desktop app | Electron Desktop + NSIS / Linux packages | Sources and packaging removed; not built |
| Product docs site | Mintlify `docs/*.mdx` (docs.magnitude.dev style) | Replaced by this README + `docs/portable.md` (+ `docs/openai-api.md`) |
| GitHub Actions / Changesets | Release, Docker, Desktop, integrations CI; `.changeset` | Removed on this branch (local portable build only) |
| Extra packages | `acn-dashboard`, `markdown-cst`, `integrations/*`, Docker packaging | Removed |
| Official Agent V1 | In-process agent loop, Session RPC, working folders, files panel, skills | Not shipped. Lightweight Chat tree stays. External agents use `/inference/v1` |
| Obsolete official packages | Official `main` already deleted `ai`, `providers`, `tracing`, `event-core`, `harness`, `skills`, `roles`, `scratchpad`, `shell-classifier`, `dom-extract`, `vcs`, and the old large `packages/agent` tree | Stay deleted. Do not restore them |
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
| DoesNotFit load | Assessment refuses Load | **Force load** after a warning; Unsupported still refuses Load |

### Added / kept

| Area | On `portable` |
|------|----------------|
| Portable home | Relocatable `run-portable.cmd` (`MAGNITUDE_HOME=%~dp0`), Windows Job via `magnitude-launcher.exe` |
| Build / clean | Incremental: `scripts/build-portable-cli-windows.ps1`; clean: `scripts/clean-portable-windows.ps1` |
| Publish artifact | `scripts/build-release-portable-windows.ps1` → `release/dist/magnitude-portable-windows-*.zip` (extract-and-run; host tarballs discarded) |
| Browser UI | Models, lightweight Chat, Settings and API (no Explore / HF / Desktop update chrome, no Agent / files / skills) |
| On-demand Measure | **Measure** = fast fit check; first **Load** does hardware measurement + kernel compile (one-time). **Est. tok/s** refreshes from observed decode after each finished generation (even after Measure/`Estimated`). VRAM/RAM change → Measure again. Load refused with `prices_pending` → auto-Measure once + retry Load |
| Config overwrite safety | Complete `config.json` mirrored to `config.backup.json`; portable seed overwrite restored from backup on start |
| Chat | Portable keeps the lightweight Chat tree, not official Agent V1 / Session. New chats prefer the loaded model. Edit/retry creates siblings with a `<index/N>` pager; Fork starts a new chat. Sidebar list, rename and delete. Adjustable S–XXL font size and content width, context gauge and thinking controls — [chat sessions](packages/acn/docs/chat-sessions.md) |
| Local file picks | Projector / chat-template Path choices with browser file picker |
| OpenAI surface | `/inference/v1` + llama-style `/props` for local clients and external agents. The service does not run an agent. See `docs/openai-api.md` |
| Non-HF web search | Exa-style tool search when configured (not Hugging Face) |
| Loopback OTLP | Optional local collector only (`127.0.0.1` / `localhost`) |

## Engineering notes

Repo-wide agent guidance remains in [AGENTS.md](AGENTS.md) and package READMEs.

**Upgrading from `main`:** fetch official `main`, read the [current milestone](docs/portable-upgrade-judge.md#current-milestone), then run the [upgrade judgment](docs/portable-upgrade-judge.md). Diff from that milestone official SHA. Rebase only when core inference or the shared runtime portable still ships has changed. If the incoming delta is only UI or already stripped surfaces, record a skip mark and stop. When a rebase is warranted, follow the [upgrade playbook](docs/portable-merge.md), the [portable module map](docs/portable-modules/README.md) and the [rebase follow-up skill](.cursor/skills/portable-rebase-followup/SKILL.md). Back up both branches, fast-forward local `main` from the official remote and rebase on a temporary branch. Compare the result with both the old `portable` and new `main` before moving `portable`. Publishing is separate. GitHub compare of `portable` against official `main` stays large: the product surfaces differ. Keep the fork default branch on `portable`.

**RED LINE:** build, packaging and serve must not download product assets or access the default user Magnitude directories. [Planner bundles](docs/portable-planner-bundle.md) are local inputs; upgrade notices are hints only. Build [upgrade files](docs/portable.md#build-and-clean) under `release/portable-windows/` and copy them to a separate installation.

**Publishing a fork Release:** [docs/portable-release.md](docs/portable-release.md) (push `portable`, set default branch, tag, attach zip + SHA-256).
