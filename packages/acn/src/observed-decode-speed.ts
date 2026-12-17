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

/**
 * Fill Pending decode performance from a finished generation. Cost-model Estimated
 * samples stay authoritative when the assessment pool has already published them.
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
  if (residency.performance._tag !== "Pending") return assessment
  const estimated = {
    _tag: "Estimated" as const,
    samples: [{
      contextTokens: Math.min(50_000, served.contextLength),
      estimatedTokensPerSecond: tokensPerSecond,
    }],
  }
  if (residency._tag === "Resident") {
    return { ...assessment, residency: { ...residency, performance: estimated } }
  }
  return {
    ...assessment,
    residency: {
      ...residency,
      performance: estimated,
      floorPerformance: residency.floorPerformance._tag === "Pending"
        ? estimated
        : residency.floorPerformance,
    },
  }
}
