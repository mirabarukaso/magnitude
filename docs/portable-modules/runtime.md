# Runtime and network

[Module map](README.md) · [Allowed outbound traffic](../portable-merge.md#allowed-outbound-only) · [Local API](../openai-api.md)

## Portable detection — PRESERVE

Check both a non-empty `MAGNITUDE_HOME` and `MAGNITUDE_PORTABLE=1` or `true` as independent ways to select portable behavior. A flag alone does not set a safe data directory. Use an isolated root for any process you start.

- CLI and daemon: [isMagnitudePortable](../../packages/daemon-management/src/desktop-native/magnitude-paths.ts).
- ACN: [isPortableRuntime](../../packages/acn/src/portable.ts).
- Engine: [is_portable and huggingface_hub_disabled](../../inference/service/server/src/portable.rs) and the [models crate's HTTP guard](../../inference/service/models/src/preview.rs).
- Browser: [PORTABLE_CLI_UI and PORTABLE_STRIP_EXPLORE](../../web/src/portable-strip.ts) are branch constants, not runtime environment checks.

`MAGNITUDE_DISABLE_HF_HUB=1` independently blocks engine Hub access. It does not relocate data or enable all portable behavior. Compare these predicates with the [generated launcher](build.md#windows-staging-and-launch--preserve) whenever startup changes.

## Discovery and downloads — DISABLE

Trace a proposed upstream model source through **all** of these layers:

1. [Browser model screen](../../web/src/components/models/models-screen.tsx), [onboarding](../../web/src/components/models/onboarding.tsx) and [settings](../../web/src/components/settings-status.tsx): no Explore, Popular, Hub login or hosted update controls. Keep local model locations.
2. [CLI registration](../../cli/src/program.ts) and [inference commands](../../cli/src/commands/inference.ts): refuse Hub login, search, pull and curated recommendations. Keep explicit local assessment.
3. ACN [account](../../packages/acn/src/hugging-face-account.ts), [custom model commands](../../packages/acn/src/custom-model-commands.ts) and [recommendations](../../packages/acn/src/recommendations.ts): no Hub credentials, remote checks, part downloads or curated feeds. Inspect direct RPC callers, not only navigation.
4. Engine [startup](../../inference/service/server/src/main.rs), [send_hub_request](../../inference/service/models/src/preview.rs), [download start and resume](../../inference/service/models/src/download_service.rs), [transfer](../../inference/service/models/src/download.rs) and [upstream sweeps](../../inference/service/models/src/upstream_updates.rs): keep refusal before network access. A repository ID in [local planner metadata](inference.md#planner-bundle--override) is not permission to fetch.

**Check:** [externalModelDiscoveryDisabled](../../packages/acn/src/icn/discovery-roots.ts) must exclude HF, LM Studio, llama.cpp and Ollama caches without disabling explicitly configured local directories. Use the portable cases in [discovery-roots.test.ts](../../packages/acn/src/icn/discovery-roots.test.ts). Review any new HTTP client or background worker separately.

## Hosted updates and engine delivery — DISABLE

Keep the CLI [serve update initializer](../../cli/src/commands/serve-runtime.ts) unavailable and the `update` command refused. In [ICN startup](../../packages/acn/src/icn/layer.ts), a packaged portable installation resolves `MAGNITUDE_ICN_PATH` or the staged `engine/installation.json` as an `Installation`, never a downloadable `Release`. Do not forward Hub credentials.

**Check:** follow the missing-declaration path. An absent local engine must fail locally, not trigger a hosted installer, a GitHub download or a catalog rebuild.

## API and telemetry — OVERRIDE

- [ACN route registration](../../packages/acn/src/server.ts) and [inference gateway](../../packages/acn/src/inference-gateway.ts): keep `/inference/v1`, optional `/inference/anthropic`, `/props` and `/inference/props` backed by local ICN. External agents use `/inference/v1`. Keep Codex, Hermes and Claude Code proxy registrations out. Do not register Agent, files or skills RPCs. [Local provider offerings](../../packages/acn/src/local-provider-offerings.ts) must stay local; they must not fetch cloud catalogs.
- Distinguish inbound LAN access from outbound requests. Preserve the configured listener and key checks in [server tests](../../packages/acn/src/server.test.ts). Do not disable configured non-HF web search when removing cloud inference.
- [ACN tracing](../../packages/acn/src/tracing.ts) and [Rust telemetry](../../inference/service/server/src/telemetry.rs): check `isLoopbackOtlpEndpoint` and `is_loopback_otlp_endpoint` together. Permit `localhost`, `127.0.0.0/8` and `::1` only.

**Check:** inspect route registration and proxy destinations independently. Use `otlp_endpoints_accept_only_loopback` for Rust endpoint parsing and the matching ACN predicate for comparison. No external requests are needed.
