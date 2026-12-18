import { Option } from "effect"
import {
  engineMetrics,
  latestResponse,
  type ChatMessage,
  type LiveResponse,
  type ResponseUsage,
} from "@magnitudedev/sdk"

/** How full the context window is for colouring the dial. */
export type ContextGaugeLevel = "ok" | "warn" | "danger"

export interface ContextGaugeStats {
  readonly used: number
  readonly total: number
  readonly remaining: number
  /** 0–100, capped. */
  readonly percent: number
  readonly level: ContextGaugeLevel
  readonly live: boolean
  readonly promptTokens: number | null
  readonly cachedTokens: number | null
  readonly outputTokens: number | null
  readonly prefillTokPerSec: number | null
  readonly decodeTokPerSec: number | null
  readonly responses: number
  readonly totalPrompt: number
  readonly totalCached: number
  readonly totalOutput: number
  readonly avgPrefillTokPerSec: number | null
  readonly avgDecodeTokPerSec: number | null
}

const empty = (total: number): ContextGaugeStats => ({
  used: 0,
  total,
  remaining: total,
  percent: 0,
  level: "ok",
  live: false,
  promptTokens: null,
  cachedTokens: null,
  outputTokens: null,
  prefillTokPerSec: null,
  decodeTokPerSec: null,
  responses: 0,
  totalPrompt: 0,
  totalCached: 0,
  totalOutput: 0,
  avgPrefillTokPerSec: null,
  avgDecodeTokPerSec: null,
})

const levelFor = (percent: number): ContextGaugeLevel =>
  percent >= 90 ? "danger" : percent >= 75 ? "warn" : "ok"

const mean = (values: readonly number[]): number | null =>
  values.length === 0 ? null : values.reduce((sum, n) => sum + n, 0) / values.length

const fromUsage = (usage: ResponseUsage) => ({
  prompt: usage.promptTokens,
  cached: usage.cachedTokens,
  output: usage.completionTokens,
  used: usage.promptTokens + usage.completionTokens,
})

/**
 * Tokens currently occupying the context window: the latest engine report's prompt + completion,
 * or the running prefill's total while that is all we know.
 */
export const contextOccupied = (
  messages: readonly ChatMessage[],
  live: Option.Option<LiveResponse>,
): { prompt: number; cached: number; output: number; used: number; live: boolean } | null => {
  if (Option.isSome(live)) {
    const report = live.value
    if (Option.isSome(report.usage)) {
      return { ...fromUsage(report.usage.value), live: true }
    }
    const progress = Option.flatMap(report.phase, (phase) => phase.progress)
    if (Option.isSome(progress) && progress.value._tag === "prefill") {
      const { totalTokens, cachedTokens } = progress.value
      return { prompt: totalTokens, cached: cachedTokens, output: 0, used: totalTokens, live: true }
    }
  }
  const latest = Option.getOrUndefined(latestResponse(messages))
  const usage = latest ? Option.getOrUndefined(Option.flatMap(latest.end, (end) => end.usage)) : undefined
  if (usage) return { ...fromUsage(usage), live: false }
  return null
}

/** Conversation-wide token and speed averages from finished responses that reported usage. */
export const conversationTotals = (messages: readonly ChatMessage[]) => {
  let totalPrompt = 0
  let totalCached = 0
  let totalOutput = 0
  let responses = 0
  const prefills: number[] = []
  const decodes: number[] = []
  for (const message of messages) {
    if (message._tag !== "assistant" || Option.isNone(message.end)) continue
    const { usage, timings } = message.end.value
    if (Option.isNone(usage)) continue
    responses += 1
    totalPrompt += usage.value.promptTokens
    totalCached += usage.value.cachedTokens
    totalOutput += usage.value.completionTokens
    if (Option.isSome(timings)) {
      const m = engineMetrics({ usage, timings })
      if (Option.isSome(m.prefillTokensPerSecond)) prefills.push(m.prefillTokensPerSecond.value)
      if (Option.isSome(m.tokensPerSecond)) decodes.push(m.tokensPerSecond.value)
    }
  }
  return {
    responses,
    totalPrompt,
    totalCached,
    totalOutput,
    avgPrefillTokPerSec: mean(prefills),
    avgDecodeTokPerSec: mean(decodes),
  }
}

/** Live speeds from the running response's latest report, when present. */
export const liveSpeeds = (live: Option.Option<LiveResponse>) => {
  if (Option.isNone(live)) return { prefillTokPerSec: null as number | null, decodeTokPerSec: null as number | null }
  const { usage, timings } = live.value
  if (Option.isNone(usage) || Option.isNone(timings)) {
    return { prefillTokPerSec: null, decodeTokPerSec: null }
  }
  const m = engineMetrics({ usage, timings })
  return {
    prefillTokPerSec: Option.getOrNull(m.prefillTokensPerSecond),
    decodeTokPerSec: Option.getOrNull(m.tokensPerSecond),
  }
}

/** Stats the composer gauge and its panel show for this chat and its context window. */
export const contextGaugeStats = (
  messages: readonly ChatMessage[],
  live: Option.Option<LiveResponse>,
  total: number,
): ContextGaugeStats => {
  if (total <= 0) return empty(0)
  const occupied = contextOccupied(messages, live)
  const totals = conversationTotals(messages)
  const speeds = liveSpeeds(live)
  const used = occupied?.used ?? 0
  const percent = Math.min(100, Math.max(0, (used / total) * 100))
  return {
    used,
    total,
    remaining: Math.max(0, total - used),
    percent,
    level: levelFor(percent),
    live: occupied?.live ?? false,
    promptTokens: occupied?.prompt ?? null,
    cachedTokens: occupied?.cached ?? null,
    outputTokens: occupied?.output ?? null,
    prefillTokPerSec: speeds.prefillTokPerSec,
    decodeTokPerSec: speeds.decodeTokPerSec,
    ...totals,
  }
}

/** Compact token count for the dial label: 1.2k, 32k, … */
export const compactTokens = (n: number): string => {
  if (n < 1000) return String(Math.round(n))
  if (n < 10_000) return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k`
  if (n < 1_000_000) return `${Math.round(n / 1000)}k`
  return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`
}
