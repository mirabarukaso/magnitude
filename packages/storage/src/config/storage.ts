import * as FileSystem from "@effect/platform/FileSystem";
import * as Path from "@effect/platform/Path";
import { type PlatformError } from "@effect/platform/Error";
import { randomUUID } from "node:crypto";
import { Effect, Option, Schema } from "effect";

import {
  makeStorageIo,
  type JsonError,
  SchemaDecodeError,
  SchemaEncodeError,
} from "../io/storage";
import {
  readRecoverableStructuredFile,
  writeStructuredFileAtomic,
  writeTextFileAtomic,
} from "../io/structured-file";
import { GlobalStorage } from "../services";
import {
  MagnitudeConfigSchema,
  resolveContextLimitPolicy,
  type ContextLimitPolicy,
  type MagnitudeConfig,
} from "../types/config";
import type { ConfigStorageShape } from "./contracts";
import {
  isCompleteConfigBackup,
  isPortablePackageUpgrade,
  isPortableSeedConfig,
  parseConfigJsonObject,
  portablePackageVersionOf,
} from "./config-backup";

const DEFAULT_CONFIG = Schema.decodeUnknownSync(MagnitudeConfigSchema)({});

const safeRecoveryMessage = (message: string): string =>
  message.replace(/, actual[\s\S]*$/, "").slice(0, 500);

export function makeConfigStorage(): Effect.Effect<
  ConfigStorageShape,
  never,
  FileSystem.FileSystem | Path.Path | GlobalStorage
