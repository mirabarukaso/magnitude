import { renderToStaticMarkup } from "react-dom/server"
import { Option, Schema } from "effect"
import { InferenceModelsResponseSchema, ReasoningEffortSchema } from "@magnitudedev/sdk"
import { describe, expect, it } from "vitest"
import { ModelPicker, ModelPickerOption, matchesModelSearch, sortPickerModels, thinkingSuffix, type PickerModel } from "./model-picker"

const model = (reasoning: unknown, id = "test", name = "Test") =>
  Schema.decodeUnknownSync(InferenceModelsResponseSchema)({
    object: "list",
    data: [{
      id, name, description: "", created: 0, object: "model", owned_by: "local", context_length: 32768,
      architecture: { input_modalities: ["text"], output_modalities: ["text"] },
      top_provider: { context_length: 32768, max_completion_tokens: 32768 },
      supported_parameters: ["tools"],
      reasoning,
    }],
  }).data[0]!
const entry = (id: string, name: string, loaded: boolean, fileName: string | null = null): PickerModel => ({
  model: model(null, id, name),
  name,
  context: 32768,
  loaded,
  note: null,
  fileName,
})
const profile = { mandatory: false, default_enabled: true, default_effort: "medium", supported_efforts: ["none", "low", "medium", "high"] }
const effort = (value?: string) => Option.map(Option.fromNullable(value), ReasoningEffortSchema.make)

describe("model and thinking picker", () => {
  it("names the thinking level after the model, says when thinking is off, and says nothing without thinking", () => {
    expect(thinkingSuffix(model(profile), effort("high"))).toBe("High")
    expect(thinkingSuffix(model(profile), effort())).toBe("Medium")
    expect(thinkingSuffix(model(profile), effort("none"))).toBe("Thinking off")
    expect(thinkingSuffix(model(null), effort("high"))).toBeNull()
    expect(thinkingSuffix(undefined, effort("high"))).toBeNull()
  })

  it("names the model and thinking level on the trigger without a separate thinking control", () => {
    const m = model(profile)
    const html = renderToStaticMarkup(<ModelPicker models={[{ model: m, name: "Test (Q4)", context: 32768, loaded: true, note: null, fileName: null }]} model={m} name="Test (Q4)"
      selected={effort("high")} onModel={() => {}} onManage={() => {}} />)
    expect(html).toContain('aria-label="Model: Test (Q4), High"')
    expect(html).toContain(">High</span>")
    expect(html).not.toContain('aria-label="Thinking level"')
    expect(html).not.toContain("·")
  })

  it("sorts loaded models first and orders each group numerically and case-insensitively", () => {
    const ordered = sortPickerModels([
      entry("qwen-32b", "Qwen 3 32B", false),
      entry("qwen-8b", "qwen 3 8B", true),
      entry("qwen-4b", "Qwen 3 4B", false),
      entry("llama-70b", "Llama 3.3 70B", true),
      entry("qwen-14b", "Qwen 3 14B", false),
    ])
    expect(ordered.map(m => m.name)).toEqual([
      "Llama 3.3 70B",
      "qwen 3 8B",
      "Qwen 3 4B",
      "Qwen 3 14B",
      "Qwen 3 32B",
    ])
  })

  it("sorts alphabetically when nothing is loaded and handles an empty list", () => {
    const ordered = sortPickerModels([
      entry("b", "Qwen 3 32B", false),
      entry("a", "Qwen 3 4B", false),
      entry("c", "Gemma 3 12B", false),
    ])
    expect(ordered.map(m => m.name)).toEqual(["Gemma 3 12B", "Qwen 3 4B", "Qwen 3 32B"])
    expect(sortPickerModels([])).toEqual([])
  })

  it("renders a Loaded badge on loaded rows and omits it on unloaded rows", () => {
    const loadedHtml = renderToStaticMarkup(
      <ModelPickerOption entry={entry("llama", "Llama 3.3 70B (Q4_K_M)", true)} current={true} onSelect={() => {}} />
    )
    expect(loadedHtml).toContain("model-picker-loaded")
    expect(loadedHtml).toContain("Loaded")
    expect(loadedHtml).toContain("32K")

    const unloadedHtml = renderToStaticMarkup(
      <ModelPickerOption entry={entry("qwen", "Qwen 3 32B (Q4_K_M)", false)} current={false} onSelect={() => {}} />
    )
    expect(unloadedHtml).not.toContain("model-picker-loaded")
    expect(unloadedHtml).not.toContain("Loaded")
  })

  it("finds a model by every word of the search, in any order and case, quant included", () => {
    const name = "Magistral Small 2509 (Q4_K_M)"
    expect(matchesModelSearch(name, "")).toBe(true)
    expect(matchesModelSearch(name, " small  magistral ")).toBe(true)
    expect(matchesModelSearch(name, "q4_k")).toBe(true)
    expect(matchesModelSearch(name, "magistral q5_k")).toBe(false)
  })

  it("shows the file name under the model, truncated with the full name on hover", () => {
    const long = "very-long-quantized-model-weights-Q4_K_M.gguf"
    const html = renderToStaticMarkup(
      <ModelPickerOption entry={entry("qwen", "Qwen 3 8B", false, long)} current={false} onSelect={() => {}} />,
    )
    expect(html).toContain('class="model-picker-row-file"')
    expect(html).toContain(`title="${long}"`)
    expect(html).toContain(`>${long}</span>`)
    expect(renderToStaticMarkup(
      <ModelPickerOption entry={entry("remote", "Remote", false)} current={false} onSelect={() => {}} />,
    )).not.toContain("model-picker-row-file")
  })
})
