# Portable merge / upgrade strip policy

How to bring `main` (or another upstream) into the `portable` branch without reintroducing removed outbound surfaces.

Gates and product intent: root [README](../README.md) and [portable.md](./portable.md). After strip + rebuild, publish with [portable-release.md](./portable-release.md).

This document is English only.

## Allowed outbound (only)

| Kind | Rule |
|------|------|
| Non-HF web search | Exa-style / configured tool search only — never Hugging Face APIs |
| Loopback OTLP | `localhost` / `127.0.0.0/8` / `::1` only (Rust service + ACN `TracingLayer`) |

Everything else that dials the network for product features is **out**.

## Before every rebase / merge

1. **Read the README Removed / Disabled tables** and treat them as the strip checklist.
2. **Diff the incoming tip** (`git log portable..origin/main --oneline`, then spot-check the areas below).
3. **Assume new Hub / Explore / cloud / update / remote-telemetry code will land** and plan to delete or gate it before shipping a portable build.
4. **Do not merge-and-forget** — finish the strip in the same upgrade, or leave an explicit follow-up list of paths still to cut.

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
| Desktop / NSIS / Changesets / Mintlify docs site | packaging, `.changeset`, `docs/*.mdx` | Not on this branch |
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

## Suggested upgrade flow

```text
git fetch <official-remote> main
git rebase <official-remote>/main   # or merge; same strip after
# resolve conflicts preserving portable gates
# run the strip checklist above
# smoke: Models list → Measure → Context dialog → Drafter dialog (embedded shows)
# user builds: scripts/build-portable-cli-windows.ps1
```

Prefer **rebase** when history should stay linear; prefer **merge** when you need a single recorded conflict-resolution commit. Either way: **evaluate strip before the next portable zip**.

## Docs after an upgrade

- Update README Removed / Disabled / Added if the strip set changed.
- Keep this file’s checklist in sync with real gates (`portable.rs`, `portable-strip.ts`, ACN `isPortableRuntime`, OTLP loopback helpers).
