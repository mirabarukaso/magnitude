/**
 * Portable RED LINE: never download Hub / curated catalog headers at runtime.
 *
 * After a zip overwrite (seed + complete backup), config restore may leave a notice that an
 * optional offline/manual catalog refresh exists. This module only surfaces that tip — it does
 * not spawn catalog-tool or clear MAGNITUDE_DISABLE_HF_HUB.
 */
import { access, readFile, unlink } from "node:fs/promises"
import { join } from "node:path"
import { Effect } from "effect"
import { isPortableRuntime } from "./portable"

const pendingName = "portable-catalog-refresh.pending"

const fileExists = (path: string): Promise<boolean> =>
  access(path).then(() => true, () => false)

/**
 * If an upgrade notice exists, log how to refresh curated planner headers manually (no network).
 * Local GGUF does not require a Hub-complete planner bundle under portable.
 */
export const refreshPortablePlannerCatalogIfPending = (dataDir: string): Effect.Effect<void> =>
  Effect.gen(function* () {
    if (!isPortableRuntime(process.env)) return
    const pendingPath = join(dataDir, pendingName)
    const pending = yield* Effect.tryPromise({
      try: async () => {
        if (!(await fileExists(pendingPath))) return null
        return await readFile(pendingPath, "utf8")
      },
      catch: (cause) => cause,
    }).pipe(Effect.catchAll(() => Effect.succeed(null)))
    if (pending === null) return

    yield* Effect.logInfo(
      "Portable package upgrade detected. Curated Explore catalog headers were not downloaded "
        + "(portable RED LINE). Local GGUF models keep working. Optional manual refresh: "
        + "pwsh -File scripts/refresh-portable-planner-bundle.ps1 -AllowHub -PortableRoot <MAGNITUDE_HOME> "
        + "(see docs/portable-planner-bundle.md). Never from this serve path.",
    ).pipe(Effect.annotateLogs({ pendingPath, notice: pending.trim().slice(0, 500) }))

    yield* Effect.tryPromise({
      try: () => unlink(pendingPath),
      catch: (cause) => cause,
    }).pipe(Effect.catchAll(() => Effect.void))
  })
