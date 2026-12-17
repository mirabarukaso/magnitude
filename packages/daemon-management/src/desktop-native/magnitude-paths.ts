import { Option } from "effect"
import { posix, win32 } from "node:path"

type Environment = Readonly<Record<string, string | undefined>>

const paths = (platform: string) => platform === "win32" ? win32 : posix

const nonEmpty = (value: string | undefined): string | undefined => {
  const trimmed = value?.trim()
  return trimmed ? trimmed : undefined
}

/** True when the process is running in portable / confined mode. */
export const isMagnitudePortable = (environment: Environment): boolean =>
  nonEmpty(environment.MAGNITUDE_HOME) !== undefined
  || environment.MAGNITUDE_PORTABLE === "1"
  || environment.MAGNITUDE_PORTABLE === "true"

/** Portable or default account home used for Magnitude roots. */
export const resolveMagnitudeHome = (environment: Environment, fallbackHome: string): string =>
  nonEmpty(environment.MAGNITUDE_HOME) ?? fallbackHome

/**
 * Global data directory: config, models, logs, state, updates.
 * `MAGNITUDE_DATA_DIR` wins; `MAGNITUDE_DEV_DATA_DIR` remains the acceptance/dev alias.
 * With `MAGNITUDE_HOME`, the default is `<HOME>/.magnitude` (or the acceptance/dev suffix).
 */
export const resolveMagnitudeDataDirectory = (options: {
  readonly environment: Environment
  readonly home: string
  readonly platform: string
  readonly acceptance: boolean
  readonly development: boolean
}): string => {
  const data = nonEmpty(options.environment.MAGNITUDE_DATA_DIR)
  if (data !== undefined) return data
  // Preserve prior semantics: any defined DEV override (including empty) selects that value.
  if (options.environment.MAGNITUDE_DEV_DATA_DIR !== undefined) return options.environment.MAGNITUDE_DEV_DATA_DIR
  return paths(options.platform).join(
    options.home,
    options.acceptance ? ".magnitude-update-acceptance"
      : options.development ? ".magnitude-desktop-dev"
      : ".magnitude",
  )
}

/** Standalone CLI version tree: `<MAGNITUDE_HOME>/cli`, else `<home>/.magnitude/cli`. */
export const resolveMagnitudeCliRoot = (environment: Environment, home: string, platform: string): string => {
  const path = paths(platform)
  return nonEmpty(environment.MAGNITUDE_HOME) !== undefined
    ? path.join(home, "cli")
    : path.join(home, ".magnitude", "cli")
}

/** Explicit model store, else `<dataDirectory>/models`. May live outside the program tree. */
export const resolveMagnitudeModelsDirectory = (
  environment: Environment,
  dataDirectory: string,
  platform: string,
): string =>
  nonEmpty(environment.MAGNITUDE_MODELS_DIR)
  ?? paths(platform).join(dataDirectory, "models")

/** Engine / Seismic / HF cache root under the data directory. */
export const resolveMagnitudeCacheDirectory = (dataDirectory: string, platform: string): string =>
  paths(platform).join(dataDirectory, "cache")

/**
 * Child-process environment for portable mode: local caches only, no hub traffic,
 * and no automatic assessment / enrichment / download resume.
 * HF_* paths remain for compatibility with leftover tooling; the engine refuses hub HTTP.
 */
export const portableServiceEnvironment = (
  dataDirectory: string,
  platform: string,
): Record<string, string> => {
  const path = paths(platform)
  const cache = resolveMagnitudeCacheDirectory(dataDirectory, platform)
  const hf = path.join(cache, "huggingface")
  return {
    MAGNITUDE_PORTABLE: "1",
    MAGNITUDE_MANUAL_MODEL_WORK: "1",
    MAGNITUDE_DISABLE_EXTERNAL_MODEL_DISCOVERY: "1",
    MAGNITUDE_DISABLE_HF_HUB: "1",
    MAGNITUDE_DATA_DIR: dataDirectory,
    MAGNITUDE_ICN_PATH: path.join(dataDirectory, "engine", "installation.json"),
    MAGNITUDE_CACHE_ROOT: cache,
    XDG_CACHE_HOME: cache,
    HF_HOME: hf,
    HF_HUB_CACHE: path.join(hf, "hub"),
    HUGGINGFACE_HUB_CACHE: path.join(hf, "hub"),
  }
}

/** Directory listed / written by `magnitude models assess` to request deferred model work. */
export const magnitudeRunModelWorkFlag = (dataDirectory: string, platform: string): string =>
  paths(platform).join(dataDirectory, "run-model-work")

/** State directory override; `MAGNITUDE_STATE_DIR` generalizes `MAGNITUDE_DESKTOP_STATE_DIR`. */
export const resolveMagnitudeStateOverride = (environment: Environment): Option.Option<string> =>
  Option.fromNullable(environment.MAGNITUDE_STATE_DIR ?? environment.MAGNITUDE_DESKTOP_STATE_DIR)

export const magnitudeProfileIsolated = (options: {
  readonly acceptance: boolean
  readonly development: boolean
  readonly environment: Environment
}): boolean =>
  options.acceptance || options.development || options.environment.MAGNITUDE_DEV_DATA_DIR !== undefined

/** Confine harness connector writes under the data directory in portable mode. */
export const magnitudeHarnessIsolated = (environment: Environment): boolean =>
  magnitudeProfileIsolated({ acceptance: false, development: false, environment })
  || isMagnitudePortable(environment)
