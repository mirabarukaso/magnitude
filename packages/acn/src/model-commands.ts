import { HttpClient, HttpClientRequest } from "@effect/platform"
import { Cause, Context, Deferred, Effect, Exit, Fiber, Layer, Option, Ref, Schema, Stream } from "effect"
import {
  ModelVersionNotRunnable,
  LocalModelMutationFailed,
  canonicalLocalModelId,
  type ContextChoice,
  type LocalInferenceError,
  type LocalModelPart,
  type LocalModelSyncOutcome,
  type ModelId,
} from "@magnitudedev/acn-protocol"
import { IcnClient, IcnInstances, IcnProcess } from "@magnitudedev/icn"
import type { ModelInstance } from "@magnitudedev/icn-protocol/schemas"
import { LocalModels } from "./local-models"
import { icnCommandFailure, type IcnCommandError } from "./icn-command-failure"
import { CustomModelCommands } from "./custom-model-commands"
import { isPortableRuntime } from "./portable"

/** ICN / residency reported a GPU VRAM shortage (not host RAM or disk). */
export const isGpuMemoryShortageFailure = (failure: LocalModelMutationFailed): boolean =>
  failure.code === "memory_shortage" && /GPU memory|VRAM/i.test(failure.message)

/** Load refused because standing hardware prices are missing or stale — Measure then retry. */
export const isPricesPendingFailure = (failure: LocalModelMutationFailed): boolean =>
  failure.code === "prices_pending"

/** Failed lifecycle fields sit next to a JsonValue index signature; require the mutation fields. */
const mutationFromFailedLifecycle = (lifecycle: ModelInstance["lifecycle"]): LocalModelMutationFailed => {
  if (lifecycle._tag !== "Failed") {
    return new LocalModelMutationFailed({
      code: "model_load_failed",
      message: "The model instance did not report a failure.",
      retryable: true,
    })
  }
  const failure = lifecycle.failure
  if (
    failure === null || typeof failure !== "object" || Array.isArray(failure)
    || !("code" in failure) || typeof failure.code !== "string"
    || !("message" in failure) || typeof failure.message !== "string"
    || !("retryable" in failure) || typeof failure.retryable !== "boolean"
  ) {
    return new LocalModelMutationFailed({
      code: "model_load_failed",
      message: "The model instance failed without a usable failure record.",
      retryable: true,
    })
  }
  return new LocalModelMutationFailed({
    code: failure.code,
    message: failure.message,
    retryable: failure.retryable,
  })
}

/** True when a load should try shedding Drafter once on GPU VRAM shortfall. */
export const shouldShedDrafterForVram = (
  portable: boolean,
  drafterChoice: { readonly _tag: string } | undefined,
): boolean => portable && drafterChoice !== undefined && drafterChoice._tag !== "None"

const writeLoadNote = (message: string) => {
  if (typeof process !== "undefined" && typeof process.stderr?.write === "function") {
    process.stderr.write(message)
  }
}

/** Unified model lifecycle commands across all local and Explore models. */
export interface ModelCommandsApi {
  readonly sync: (
    modelId: ModelId,
    context?: Option.Option<ContextChoice>,
  ) => Effect.Effect<{ readonly outcome: LocalModelSyncOutcome }, LocalInferenceError | ModelVersionNotRunnable>
  readonly downloadPart: (modelId: ModelId, part: LocalModelPart) =>
    Effect.Effect<{ readonly started: boolean }, LocalInferenceError>
  readonly cancelSync: (modelId: ModelId) => Effect.Effect<{}, LocalInferenceError>
  readonly acknowledgeSyncFailure: (modelId: ModelId) => Effect.Effect<{}, LocalInferenceError>
  readonly remove: (modelId: ModelId) => Effect.Effect<{}, LocalInferenceError>
  readonly loadModel: (
    modelId: ModelId,
  ) => Effect.Effect<{}, LocalInferenceError | ModelVersionNotRunnable, IcnProcess | HttpClient.HttpClient>
  readonly assessModel: (modelId: ModelId) => Effect.Effect<{}, LocalInferenceError, IcnProcess | HttpClient.HttpClient>
  readonly stopModel: (modelId: ModelId) => Effect.Effect<{ readonly stopped: boolean }, LocalInferenceError>
  readonly stopActiveModel: Effect.Effect<{}, LocalInferenceError>
}
export class ModelCommands extends Context.Tag("ModelCommands")<ModelCommands, ModelCommandsApi>() {}

