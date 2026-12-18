import * as BunContext from "@effect/platform-bun/BunContext"
import * as BunRuntime from "@effect/platform-bun/BunRuntime"
import * as FileSystem from "@effect/platform/FileSystem"
import { Console, Effect, Schema } from "effect"
import * as NodeOs from "node:os"
import * as NodePath from "node:path"
import { fileURLToPath } from "node:url"

const CacheScope = Schema.Literal(
  "all",
  "assessments",
)

type CacheScope = typeof CacheScope.Type

const nonEmpty = (value: string | undefined): string | undefined => {
  const trimmed = value?.trim()
  return trimmed ? trimmed : undefined
}

/**
 * Portable RED LINE: never clear `%USERPROFILE%\.magnitude` / `~/.magnitude` by default.
 * Prefer MAGNITUDE_DATA_DIR, then MAGNITUDE_HOME/.magnitude, then the repo-local catalog scratch.
 */
const resolveCacheRoot = (): string => {
  const data = nonEmpty(process.env.MAGNITUDE_DATA_DIR)
  if (data !== undefined) return NodePath.join(data, "cache")
  const home = nonEmpty(process.env.MAGNITUDE_HOME)
  if (home !== undefined) return NodePath.join(home, ".magnitude", "cache")
  const here = NodePath.dirname(fileURLToPath(import.meta.url))
  const repoScratch = NodePath.resolve(
    here,
    "..",
    "inference",
    "target",
    "portable-catalog-store",
    "cache",
  )
  const forbidden = NodePath.join(NodeOs.homedir(), ".magnitude", "cache")
  if (NodePath.resolve(repoScratch) === NodePath.resolve(forbidden)) {
    throw new Error("Portable RED LINE: refused to clear the default user Magnitude cache.")
  }
  return repoScratch
}

const cacheRoot = resolveCacheRoot()

const targetsFor = (scope: CacheScope): ReadonlyArray<string> => scope === "all"
  ? [cacheRoot]
  : [NodePath.join(cacheRoot, "indexes", "assessments")]

const clearDerivedCache = Effect.gen(function* () {
  const scope = yield* Schema.decodeUnknown(CacheScope)(process.argv[2] ?? "all")
  const fs = yield* FileSystem.FileSystem
  yield* Console.log(`Clearing ${scope} under ${cacheRoot}`)
  yield* Effect.forEach(
    targetsFor(scope),
    (target) => fs.remove(target, { recursive: true, force: true }),
    { discard: true },
  )
  yield* Console.log(`Cleared ${scope} derived cache.`)
})

BunRuntime.runMain(clearDerivedCache.pipe(Effect.provide(BunContext.layer)))
