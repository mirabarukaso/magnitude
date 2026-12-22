# Inference and models

[Module map](README.md) · [Model behavior](../portable.md#models) · [Engine checks](../../inference/AGENTS.md)

## Engine and templates — UPSTREAM

Take upstream kernels, model families, conversion, compiler, scheduling and grammar changes. `inference/engine/chat/`, `inference/engine/src/chat/` and `inference/engine/templates/` implement inference, not the [ACN session tree](state.md#session-tree--preserve) and not official Agent V1. Review these shared boundaries even on a clean merge:

- **OVERRIDE:** [host.rs](../../inference/engine/src/host.rs) must keep upstream architecture-aware draft binding alongside `with_chat_template_disabled` and `with_chat_template_source`. Check [template resolution](../../inference/engine/chat/src/templates.rs) and [chat operations](../../inference/engine/src/chat/operations.rs) for new paths that bypass Off or Path.
- **OVERRIDE:** retain [portable cache precedence](build.md#cache-paths--override) when accepting Seismic changes. Keep Windows compatibility checks separate from hardware measurements.

**Check:** inspect both default and custom template paths and the handling of an incompatible drafter. Verify the [Windows compile targets](../portable-merge.md#smoke-after-upgrade) for affected native code. Compilation alone does not exercise installation startup.

## Planner bundle — OVERRIDE

Take `inference/catalog/models.json` and `models.lock.json` together. A new lock can invalidate an existing model **without changing its ID**. A successful build with a reused bundle does not guarantee startup.

1. [open_installation_catalog](../../inference/service/server/src/startup.rs) checks the build and executable, then loads the bundle before local model discovery. Do not turn an integrity error into a blanket fallback.
2. [load_release_catalog](../../inference/service/models/src/catalog.rs) checks the original manifest's digest coverage and declared sizes before filtering. With Hub disabled, `catalog_from_planner_inputs` skips missing declarations and obsolete target or separate draft pins. Retired entries must not seed weight samples, path headers or content headers.
3. An initially nonempty bundle may have zero compatible entries. An empty manifest, unreadable bundle or invalid retained material remains an error. Keep strict coverage for normal online loading and bundle generation. Never run `catalog-tool` from build, `serve` or the [upgrade notice](state.md#overwrite-recovery--preserve).

**Check:** after catalog, lock or loader changes, use a previous local bundle with some surviving entries and a separate draft from another repository. From `inference/` in a disposable developer shell:

```powershell
$env:MAGNITUDE_HOME = "$PWD\target\portable-catalog-test"
$env:MAGNITUDE_DATA_DIR = "$env:MAGNITUDE_HOME\.magnitude"
$env:MAGNITUDE_CATALOG_BUNDLE = "$PWD\target\catalog-inputs\model-planner-inputs.bundle"
cargo test --offline --locked -p magnitude-service-models --lib portable_upgrade -- --include-ignored --nocapture
```

Use an existing [local input](../portable-planner-bundle.md#local-build-input), not a running installation. If unavailable, report the fixture check as unrun. Do not refresh the fixture. Check the retained count and the simulated draft-only and all-pins-changed cases.

## Context and Drafter — OVERRIDE

Review [assessment/candidates.rs](../../inference/service/server/src/assessment/candidates.rs) as one decision path:

- `assess_contexts` and `assess_auto_drafter_rungs`: a missing offline Auto candidate must not remove plain context options. Do not propagate a Hub resolution failure through the whole picker.
- `model_target` and `catalog_bundle_materials`: use installed custom material where available; otherwise report an offline failure without fetching missing headers.
- `drafter_list_hub_free`: allow embedded, installed and local file options only. Keep [Drafter picker](../../web/src/components/models/drafter-picker.tsx), [candidate errors](../../web/src/components/candidate-errors.ts) and [file picker](../../web/src/components/models/file-path-picker.tsx) consistent. Never suggest a Hub link.

**Check:** confirm the offline path also handles an empty drafter list. Use [Context picker tests](../../web/src/components/models/context-picker.test.tsx) for advisory fit and inspect [candidate tests](../../inference/service/server/src/assessment/candidate_tests.rs) for the changed branch.

## Measure and Load — OVERRIDE

- [Store runtime](../../inference/service/server/src/store_runtime.rs) and [manual_model_work](../../inference/service/server/src/portable.rs): folder discovery does not start background assessment, enrichment or download resume. Keep the explicit `run-model-work` request and on-demand Load path.
- [Residency controller](../../inference/service/server/src/residency/controller.rs) and [local model UI](../../web/src/components/models/your-models.tsx): `DoesNotFit` permits a warned Force load; `Unsupported` remains blocked. Keep Measure available after assessment invalidation. Portable load admission (`portable_serving_target`) Measures the requested model once when it is Unassessed or Assessing, so Chat on-demand load is not refused with “click Measure first” after another model was Measured.
- [ACN loadModel](../../packages/acn/src/model-commands.ts): `isPricesPendingFailure` triggers one assessment and one Load retry. Portable Load waits for Ready/Failed so a `prices_pending` refusal after Loading admission still retries. Keep eligible Drafter/MTP VRAM recovery separate: cancel the failed warm demand before retrying without the drafter. Do not turn other failures into retry loops.
- [Observed decode speed](../../packages/acn/src/observed-decode-speed.ts) must still update after generation rather than leaving the estimate frozen.

**Check:** use [model command tests](../../packages/acn/src/model-commands.test.ts), [speed tests](../../packages/acn/src/observed-decode-speed.test.ts) and [owned model tests](../../web/src/components/models/owned-models.test.tsx) for the affected case. Follow [hardware check rules](../../AGENTS.md#running-checks-and-measurements) if actual inference is required.