export const modelCommandFailure = (operation: string, cause: IcnCommandError) =>
  icnCommandFailure(operation, cause)

export const ModelCommandsLive: Layer.Layer<
  ModelCommands,
  never,
  IcnClient | IcnInstances | CustomModelCommands | LocalModels
> = Layer.scoped(ModelCommands, Effect.gen(function* () {
  const custom = yield* CustomModelCommands
  const localModels = yield* LocalModels
  const scope = yield* Effect.scope
  const client = yield* IcnClient
  const instances = yield* IcnInstances

  const canonical = (modelId: ModelId) => localModels.state.pipe(
    Effect.map(({ models, hidden }) => canonicalLocalModelId([...models, ...hidden], modelId)),
  )

  const onThisComputer = (modelId: ModelId) => localModels.state.pipe(Effect.flatMap(({ models, hidden }) =>
    [...models, ...hidden].some((model) => model.modelId === modelId)
      ? Effect.succeed(modelId)
      : Effect.fail(new LocalModelMutationFailed({
          code: "model_not_found",
          message: `${modelId} is not a model on this computer.`,
          retryable: false,
        }))))

  const runnable = (modelId: ModelId) => localModels.state.pipe(Effect.flatMap(({ models, unsupported }) => {
    const served = models.find((model) => model.modelId === modelId)?.servingState
    const reasons = served?._tag === "Assessed" && served.assessment._tag === "Unsupported"
      ? served.assessment.reasons
      : unsupported.find((model) => Option.getOrUndefined(model.modelId) === modelId)?.reasons
    return reasons === undefined
      ? Effect.succeed(modelId)
      : Effect.fail(new ModelVersionNotRunnable({
          reference: modelId,
          version: modelId,
          verdict: { _tag: "Unsupported", reasons },
        }))
  }))

  interface ActiveWarmDemand {
    readonly id: number
    readonly modelId: ModelId
    readonly fiber: Fiber.RuntimeFiber<unknown, IcnCommandError>
    readonly superseded: Deferred.Deferred<void>
  }
  let nextWarmDemandId = 0
  const activeWarmDemand = yield* Ref.make<Option.Option<ActiveWarmDemand>>(Option.none())
  const warmDemandGate = yield* Effect.makeSemaphore(1)
  const clearWarmDemand = (id: number) => Ref.update(
    activeWarmDemand,
    Option.filter((current) => current.id !== id),
  )
  const cancelActiveWarmDemand = (matching?: (modelId: ModelId) => boolean) =>
    warmDemandGate.withPermits(1)(Effect.gen(function* () {
      const current = yield* Ref.get(activeWarmDemand)
      if (Option.isNone(current)) return false
      if (matching !== undefined && !matching(current.value.modelId)) return false
      yield* Ref.set(activeWarmDemand, Option.none())
      yield* Deferred.succeed(current.value.superseded, undefined)
      yield* Fiber.interrupt(current.value.fiber)
      return true
    }))
  const demandOutcome = (
    fiber: Fiber.RuntimeFiber<unknown, IcnCommandError>,
    superseded: Deferred.Deferred<void>,
  ) => Fiber.await(fiber).pipe(
    Effect.flatMap(Exit.match({
      onSuccess: () => Effect.void,
      onFailure: (cause) => Effect.if(Deferred.isDone(superseded), {
        onTrue: () => Effect.void,
        onFalse: () => Cause.isInterruptedOnly(cause)
          ? Deferred.await(superseded)
          : Effect.failCause(cause),
      }),
    })),
  )
  const admitted = (modelId: ModelId) => instances.changes.pipe(
    Stream.filter(({ instances: current }) => current.some((instance) => instance.modelId === modelId
      && (instance.lifecycle._tag === "Loading" || instance.lifecycle._tag === "Ready"))),
    Stream.runHead,
  )
  /**
   * After admission, wait until this model's newest instance is Ready or Failed. Used for the
   * portable Drafter/MTP shed path — non-portable Load still returns at Loading.
   */
  const readyOrFailed = (modelId: ModelId) => instances.changes.pipe(
    Stream.map(({ instances: current }) => current.findLast((instance) => instance.modelId === modelId)),
    Stream.filter((instance): instance is ModelInstance =>
      instance !== undefined
      && (instance.lifecycle._tag === "Ready" || instance.lifecycle._tag === "Failed")),
    Stream.runHead,
    Effect.flatMap((instance): Effect.Effect<
      { readonly _tag: "Ready" } | { readonly _tag: "Failed"; readonly failure: LocalModelMutationFailed },
      LocalModelMutationFailed
    > => {
      if (Option.isNone(instance)) {
        return Effect.fail(new LocalModelMutationFailed({
          code: "model_load_failed",
          message: "The model load ended before Magnitude could observe Ready or Failed.",
          retryable: true,
        }))
      }
      const lifecycle = instance.value.lifecycle
      if (lifecycle._tag === "Ready") return Effect.succeed({ _tag: "Ready" as const })
      return Effect.succeed({ _tag: "Failed" as const, failure: mutationFromFailedLifecycle(lifecycle) })
    }),
  )
  /**
   * Portable Load waits past Loading so a later `prices_pending` or other Failed is visible.
   * Stop, replacement, or a superseded switch can remove the instance; treat that as Ended
   * so the Load call does not hang.
   */
  const settledLoad = (modelId: ModelId) => instances.changes.pipe(
    Stream.map(({ instances: current }) => current.findLast((instance) => instance.modelId === modelId)),
    Stream.filter((instance) => {
      const tag = instance?.lifecycle._tag
      return instance === undefined || tag === "Ready" || tag === "Failed" || tag === "Stopping"
    }),
    Stream.runHead,
    Effect.flatMap((instance): Effect.Effect<
      { readonly _tag: "Ready" } | { readonly _tag: "Failed"; readonly failure: LocalModelMutationFailed } | { readonly _tag: "Ended" },
      LocalModelMutationFailed
    > => {
      if (Option.isNone(instance)) {
        return Effect.fail(new LocalModelMutationFailed({
          code: "model_load_failed",
          message: "The model load ended before Magnitude could observe Ready or Failed.",
          retryable: true,
        }))
      }
      if (instance.value === undefined || instance.value.lifecycle._tag === "Stopping") {
        return Effect.succeed({ _tag: "Ended" as const })
      }
      const lifecycle = instance.value.lifecycle
      if (lifecycle._tag === "Ready") return Effect.succeed({ _tag: "Ready" as const })
      if (lifecycle._tag === "Failed") {
        return Effect.succeed({ _tag: "Failed" as const, failure: mutationFromFailedLifecycle(lifecycle) })
      }
      return Effect.succeed({ _tag: "Ended" as const })
    }),
  )
  /**
   * ICN's warm demand answers only once the Instance is Ready, which can take many minutes. ACN
   * issues that demand in its own lifetime rather than the caller's and acknowledges the load once
   * ICN admits it, or with the demand's own earlier outcome, so no caller holds a request open for
   * the duration of a load. A newer warm load cancels any in-flight warm demand for another model
   * so rapid switching never queues obsolete loads behind each other.
   */
  const requestLoad = (modelId: ModelId) => Effect.gen(function* () {
    const demand = yield* warmDemandGate.withPermits(1)(Effect.gen(function* () {
      const current = yield* Ref.get(activeWarmDemand)
      if (Option.isSome(current)) {
        if (current.value.modelId === modelId) return current.value
        yield* Ref.set(activeWarmDemand, Option.none())
        yield* Deferred.succeed(current.value.superseded, undefined)
        yield* Fiber.interrupt(current.value.fiber)
      }
      const id = ++nextWarmDemandId
      const superseded = yield* Deferred.make<void>()
      const fiber = yield* client.models.ensureModelInstance({ payload: { modelId } }).pipe(
        Effect.ensuring(clearWarmDemand(id)),
        Effect.forkIn(scope),
      )
      const next: ActiveWarmDemand = { id, modelId, fiber, superseded }
      yield* Ref.set(activeWarmDemand, Option.some(next))
      return next
    }))
    yield* Effect.raceFirst(demandOutcome(demand.fiber, demand.superseded), admitted(modelId))
    return {}
  })

  const stopModel = (modelId: ModelId) => Effect.gen(function* () {
    const cancelledDemand = yield* cancelActiveWarmDemand((current) => current === modelId)
    if (cancelledDemand) yield* (instances.refresh ?? Effect.void).pipe(Effect.ignore)
    const instance = (yield* instances.get).instances.findLast((candidate) => candidate.modelId === modelId
      && (candidate.lifecycle._tag === "Loading" || candidate.lifecycle._tag === "Ready" || candidate.lifecycle._tag === "Stopping"))
    if (instance !== undefined) yield* client.models.stopModelInstance({ path: { instance_id: instance.id } })
    return { stopped: instance !== undefined || cancelledDemand }
  }).pipe(Effect.mapError((cause) => modelCommandFailure("stop", cause)))

  /** POST /model-assessments/assess and wait for Measure to finish (shared by Assess and Load retry). */
  const assessOnce = (id: ModelId) => Effect.gen(function* () {
    const icnProcess = yield* IcnProcess
    const http = yield* HttpClient.HttpClient
    const headers = icnProcess.clientOptions.headers ?? {}
    const url = `${icnProcess.clientOptions.baseUrl}/api/v1/model-assessments/assess`
    const prepared = yield* HttpClientRequest.post(url).pipe(
      HttpClientRequest.setHeaders(headers),
      HttpClientRequest.bodyJson({ modelId: id }),
      Effect.mapError((cause) => new LocalModelMutationFailed({
        code: "assessment_failed",
        message: cause instanceof Error ? cause.message : String(cause),
        retryable: false,
      })),
    )
    const response = yield* http.execute(prepared).pipe(
      Effect.mapError((cause) => new LocalModelMutationFailed({
        code: "assessment_failed",
        message: cause instanceof Error ? cause.message : String(cause),
        retryable: true,
      })),
    )
    if (response.status < 200 || response.status >= 300) {
      const body = yield* response.text.pipe(Effect.orElseSucceed(() => ""))
      return yield* Effect.fail(new LocalModelMutationFailed({
        code: "assessment_failed",
        message: body.length > 0
          ? `Measure failed for ${id} (HTTP ${response.status}): ${body}`
          : `Measure failed for ${id} (HTTP ${response.status}).`,
        retryable: response.status >= 500,
      }))
    }
    return {}
  })

  return ModelCommands.of({
    sync: (modelId, context) => canonical(modelId).pipe(Effect.flatMap((id) => custom.sync(id, context))),
    downloadPart: (modelId, part) => canonical(modelId).pipe(Effect.flatMap((id) => custom.downloadPart(id, part))),
    cancelSync: (modelId) => canonical(modelId).pipe(Effect.flatMap(custom.cancelSync)),
    acknowledgeSyncFailure: (modelId) => canonical(modelId).pipe(Effect.flatMap(custom.acknowledgeSyncFailure)),
    remove: (modelId) => canonical(modelId).pipe(
      Effect.flatMap((id) => stopModel(id).pipe(Effect.zipRight(custom.remove(id)))),
    ),
    assessModel: (modelId) => canonical(modelId).pipe(
      Effect.flatMap(onThisComputer),
      Effect.flatMap((id) => assessOnce(id)),
    ),
    loadModel: (modelId) => canonical(modelId).pipe(
      Effect.flatMap(runnable),
      Effect.flatMap((id) => Effect.gen(function* () {
        const portable = isPortableRuntime()
        const model = (yield* localModels.state).models.find((entry) => entry.modelId === id)
        const shedEligible = shouldShedDrafterForVram(portable, model?.drafterChoice)

        const retryAfterMeasure = Effect.gen(function* () {
          writeLoadNote(`${id}: hardware prices pending — measuring, then retrying Load\n`)
          yield* assessOnce(id)
          return yield* requestLoad(id).pipe(Effect.either)
        })

        let first = yield* requestLoad(id).pipe(Effect.either)
        // Standing prices missing/stale: Measure once, then retry Load so the user need not click Measure by hand.
        if (first._tag === "Left") {
          const refusal = modelCommandFailure("load", first.left)
          if (isPricesPendingFailure(refusal)) first = yield* retryAfterMeasure
        }
        // requestLoad acknowledges at Loading. A later prices_pending failure is only visible
        // on the instance lifecycle, so portable Load waits for Ready/Failed before deciding.
        let observed: { readonly _tag: "Ready" } | { readonly _tag: "Failed"; readonly failure: LocalModelMutationFailed } | { readonly _tag: "Ended" } | undefined
        if (portable && first._tag === "Right") {
          observed = yield* settledLoad(id)
          if (observed._tag === "Ended") return {}
          if (observed._tag === "Failed" && isPricesPendingFailure(observed.failure)) {
            yield* cancelActiveWarmDemand((current) => current === id)
            first = yield* retryAfterMeasure
            if (first._tag === "Right") {
              observed = yield* settledLoad(id)
              if (observed._tag === "Ended") return {}
              if (observed._tag === "Failed" && isPricesPendingFailure(observed.failure)) {
                return yield* Effect.fail(observed.failure)
              }
            } else {
              observed = undefined
            }
          }
        }
        // Warm Load normally returns at Loading. When portable + Drafter/MTP may need shedding,
        // wait for Ready/Failed so a later VRAM refusal is visible to this path.
        const shortage = first._tag === "Left"
          ? modelCommandFailure("load", first.left)
          : observed?._tag === "Failed"
            ? observed.failure
            : shedEligible && observed?._tag !== "Ready"
              ? yield* readyOrFailed(id).pipe(Effect.flatMap((terminal) =>
                terminal._tag === "Ready" ? Effect.succeed(null) : Effect.succeed(terminal.failure)))
              : null
        if (shortage === null) return {}
        if (!shedEligible || !isGpuMemoryShortageFailure(shortage)) {
          return yield* Effect.fail(shortage)
        }
        // Drop the failed MTP warm demand so the retry cannot reuse it after Drafter is cleared.
        yield* cancelActiveWarmDemand((current) => current === id)
        yield* custom.setModelDrafter(id, { _tag: "None" }).pipe(
          Effect.mapError((cause) => cause instanceof LocalModelMutationFailed ? cause : shortage),
        )
        writeLoadNote(`[portable] ${id}: not enough VRAM for Drafter/MTP — turned Drafter off and retrying Load\n`)
        yield* requestLoad(id).pipe(Effect.mapError((cause) => modelCommandFailure("load", cause)))
        const retry = yield* readyOrFailed(id)
        if (retry._tag === "Failed") return yield* Effect.fail(retry.failure)
        // Model is resident without speculative decoding; surface an info notice on the Load mutation.
        return yield* Effect.fail(new LocalModelMutationFailed({
          code: "drafter_shed_for_vram",
          message: "Loaded without speculative decoding — not enough GPU memory (VRAM) for the drafter. Drafter was turned off.",
          retryable: false,
        }))
      })),
    ),
    stopModel: (modelId) => canonical(modelId).pipe(Effect.flatMap(onThisComputer), Effect.flatMap(stopModel)),
    stopActiveModel: Effect.gen(function* () {
      const cancelledDemand = yield* cancelActiveWarmDemand()
      if (cancelledDemand) yield* (instances.refresh ?? Effect.void).pipe(Effect.ignore)
      const { instances: current } = yield* instances.get
      const active = current.findLast((instance) =>
        instance.lifecycle._tag === "Loading" || instance.lifecycle._tag === "Ready" || instance.lifecycle._tag === "Stopping")
      if (active !== undefined) yield* client.models.stopModelInstance({ path: { instance_id: active.id } })
      return {}
    }).pipe(Effect.mapError((cause) => modelCommandFailure("stop", cause))),
  })
}))
