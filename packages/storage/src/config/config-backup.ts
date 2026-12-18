/**
 * Protects user-authored `config.json` when a portable overwrite ships a seed file.
 *
 * The release zip writes `.magnitude/config.json` with only portable seed keys. Extracting
 * over an existing tree replaces a customized config. A sibling `config.backup.json` holds
 * the last known complete config; on load, a seed-shaped current file is replaced from that
 * backup when the backup is complete and decodable.
 *
 * `portablePackageVersion` on the seed (and stamped onto the restored config/backup) records
 * which portable package wrote the seed so upgrades can be distinguished from same-version
 * re-extracts. A complete backup with no version still counts as a legacy upgrade when paired
 * with a seed overwrite.
 */

/** Keys a fresh portable `config.json` may contain; alone they mean "not user-authored". */
export const PORTABLE_CONFIG_SEED_KEYS: ReadonlySet<string> = new Set([
  "autoDownloadUpdates",
  "modelsDirectory",
  "portablePackageVersion",
])

/** Pending-flag file under the data root: first run after a portable package upgrade. */
export const PORTABLE_CATALOG_REFRESH_PENDING = "portable-catalog-refresh.pending"

/** True when the JSON object looks like a portable seed or empty defaults, not a user config. */
export const isPortableSeedConfig = (value: unknown): boolean => {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false
  return Object.keys(value as Record<string, unknown>).every((key) =>
    PORTABLE_CONFIG_SEED_KEYS.has(key),
  )
}

/** True when the JSON object has at least one user-authored key beyond the portable seed. */
export const isCompleteConfigBackup = (value: unknown): boolean => {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false
  return Object.keys(value as Record<string, unknown>).some(
    (key) => !PORTABLE_CONFIG_SEED_KEYS.has(key),
  )
}

/** Read a string `portablePackageVersion` from a config object, if present. */
export const portablePackageVersionOf = (
  value: Record<string, unknown> | null | undefined,
): string | undefined => {
  if (value === null || value === undefined) return undefined
  const version = value.portablePackageVersion
  return typeof version === "string" && version.trim().length > 0 ? version.trim() : undefined
}

/**
 * Seed overwrite + usable backup means a portable extract replaced config.
 * Treat as a package **upgrade** when versions differ, or when the backup has no version
 * (legacy installs). Same seed/backup version → re-extract of the same package (restore only).
 */
export const isPortablePackageUpgrade = (
  seed: Record<string, unknown> | null | undefined,
  backup: Record<string, unknown> | null | undefined,
): boolean => {
  if (seed === null || seed === undefined || !isPortableSeedConfig(seed)) return false
  if (backup === null || backup === undefined || !isCompleteConfigBackup(backup)) return false
  const seedVersion = portablePackageVersionOf(seed)
  const backupVersion = portablePackageVersionOf(backup)
  if (backupVersion === undefined) return true
  if (seedVersion === undefined) return true
  return seedVersion !== backupVersion
}

/** Parse config JSON text for seed/backup checks; `null` when the text is not a JSON object. */
export const parseConfigJsonObject = (text: string): Record<string, unknown> | null => {
  try {
    const value: unknown = JSON.parse(text)
    if (value === null || typeof value !== "object" || Array.isArray(value)) return null
    return value as Record<string, unknown>
  } catch {
    return null
  }
}
