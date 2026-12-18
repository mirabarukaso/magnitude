import { Context, Effect, Layer, Option, PubSub, Stream, SubscriptionRef } from "effect"
import { decodeRate, type LocalModelAssessment } from "@magnitudedev/acn-protocol"

/** Latest observed decode speed for one local model, from a finished generation. */
export interface ObservedDecodeSpeed {
  readonly tokensPerSecond: number
  readonly updatedAt: number
}

export interface ObservedDecodeSpeeds {
  readonly get: Effect.Effect<ReadonlyMap<string, ObservedDecodeSpeed>>
  readonly changes: Stream.Stream<void>
  /**
   * Record one completed generation's decode rate. No-ops when the engine did not measure
   * decode (one-token replies, missing timings). Replaces any prior sample for that model.
   */
  readonly note: (
    modelId: string,
    outputTokens: number | null,
    generationMs: number | null,
  ) => Effect.Effect<void>
  /** Seed or replace rates already known (for example from durable usage history). */
  readonly hydrate: (samples: ReadonlyMap<string, ObservedDecodeSpeed>) => Effect.Effect<void>
}

export const ObservedDecodeSpeeds = Context.GenericTag<ObservedDecodeSpeeds>(
  "@magnitudedev/acn/ObservedDecodeSpeeds",
)

export const ObservedDecodeSpeedsLive = Layer.scoped(
  ObservedDecodeSpeeds,
  Effect.gen(function* () {
    const state = yield* SubscriptionRef.make(new Map<string, ObservedDecodeSpeed>())
    const pubsub = yield* Effect.acquireRelease(
      PubSub.unbounded<void>(),
      (hub) => PubSub.shutdown(hub),
    )
    const publish = Effect.asVoid(PubSub.publish(pubsub, undefined))
    const note = (
      modelId: string,
      outputTokens: number | null,
      generationMs: number | null,
    ) => Effect.gen(function* () {
      if (outputTokens === null || generationMs === null) return
      const rate = decodeRate(outputTokens, generationMs)
      if (Option.isNone(rate) || !Number.isFinite(rate.value) || rate.value <= 0) return
      const next: ObservedDecodeSpeed = {
        tokensPerSecond: rate.value,
        updatedAt: Date.now(),
      }
      const changed = yield* SubscriptionRef.modify(state, (current) => {
        const previous = current.get(modelId)
        // Ignore tiny jitter so the models list does not thrash on every short reply.
        if (
          previous !== undefined
          && Math.abs(previous.tokensPerSecond - next.tokensPerSecond) < 0.5
        ) {
          return [false, current] as const
        }
        const copy = new Map(current)
        copy.set(modelId, next)
        return [true, copy] as const
      })
      if (changed) yield* publish
    })
    const hydrate = (samples: ReadonlyMap<string, ObservedDecodeSpeed>) => Effect.gen(function* () {
      if (samples.size === 0) return
      const changed = yield* SubscriptionRef.modify(state, (current) => {
        let dirty = false
        const copy = new Map(current)
        for (const [modelId, sample] of samples) {
          if (!Number.isFinite(sample.tokensPerSecond) || sample.tokensPerSecond <= 0) continue
          const previous = copy.get(modelId)
          if (previous === undefined || previous.updatedAt < sample.updatedAt) {
            copy.set(modelId, sample)
            dirty = true
          }
        }
        return [dirty, dirty ? copy : current] as const
      })
      if (changed) yield* publish
    })
    return ObservedDecodeSpeeds.of({
      get: SubscriptionRef.get(state),
      changes: Stream.fromPubSub(pubsub),
      note,
      hydrate,
    })
  }),
)

type FitsPerformance = Extract<LocalModelAssessment, { readonly _tag: "Fits" }>["residency"]["performance"]

const observedEstimate = (contextLength: number, tokensPerSecond: number) => ({
  _tag: "Estimated" as const,
  samples: [{
    contextTokens: Math.min(50_000, contextLength),
    estimatedTokensPerSecond: tokensPerSecond,
  }],
})

const sameObservedEstimate = (performance: FitsPerformance, tokensPerSecond: number, contextLength: number): boolean => {
  if (performance._tag !== "Estimated" || performance.samples.length !== 1) return false
  const sample = performance.samples[0]!
  return sample.contextTokens === Math.min(50_000, contextLength)
    && Math.abs(sample.estimatedTokensPerSecond - tokensPerSecond) < 0.5
}

/**
 * Overlay a finished generation's decode rate onto Fits performance.
 *
 * - Pending: fill so the models card shows Est. tok/s after the first reply (portable first Load).
 * - Estimated: refresh with the latest observed rate so Measure / cost-model priors do not freeze
 *   the card (auto-Measure on Load previously left Estimated and blocked updates).
 * - Unavailable: leave alone.
 */
export const withObservedPerformance = (
  assessment: LocalModelAssessment,
  tokensPerSecond: number | undefined,
): LocalModelAssessment => {
  if (
    tokensPerSecond === undefined
    || !Number.isFinite(tokensPerSecond)
    || tokensPerSecond <= 0
    || assessment._tag !== "Fits"
  ) {
    return assessment
  }
  const { residency, served } = assessment
  if (residency.performance._tag === "Unavailable") return assessment
  const estimated = observedEstimate(served.contextLength, tokensPerSecond)
  if (residency._tag === "Resident") {
    if (sameObservedEstimate(residency.performance, tokensPerSecond, served.contextLength)) return assessment
    return { ...assessment, residency: { ...residency, performance: estimated } }
  }
  const floor = residency.floorPerformance._tag === "Unavailable"
    ? residency.floorPerformance
    : estimated
  if (
    sameObservedEstimate(residency.performance, tokensPerSecond, served.contextLength)
    && (floor === residency.floorPerformance
      || sameObservedEstimate(residency.floorPerformance, tokensPerSecond, served.contextLength))
  ) {
    return assessment
  }
  return {
    ...assessment,
    residency: {
      ...residency,
      performance: estimated,
      floorPerformance: floor,
    },
  }
}
