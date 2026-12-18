import { describe, expect, it } from "vitest"
import {
  isCompleteConfigBackup,
  isPortablePackageUpgrade,
  isPortableSeedConfig,
  parseConfigJsonObject,
  portablePackageVersionOf,
} from "./config-backup"

describe("portable config seed / backup checks", () => {
  it("treats empty and portable zip seeds as blank", () => {
    expect(isPortableSeedConfig({})).toBe(true)
    expect(isPortableSeedConfig({ autoDownloadUpdates: false })).toBe(true)
    expect(isPortableSeedConfig({
      autoDownloadUpdates: false,
      modelsDirectory: "E:\\Models",
    })).toBe(true)
    expect(isPortableSeedConfig({
      autoDownloadUpdates: false,
      portablePackageVersion: "0.3.38",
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
    expect(isCompleteConfigBackup({
      appearance: "dark",
      portablePackageVersion: "0.3.37",
    })).toBe(true)
  })

  it("rejects non-objects", () => {
    expect(isPortableSeedConfig(null)).toBe(false)
    expect(isPortableSeedConfig([])).toBe(false)
    expect(isCompleteConfigBackup("x")).toBe(false)
    expect(parseConfigJsonObject("{")).toBeNull()
    expect(parseConfigJsonObject('{"appearance":"dark"}')).toEqual({ appearance: "dark" })
  })

  it("detects package upgrades from seed + backup versions", () => {
    const seed = { autoDownloadUpdates: false, portablePackageVersion: "0.3.38" }
    expect(isPortablePackageUpgrade(seed, {
      appearance: "dark",
      portablePackageVersion: "0.3.37",
    })).toBe(true)
    // Legacy backup with no version + seed overwrite → upgrade.
    expect(isPortablePackageUpgrade(seed, { appearance: "dark" })).toBe(true)
    // Same package re-extract → restore only, not an upgrade.
    expect(isPortablePackageUpgrade(seed, {
      appearance: "dark",
      portablePackageVersion: "0.3.38",
    })).toBe(false)
    expect(isPortablePackageUpgrade({ autoDownloadUpdates: false }, { appearance: "dark" })).toBe(true)
    expect(isPortablePackageUpgrade(seed, null)).toBe(false)
    expect(portablePackageVersionOf(seed)).toBe("0.3.38")
    expect(portablePackageVersionOf({ appearance: "dark" })).toBeUndefined()
  })
})