> {
  return Effect.gen(function* () {
    const io = yield* makeStorageIo();
    const fs = yield* FileSystem.FileSystem;
    const globalStorage = yield* GlobalStorage;
    const g = globalStorage.paths;

    const writeConfigTextUnlocked = (
      text: string
    ): Effect.Effect<void, PlatformError> =>
      writeTextFileAtomic(g.configFile, text.endsWith("\n") ? text : `${text}\n`).pipe(
        Effect.provideService(FileSystem.FileSystem, fs)
      );

    const writeBackupTextUnlocked = (
      text: string
    ): Effect.Effect<void, PlatformError> =>
      writeTextFileAtomic(g.configBackupFile, text.endsWith("\n") ? text : `${text}\n`).pipe(
        Effect.provideService(FileSystem.FileSystem, fs)
      );

    /** Refresh the complete-config backup when the text is user-authored; never replace it with a seed. */
    const refreshCompleteBackupUnlocked = (
      text: string
    ): Effect.Effect<void, PlatformError> =>
      Effect.gen(function* () {
        const raw = parseConfigJsonObject(text);
        if (raw === null || !isCompleteConfigBackup(raw)) return;
        const existing = yield* fs.readFileString(g.configBackupFile).pipe(
          Effect.catchTag("SystemError", (error) =>
            error.reason === "NotFound" ? Effect.succeed(null) : Effect.fail(error)
          )
        );
        if (existing !== null && existing === (text.endsWith("\n") ? text : `${text}\n`)) return;
        if (existing !== null && existing === text) return;
        yield* writeBackupTextUnlocked(text);
      });

    /**
     * If `config.json` is a portable seed and `config.backup.json` holds a complete config,
     * restore the backup onto `config.json`, stamp `portablePackageVersion` from the seed when
     * present, and (on package upgrade) leave a pending planner-catalog refresh flag.
     */
    const restoreFromCompleteBackupUnlocked = (
      seed: Record<string, unknown> | null,
    ): Effect.Effect<MagnitudeConfig | null, PlatformError> =>
      Effect.gen(function* () {
        const backupText = yield* fs.readFileString(g.configBackupFile).pipe(
          Effect.catchTag("SystemError", (error) =>
            error.reason === "NotFound" ? Effect.succeed(null) : Effect.fail(error)
          )
        );
        if (backupText === null) return null;
        const raw = parseConfigJsonObject(backupText);
        if (raw === null || !isCompleteConfigBackup(raw)) return null;
        const decoded = yield* Schema.decodeUnknown(Schema.parseJson(MagnitudeConfigSchema))(backupText).pipe(
          Effect.option
        );
        if (Option.isNone(decoded)) {
          yield* Effect.logWarning("Ignored unreadable Magnitude config backup").pipe(
            Effect.annotateLogs({ backupPath: g.configBackupFile })
          );
          return null;
        }
        const seedVersion = portablePackageVersionOf(seed);
        const upgrade = isPortablePackageUpgrade(seed, raw);
        const stampedObject =
          seedVersion !== undefined
            ? { ...raw, portablePackageVersion: seedVersion }
            : raw;
        const stampedText = `${JSON.stringify(stampedObject, null, 2)}\n`;
        const stampedDecoded = yield* Schema.decodeUnknown(Schema.parseJson(MagnitudeConfigSchema))(stampedText).pipe(
          Effect.option
        );
        const configText = Option.isSome(stampedDecoded) ? stampedText : backupText;
        const configValue = Option.isSome(stampedDecoded) ? stampedDecoded.value : decoded.value;
        yield* writeConfigTextUnlocked(configText);
        if (Option.isSome(stampedDecoded) && isCompleteConfigBackup(stampedObject)) {
          yield* writeBackupTextUnlocked(configText);
        }
        if (upgrade) {
          const pending = `${JSON.stringify({
            reason: "portable-package-upgrade",
            from: portablePackageVersionOf(raw) ?? null,
            to: seedVersion ?? null,
          })}\n`;
          yield* writeTextFileAtomic(g.portableCatalogRefreshPendingFile, pending).pipe(
            Effect.provideService(FileSystem.FileSystem, fs)
          );
        }
        yield* Effect.logWarning("Restored Magnitude config from backup after portable seed overwrite").pipe(
          Effect.annotateLogs({
            path: g.configFile,
            backupPath: g.configBackupFile,
            portableUpgrade: upgrade,
            portablePackageVersion: seedVersion ?? "",
          })
        );
        return configValue;
      });

    const writeConfigUnlocked = (
      config: MagnitudeConfig
    ): Effect.Effect<void, PlatformError | JsonError> =>
      Effect.gen(function* () {
        yield* writeStructuredFileAtomic(g.configFile, MagnitudeConfigSchema, config, {
          parseOptions: { onExcessProperty: "preserve" },
        }).pipe(
          Effect.provideService(FileSystem.FileSystem, fs),
          Effect.mapError((error) =>
            error._tag === "StructuredFileEncodeFailed"
              ? new SchemaEncodeError({ path: g.configFile, message: error.reason })
              : error
          )
        );
        // Keep the backup aligned with successful writes of user-authored configs.
        const written = yield* fs.readFileString(g.configFile);
        yield* refreshCompleteBackupUnlocked(written);
      });

    const corruptBackupPath = (): string => {
      const timestamp = new Date().toISOString().replaceAll(/[-:.]/g, "");
      return `${g.configFile}.corrupt-${timestamp}-${randomUUID()}`;
    };

    const preserveCorruptOriginal = (
      originalText: string
    ): Effect.Effect<string, PlatformError> =>
      Effect.gen(function* () {
        const backupPath = corruptBackupPath();
        yield* writeTextFileAtomic(backupPath, originalText).pipe(
          Effect.provideService(FileSystem.FileSystem, fs)
        );
        return backupPath;
      });

    const readConfigUnlocked = (): Effect.Effect<MagnitudeConfig, PlatformError | JsonError> =>
      Effect.gen(function* () {
        const result = yield* readRecoverableStructuredFile(
          g.configFile,
          MagnitudeConfigSchema,
          { rootDefault: () => DEFAULT_CONFIG }
        ).pipe(
          Effect.provideService(FileSystem.FileSystem, fs)
        );
        if (result._tag === "Missing") return DEFAULT_CONFIG;
        if (result._tag === "Unrecoverable") {
          return yield* new SchemaDecodeError({ path: g.configFile, message: result.reason });
        }
        if (result._tag === "Malformed") {
          const backupPath = yield* preserveCorruptOriginal(result.originalText);
          // Prefer a complete backup over writing empty defaults after a zip overwrite that truncated JSON.
          const restored = yield* restoreFromCompleteBackupUnlocked(parseConfigJsonObject(result.originalText));
          if (restored !== null) return restored;
          yield* writeConfigUnlocked(DEFAULT_CONFIG);
          yield* Effect.logWarning("Recovered malformed Magnitude config").pipe(
            Effect.annotateLogs({
              path: g.configFile,
              backupPath,
              reason: result.reason.slice(0, 1_000),
            })
          );
          return DEFAULT_CONFIG;
        }
        const raw = parseConfigJsonObject(result.originalText);
        if (raw !== null && isPortableSeedConfig(raw)) {
          const restored = yield* restoreFromCompleteBackupUnlocked(raw);
          if (restored !== null) return restored;
        } else if (raw !== null && isCompleteConfigBackup(raw)) {
          yield* refreshCompleteBackupUnlocked(result.originalText);
        }
        const backupPath = result.recovery.recovered && result.recovery.resetRoot
          ? yield* preserveCorruptOriginal(result.originalText)
          : undefined;
        if (result.recovery.recovered) yield* writeConfigUnlocked(result.value);
        if (result.recovery.recovered) {
          yield* Effect.logWarning("Recovered invalid Magnitude config values").pipe(
            Effect.annotateLogs({
              path: g.configFile,
              resetRoot: result.recovery.resetRoot,
              attempts: result.recovery.attempts,
              removedPaths: result.recovery.removedPaths
                .map((parts) => parts.map(String).join("."))
                .join(","),
              issues: result.recovery.issues
                .map((issue) =>
                  `${issue.path.map(String).join(".")}: ${safeRecoveryMessage(issue.message)}`
                )
                .join(" | ")
                .slice(0, 4_000),
              ...(backupPath ? { backupPath } : {}),
            })
          );
        }
        return result.value;
      });

    const readConfig = (): Effect.Effect<MagnitudeConfig, PlatformError | JsonError> =>
      io.withPathLock(g.configFile, readConfigUnlocked());

    return {
      load: () => readConfig(),

      save: (config) => io.withPathLock(g.configFile, writeConfigUnlocked(config)),

      update: (f) =>
        io.withPathLock(
          g.configFile,
          Effect.gen(function* () {
            const current = yield* readConfigUnlocked();
            const next = f(current);
            yield* writeConfigUnlocked(next);
            return next;
          })
        ),

      getContextLimitPolicy: () =>
        readConfig().pipe(Effect.map(resolveContextLimitPolicy)),

      setContextLimitPolicy: (policy) =>
        io.withPathLock(
          g.configFile,
          Effect.gen(function* () {
            const current = yield* readConfigUnlocked();
            yield* writeConfigUnlocked({
              ...current,
              contextLimits: {
                ...(current.contextLimits ?? {}),
                ...policy,
              },
            });
          })
        ),
    };
  });
}
