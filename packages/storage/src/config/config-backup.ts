/**
 * Protects user-authored `config.json` when a portable overwrite ships a seed file.
 *
 * The release zip writes `.magnitude/config.json` with only portable seed keys. Extracting
 * over an existing tree replaces a customized config. A sibling `config.backup.json` holds
 * the last known complete config; on load, a seed-shaped current file is replaced from that
 * backup when the backup is complete and decodable.
 */

/** Keys a fresh portable `config.json` may contain; alone they mean "not user-authored". */
export const PORTABLE_CONFIG_SEED_KEYS: ReadonlySet<string> = new Set([
  "autoDownloadUpdates",
  "modelsDirectory",
])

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
