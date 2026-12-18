import { describe, expect, it } from "vitest"
import {
  isCompleteConfigBackup,
  isPortableSeedConfig,
  parseConfigJsonObject,
} from "./config-backup"

describe("portable config seed / backup checks", () => {
  it("treats empty and portable zip seeds as blank", () => {
    expect(isPortableSeedConfig({})).toBe(true)
    expect(isPortableSeedConfig({ autoDownloadUpdates: false })).toBe(true)
    expect(isPortableSeedConfig({
      autoDownloadUpdates: false,
      modelsDirectory: "E:\\Models",
    })).toBe(true)
    expect(isCompleteConfigBackup({ autoDownloadUpdates: false })).toBe(false)
  })

  it("treats any user-authored key as a complete backup", () => {
    expect(isPortableSeedConfig({ network: { enabled: true } })).toBe(false)
    expect(isCompleteConfigBackup({
      autoDownloadUpdates: false,
      appearance: "dark",
    })).toBe(true)
    expect(isCompleteConfigBackup({ models: { choices: {} } })).toBe(true)
  })

  it("rejects non-objects", () => {
    expect(isPortableSeedConfig(null)).toBe(false)
    expect(isPortableSeedConfig([])).toBe(false)
    expect(isCompleteConfigBackup("x")).toBe(false)
    expect(parseConfigJsonObject("{")).toBeNull()
    expect(parseConfigJsonObject('{"appearance":"dark"}')).toEqual({ appearance: "dark" })
  })
})
