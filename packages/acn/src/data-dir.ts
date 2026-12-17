import { homedir } from "node:os"
import { join } from "node:path"

const nonEmpty = (value: string | undefined): string | undefined => {
  const trimmed = value?.trim()
  return trimmed ? trimmed : undefined
}

/** Prefer portable / explicit data roots before falling back to `~/.magnitude`. */
export const defaultDataDir = (): string => {
  const data = nonEmpty(process.env.MAGNITUDE_DATA_DIR)
  if (data !== undefined) return data
  if (process.env.MAGNITUDE_DEV_DATA_DIR !== undefined) return process.env.MAGNITUDE_DEV_DATA_DIR
  const home = nonEmpty(process.env.MAGNITUDE_HOME)
  if (home !== undefined) return join(home, ".magnitude")
  return join(homedir(), ".magnitude")
}
