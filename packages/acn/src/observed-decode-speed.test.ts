import { expect, it } from "vitest"
import { Effect } from "effect"
import {
  ObservedDecodeSpeeds,
  ObservedDecodeSpeedsLive,
  withObservedPerformance,
} from "./observed-decode-speed"
import type { LocalModelAssessment } from "@magnitudedev/acn-protocol"

const pendingResident = {
  _tag: "Fits" as const,
  assessmentId: "a",
  environmentId: "e",
  profile: { contextLength: 32_768 },
  served: { contextLength: 32_768 },
  memory: {
    domains: [],
    totalRequiredBytes: 0,
    requiredSystemMemoryBytes: 0,
    breakdown: { weightsBytes: 0, contextBytes: 0, overheadBytes: 0 },
  },
  placement: { deviceBytes: 0, hostBytes: 0, diskBytes: 0, lookupDiskBytes: 0 },
  residency: {
    _tag: "Resident" as const,
    performance: { _tag: "Pending" as const, measurement: { _tag: "Measured" as const } },
  },
} as unknown as LocalModelAssessment

it("notes finished generations and ignores one-token replies", async () => {
  const rates = await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const observed = yield* ObservedDecodeSpeeds
    yield* observed.note("model-a", 21, 1000)
    const afterFirst = (yield* observed.get).get("model-a")?.tokensPerSecond
    yield* observed.note("model-a", 1, 1000)
    const afterIgnored = (yield* observed.get).get("model-a")?.tokensPerSecond
    yield* observed.note("model-a", 41, 1000)
    const afterSecond = (yield* observed.get).get("model-a")?.tokensPerSecond
    return [afterFirst, afterIgnored, afterSecond]
  }).pipe(Effect.provide(ObservedDecodeSpeedsLive))))
  expect(rates).toEqual([20, 20, 40])
})

it("fills Pending Fits performance from an observed rate", () => {
  const filled = withObservedPerformance(pendingResident, 37.5)
  expect(filled).toMatchObject({
    _tag: "Fits",
    residency: {
      _tag: "Resident",
      performance: {
        _tag: "Estimated",
        samples: [{ contextTokens: 32_768, estimatedTokensPerSecond: 37.5 }],
      },
    },
  })
})

it("refreshes cost-model Estimated performance with the observed rate", () => {
  const estimated = {
    ...pendingResident,
    residency: {
      _tag: "Resident" as const,
      performance: {
        _tag: "Estimated" as const,
        samples: [{ contextTokens: 32_768, estimatedTokensPerSecond: 50 }],
      },
    },
  } as unknown as LocalModelAssessment
  expect(withObservedPerformance(estimated, 12)).toMatchObject({
    residency: {
      performance: {
        _tag: "Estimated",
        samples: [{ contextTokens: 32_768, estimatedTokensPerSecond: 12 }],
      },
    },
  })
})

it("leaves Unavailable performance alone", () => {
  const unavailable = {
    ...pendingResident,
    residency: {
      _tag: "Resident" as const,
      performance: {
        _tag: "Unavailable" as const,
        failure: { code: "performance_unavailable", message: "no rates", retryable: false },
      },
    },
  } as unknown as LocalModelAssessment
  expect(withObservedPerformance(unavailable, 12)).toBe(unavailable)
})
