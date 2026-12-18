import { renderToStaticMarkup } from "react-dom/server"
import { DateTime, Option } from "effect"
import { describe, expect, it } from "vitest"
import { MessageId, ServingModelId, type ChatAssistantMessage, type ResponseUsage } from "@magnitudedev/sdk"
import { ContextGauge } from "./context-gauge"

const usage = (prompt: number, cached: number, completion: number): ResponseUsage => ({
  promptTokens: prompt,
  cachedTokens: cached,
  completionTokens: completion,
  draftTokens: Option.none(),
  draftAcceptedTokens: Option.none(),
})

const finished: ChatAssistantMessage = {
  _tag: "assistant",
  id: MessageId.make("a1"),
  model: ServingModelId.make("qwen"),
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
  started: DateTime.unsafeFromDate(new Date(0)),
  content: [],
  end: Option.some({
    time: DateTime.unsafeFromDate(new Date(1000)),
    outcome: { _tag: "finished", finishReason: "stop" },
    usage: Option.some(usage(1200, 100, 80)),
    timings: Option.none(),
  }),
  branch: Option.none(),
}

describe("ContextGauge", () => {
  it("renders a context usage trigger with the dial", () => {
    const html = renderToStaticMarkup(
      <ContextGauge messages={[finished]} live={Option.none()} context={8192} />,
    )
    expect(html).toContain('aria-label="Context usage: 1.3k of 8.2k"')
    expect(html).toContain("context-gauge-dial")
    expect(html).toContain("context-gauge-ok")
  })
})
