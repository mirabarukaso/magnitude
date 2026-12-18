import { BunFileSystem, BunPath } from "@effect/platform-bun"
import { Effect, Either, Layer, Option, Schema } from "effect"
import { MagnitudeConfigSchema } from "../types/config"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { mkdtemp, rm } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { makeGlobalStoragePaths } from "../paths"
import { GlobalStorage } from "../services"
import { makeConfigStorage } from "./storage"

describe("authored configuration boundary", () => {
  let root: string

  const dependencies = () => Layer.mergeAll(
    BunFileSystem.layer,
    BunPath.layer,
    Layer.succeed(GlobalStorage, GlobalStorage.of({
      root,
      paths: makeGlobalStoragePaths(root),
    })),
  )

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "magnitude-config-"))
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it("decodes current authored configuration independently of unknown fields", async () => {
    const paths = makeGlobalStoragePaths(root)
    await Bun.write(paths.configFile, JSON.stringify({
      unknownDomain: { value: 42 },
      contextLimits: { softCapRatio: 0.8, softCapMaxTokens: null },
      appearance: "dark",
    }))

    const loaded = await Effect.runPromise(Effect.gen(function* () {
      const config = yield* makeConfigStorage()
      return yield* config.load()
    }).pipe(Effect.provide(dependencies())))

    expect(loaded.contextLimits).toEqual({ softCapRatio: 0.8, softCapMaxTokens: null })
    expect(loaded.appearance).toEqual(Option.some("dark"))
  })

  it("preserves unrelated unknown authored fields during a current-field update", async () => {
    const paths = makeGlobalStoragePaths(root)
    await Bun.write(paths.configFile, JSON.stringify({
      futureDomain: { value: 42 },
    }))

    await Effect.runPromise(Effect.gen(function* () {
      const config = yield* makeConfigStorage()
      yield* config.setContextLimitPolicy({ softCapRatio: 0.8, softCapMaxTokens: null })
    }).pipe(Effect.provide(dependencies())))

    const persisted = await Bun.file(paths.configFile).json()
    expect(persisted.futureDomain).toEqual({ value: 42 })
    expect(persisted.contextLimits).toEqual({ softCapRatio: 0.8, softCapMaxTokens: null })
  })

  it("keeps concurrent updates from separately created config storages", async () => {
    const paths = makeGlobalStoragePaths(root)

    await Effect.runPromise(Effect.gen(function* () {
      const settings = yield* makeConfigStorage()
      const models = yield* makeConfigStorage()
      yield* Effect.all([
        settings.update((current) => ({ ...current, onboarding: Option.some("Completed" as const) })),
        models.update((current) => ({ ...current, appearance: Option.some("dark" as const) })),
      ], { concurrency: "unbounded" })
    }).pipe(Effect.provide(dependencies())))

    const persisted = await Bun.file(paths.configFile).json()
    expect(persisted.onboarding).toBe("Completed")
    expect(persisted.appearance).toBe("dark")
  })

  it("decodes a valid semver pinnedVersion and recovers from malformed values", async () => {
    const paths = makeGlobalStoragePaths(root)
    await Bun.write(paths.configFile, JSON.stringify({ pinnedVersion: "0.3.16" }))
    const loaded = await Effect.runPromise(Effect.gen(function* () {
      const config = yield* makeConfigStorage()
      return yield* config.load()
    }).pipe(Effect.provide(dependencies())))
    expect(loaded.pinnedVersion).toEqual(Option.some("0.3.16"))

    expect(Either.isLeft(Schema.decodeUnknownEither(MagnitudeConfigSchema)({ pinnedVersion: "v0.3.16" }))).toBe(true)
    await Bun.write(paths.configFile, JSON.stringify({ pinnedVersion: "v0.3.16" }))
    const recovered = await Effect.runPromise(Effect.gen(function* () {
      const config = yield* makeConfigStorage()
      return yield* config.load()
    }).pipe(Effect.provide(dependencies())))
    expect(recovered.pinnedVersion).toEqual(Option.none())
  })

  it("decodes modelIdleTimeoutMinutes and recovers from values the engine cannot take", async () => {
    const paths = makeGlobalStoragePaths(root)
    const load = () => Effect.runPromise(Effect.gen(function* () {
      const config = yield* makeConfigStorage()
      return yield* config.load()
    }).pipe(Effect.provide(dependencies())))

    await Bun.write(paths.configFile, JSON.stringify({ modelIdleTimeoutMinutes: 15 }))
    expect((await load()).modelIdleTimeoutMinutes).toEqual(Option.some(15))

    await Bun.write(paths.configFile, JSON.stringify({ modelIdleTimeoutMinutes: null }))
    expect((await load()).modelIdleTimeoutMinutes).toEqual(Option.some(null))

    for (const invalid of [0, -1, 1.5, 65_536, "never"]) {
      await Bun.write(paths.configFile, JSON.stringify({ modelIdleTimeoutMinutes: invalid }))
      expect((await load()).modelIdleTimeoutMinutes).toEqual(Option.none())
    }
  })

  it("backs up a complete config on load and restores it after a portable seed overwrite", async () => {
    const paths = makeGlobalStoragePaths(root)
    const authored = {
      autoDownloadUpdates: false,
      appearance: "dark",
      network: { enabled: false, port: 10200 },
      futureDomain: { keep: true },
    }
    await Bun.write(paths.configFile, JSON.stringify(authored, null, 2))

    const first = await Effect.runPromise(Effect.gen(function* () {
      const config = yield* makeConfigStorage()
      return yield* config.load()
    }).pipe(Effect.provide(dependencies())))
    expect(first.appearance).toEqual(Option.some("dark"))
    expect(await Bun.file(paths.configBackupFile).exists()).toBe(true)
    expect(await Bun.file(paths.configBackupFile).json()).toMatchObject({
      appearance: "dark",
      network: { port: 10200 },
      futureDomain: { keep: true },
    })

    // Simulate extracting a portable zip over the tree: seed config replaces the file.
    await Bun.write(paths.configFile, JSON.stringify({
      autoDownloadUpdates: false,
      portablePackageVersion: "0.3.38",
    }, null, 2))

    const restored = await Effect.runPromise(Effect.gen(function* () {
      const config = yield* makeConfigStorage()
      return yield* config.load()
    }).pipe(Effect.provide(dependencies())))
    expect(restored.appearance).toEqual(Option.some("dark"))
    expect(restored.network).toEqual(Option.some(expect.objectContaining({ port: 10200 })))
    expect(restored.portablePackageVersion).toEqual(Option.some("0.3.38"))
    const written = await Bun.file(paths.configFile).json()
    expect(written).toMatchObject({
      appearance: "dark",
      network: { port: 10200 },
      futureDomain: { keep: true },
      portablePackageVersion: "0.3.38",
    })
    // Legacy backup (no version) + new seed version → upgrade pending for first-run catalog refresh.
    expect(await Bun.file(paths.portableCatalogRefreshPendingFile).exists()).toBe(true)
  })

  it("does not replace a seed config when no complete backup exists", async () => {
    const paths = makeGlobalStoragePaths(root)
    await Bun.write(paths.configFile, JSON.stringify({ autoDownloadUpdates: false }))

    const loaded = await Effect.runPromise(Effect.gen(function* () {
      const config = yield* makeConfigStorage()
      return yield* config.load()
    }).pipe(Effect.provide(dependencies())))
    expect(loaded.autoDownloadUpdates).toEqual(Option.some(false))
    expect(await Bun.file(paths.configBackupFile).exists()).toBe(false)
    expect(await Bun.file(paths.configFile).json()).toEqual({ autoDownloadUpdates: false })
  })

  it("refreshes the backup on save of a complete config and never backs up a seed write", async () => {
    const paths = makeGlobalStoragePaths(root)
    await Effect.runPromise(Effect.gen(function* () {
      const config = yield* makeConfigStorage()
      yield* config.save(Schema.decodeUnknownSync(MagnitudeConfigSchema)({
        appearance: "light",
        autoDownloadUpdates: false,
      }))
    }).pipe(Effect.provide(dependencies())))
    expect(await Bun.file(paths.configBackupFile).json()).toMatchObject({ appearance: "light" })

    await Effect.runPromise(Effect.gen(function* () {
      const config = yield* makeConfigStorage()
      yield* config.save(Schema.decodeUnknownSync(MagnitudeConfigSchema)({
        autoDownloadUpdates: false,
      }))
    }).pipe(Effect.provide(dependencies())))
    // Seed write must not clobber the complete backup.
    expect(await Bun.file(paths.configBackupFile).json()).toMatchObject({ appearance: "light" })
  })
})
