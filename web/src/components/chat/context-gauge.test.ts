import { DateTime, Option } from "effect"
import { describe, expect, it } from "vitest"
import {
  MessageId,
  ServingModelId,
  type ChatAssistantMessage,
  type ChatMessage,
  type LiveResponse,
  type ResponseUsage,
} from "@magnitudedev/sdk"
import {
  compactTokens,
  contextGaugeStats,
  contextOccupied,
  conversationTotals,
} from "./context-usage"

const id = (value: string) => MessageId.make(value)
const modelId = ServingModelId.make("qwen")
const at = (ms: number) => DateTime.unsafeFromDate(new Date(ms))

const usage = (prompt: number, cached: number, completion: number): ResponseUsage => ({
  promptTokens: prompt,
  cachedTokens: cached,
  completionTokens: completion,
  draftTokens: Option.none(),
  draftAcceptedTokens: Option.none(),
})

const assistant = (
  overrides: Partial<ChatAssistantMessage> & { usage?: ResponseUsage; timings?: boolean } = {},
): ChatAssistantMessage => {
  const { usage: report, timings, ...rest } = overrides
  return {
    _tag: "assistant",
    id: id("a1"),
    model: modelId,
    reasoningEffort: Option.none(),
    settings: {
      systemPrompt: "",
      temperature: Option.none(),
      topP: Option.none(),
      topK: Option.none(),
      minP: Option.none(),
      repetitionPenalty: Option.none(),
      presencePenalty: Option.none(),
      frequencyPenalty: Option.none(),
      maxOutputTokens: Option.none(),
      seed: Option.none(),
      stop: [],
    },
    started: at(0),
    content: [],
    end: report
      ? Option.some({
          time: at(1000),
          outcome: { _tag: "finished" as const, finishReason: "stop" as const },
          usage: Option.some(report),
          timings: timings === false
            ? Option.none()
            : Option.some({
                promptMs: 100,
                predictedMs: 400,
                samplerMs: 1,
                parserMs: 1,
                timeToFirstTokenMs: 120,
              }),
        })
      : Option.none(),
    branch: Option.none(),
    ...rest,
  }
}

describe("context gauge stats", () => {
  it("compactTokens shortens thousands", () => {
    expect(compactTokens(42)).toBe("42")
    expect(compactTokens(1200)).toBe("1.2k")
    expect(compactTokens(32_768)).toBe("33k")
  })

  it("reads occupied context from the latest finished response", () => {
    const messages: ChatMessage[] = [assistant({ usage: usage(1000, 200, 50) })]
    expect(contextOccupied(messages, Option.none())).toEqual({
      prompt: 1000,
      cached: 200,
      output: 50,
      used: 1050,
      live: false,
    })
    const stats = contextGaugeStats(messages, Option.none(), 4096)
    expect(stats.used).toBe(1050)
    expect(stats.remaining).toBe(3046)
    expect(stats.percent).toBeCloseTo((1050 / 4096) * 100)
    expect(stats.level).toBe("ok")
  })

  it("prefers live usage and marks warn/danger by fill", () => {
    const live: LiveResponse = {
      id: id("a1"),
      phase: Option.none(),
      usage: Option.some(usage(3500, 100, 200)),
      timings: Option.some({
        promptMs: 80,
        predictedMs: 200,
        samplerMs: 1,
        parserMs: 1,
        timeToFirstTokenMs: 90,
      }),
      pending: Option.none(),
    }
    const stats = contextGaugeStats([assistant()], Option.some(live), 4096)
    expect(stats.used).toBe(3700)
    expect(stats.live).toBe(true)
    expect(stats.level).toBe("danger")
    expect(stats.decodeTokPerSec).not.toBeNull()
  })

  it("uses prefill progress when live usage has not arrived", () => {
    const live: LiveResponse = {
      id: id("a1"),
      phase: Option.some({
        phase: { _tag: "prefill" },
        progress: Option.some({
          _tag: "prefill",
          completedTokens: 400,
          totalTokens: 800,
          cachedTokens: 100,
        }),
      }),
      usage: Option.none(),
      timings: Option.none(),
      pending: Option.none(),
    }
    expect(contextOccupied([], Option.some(live))).toEqual({
      prompt: 800,
      cached: 100,
      output: 0,
      used: 800,
      live: true,
    })
  })

  it("aggregates conversation totals across finished responses", () => {
    const messages: ChatMessage[] = [
      assistant({ id: id("a1"), usage: usage(100, 10, 20) }),
      assistant({ id: id("a2"), usage: usage(200, 50, 40) }),
    ]
    expect(conversationTotals(messages)).toMatchObject({
      responses: 2,
      totalPrompt: 300,
      totalCached: 60,
      totalOutput: 60,
    })
    expect(conversationTotals(messages).avgDecodeTokPerSec).not.toBeNull()
  })

  it("stays empty when nothing has reported usage", () => {
    expect(contextGaugeStats([], Option.none(), 8192)).toMatchObject({
      used: 0,
      remaining: 8192,
      percent: 0,
      responses: 0,
    })
  })
})
