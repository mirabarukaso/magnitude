import { describe, expect, it } from "vitest"
import { Option } from "effect"
import {
  isMagnitudePortable,
  magnitudeHarnessIsolated,
  magnitudeProfileIsolated,
  magnitudeRunModelWorkFlag,
  portableServiceEnvironment,
  resolveMagnitudeCacheDirectory,
  resolveMagnitudeCliRoot,
  resolveMagnitudeDataDirectory,
  resolveMagnitudeHome,
  resolveMagnitudeModelsDirectory,
  resolveMagnitudeStateOverride,
} from "./magnitude-paths"

describe("resolveMagnitudeHome", () => {
  it("uses MAGNITUDE_HOME when set", () => {
    expect(resolveMagnitudeHome({ MAGNITUDE_HOME: "F:\\portable" }, "C:\\Users\\ada")).toBe("F:\\portable")
    expect(resolveMagnitudeHome({ MAGNITUDE_HOME: "  /data/mag  " }, "/home/ada")).toBe("/data/mag")
  })

  it("falls back when unset or blank", () => {
    expect(resolveMagnitudeHome({}, "/home/ada")).toBe("/home/ada")
    expect(resolveMagnitudeHome({ MAGNITUDE_HOME: "   " }, "/home/ada")).toBe("/home/ada")
  })
})

describe("resolveMagnitudeDataDirectory", () => {
  it("prefers MAGNITUDE_DATA_DIR over home defaults", () => {
    expect(resolveMagnitudeDataDirectory({
      environment: { MAGNITUDE_DATA_DIR: "/portable/data" },
      home: "/home/ada", platform: "linux", acceptance: false, development: false,
    })).toBe("/portable/data")
  })

  it("keeps MAGNITUDE_DEV_DATA_DIR as the acceptance alias when DATA_DIR is unset", () => {
    expect(resolveMagnitudeDataDirectory({
      environment: { MAGNITUDE_DEV_DATA_DIR: "/isolated" },
      home: "/home/ada", platform: "linux", acceptance: false, development: false,
    })).toBe("/isolated")
  })

  it("lets MAGNITUDE_DATA_DIR win over MAGNITUDE_DEV_DATA_DIR", () => {
    expect(resolveMagnitudeDataDirectory({
      environment: { MAGNITUDE_DATA_DIR: "/prod", MAGNITUDE_DEV_DATA_DIR: "/dev" },
      home: "/home/ada", platform: "linux", acceptance: false, development: false,
    })).toBe("/prod")
  })

  it("places data under MAGNITUDE_HOME when no override is set", () => {
    expect(resolveMagnitudeDataDirectory({
      environment: {},
      home: "F:\\portable", platform: "win32", acceptance: false, development: false,
    })).toBe("F:\\portable\\.magnitude")
    expect(resolveMagnitudeDataDirectory({
      environment: {},
      home: "/portable", platform: "linux", acceptance: false, development: true,
    })).toBe("/portable/.magnitude-desktop-dev")
    expect(resolveMagnitudeDataDirectory({
      environment: {},
      home: "/portable", platform: "linux", acceptance: true, development: false,
    })).toBe("/portable/.magnitude-update-acceptance")
  })
})

describe("resolveMagnitudeCliRoot", () => {
  it("uses <HOME>/cli when MAGNITUDE_HOME is set", () => {
    expect(resolveMagnitudeCliRoot({ MAGNITUDE_HOME: "F:\\portable" }, "F:\\portable", "win32"))
      .toBe("F:\\portable\\cli")
  })

  it("uses <home>/.magnitude/cli by default", () => {
    expect(resolveMagnitudeCliRoot({}, "/home/ada", "linux")).toBe("/home/ada/.magnitude/cli")
  })
})

describe("resolveMagnitudeStateOverride", () => {
  it("prefers MAGNITUDE_STATE_DIR", () => {
    expect(resolveMagnitudeStateOverride({
      MAGNITUDE_STATE_DIR: "/state",
      MAGNITUDE_DESKTOP_STATE_DIR: "/legacy",
    })).toEqual(Option.some("/state"))
  })

  it("falls back to MAGNITUDE_DESKTOP_STATE_DIR", () => {
    expect(resolveMagnitudeStateOverride({ MAGNITUDE_DESKTOP_STATE_DIR: "/legacy" }))
      .toEqual(Option.some("/legacy"))
    expect(resolveMagnitudeStateOverride({})).toEqual(Option.none())
  })
})

describe("magnitudeProfileIsolated", () => {
  it("isolates only acceptance, development, or MAGNITUDE_DEV_DATA_DIR", () => {
    expect(magnitudeProfileIsolated({ acceptance: false, development: false, environment: {} })).toBe(false)
    expect(magnitudeProfileIsolated({
      acceptance: false, development: false, environment: { MAGNITUDE_HOME: "/portable" },
    })).toBe(false)
    expect(magnitudeProfileIsolated({
      acceptance: false, development: false, environment: { MAGNITUDE_DATA_DIR: "/data" },
    })).toBe(false)
    expect(magnitudeProfileIsolated({
      acceptance: false, development: false, environment: { MAGNITUDE_DEV_DATA_DIR: "/dev" },
    })).toBe(true)
    expect(magnitudeProfileIsolated({ acceptance: true, development: false, environment: {} })).toBe(true)
    expect(magnitudeProfileIsolated({ acceptance: false, development: true, environment: {} })).toBe(true)
  })
})

describe("portable confinement helpers", () => {
  it("detects portable mode and confines harness writes", () => {
    expect(isMagnitudePortable({})).toBe(false)
    expect(isMagnitudePortable({ MAGNITUDE_HOME: "F:\\portable" })).toBe(true)
    expect(isMagnitudePortable({ MAGNITUDE_PORTABLE: "1" })).toBe(true)
    expect(magnitudeHarnessIsolated({ MAGNITUDE_HOME: "F:\\portable" })).toBe(true)
    expect(magnitudeHarnessIsolated({})).toBe(false)
  })

  it("resolves models and cache under the data directory unless overridden", () => {
    expect(resolveMagnitudeModelsDirectory({}, "/data", "linux")).toBe("/data/models")
    expect(resolveMagnitudeModelsDirectory({ MAGNITUDE_MODELS_DIR: "D:\\models" }, "/data", "win32"))
      .toBe("D:\\models")
    expect(resolveMagnitudeCacheDirectory("/data", "linux")).toBe("/data/cache")
  })

  it("builds a child environment that keeps HF and Seismic caches local", () => {
    expect(portableServiceEnvironment("F:\\portable\\.magnitude", "win32")).toMatchObject({
      MAGNITUDE_PORTABLE: "1",
      MAGNITUDE_MANUAL_MODEL_WORK: "1",
      MAGNITUDE_DISABLE_EXTERNAL_MODEL_DISCOVERY: "1",
      MAGNITUDE_DISABLE_HF_HUB: "1",
      MAGNITUDE_DATA_DIR: "F:\\portable\\.magnitude",
      MAGNITUDE_ICN_PATH: "F:\\portable\\.magnitude\\engine\\installation.json",
      MAGNITUDE_CACHE_ROOT: "F:\\portable\\.magnitude\\cache",
      HF_HUB_CACHE: "F:\\portable\\.magnitude\\cache\\huggingface\\hub",
    })
    expect(magnitudeRunModelWorkFlag("F:\\portable\\.magnitude", "win32"))
      .toBe("F:\\portable\\.magnitude\\run-model-work")
  })
})
