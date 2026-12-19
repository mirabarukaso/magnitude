import { describe, expect, it } from "vitest"
import { preferredChatModelId } from "./served-models"

describe("preferredChatModelId", () => {
  const models = [{ id: "alpha" }, { id: "beta" }, { id: "gamma" }]

  it("prefers the loaded model when it is servable", () => {
    expect(preferredChatModelId(models, "beta")).toBe("beta")
  })

  it("resolves a loaded alias to the servable id", () => {
    expect(preferredChatModelId(models, "legacy-beta", (id) => id === "legacy-beta" ? "beta" : id)).toBe("beta")
  })

  it("falls back to the first servable model when nothing is loaded", () => {
    expect(preferredChatModelId(models, undefined)).toBe("alpha")
  })

  it("falls back to the first servable model when the loaded model is not in the list", () => {
    expect(preferredChatModelId(models, "missing")).toBe("alpha")
  })
})
