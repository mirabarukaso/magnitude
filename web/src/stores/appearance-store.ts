import { AppearancePreference as AppearancePreferenceSchema } from "@magnitudedev/sdk/desktop-host"
export { AppearancePreferenceSchema }
import { useSyncExternalStore } from "react"
import { injectPaletteCssVars } from "../styles/palette-css-vars"

export type AppearancePreference = typeof AppearancePreferenceSchema.Type
export type ResolvedAppearance = Exclude<AppearancePreference, "system">
export type ChatFontSize = "sm" | "md" | "lg" | "xl" | "xxl"

/** Chat content column max width in CSS pixels, or `-1` for full available width. */
export type ChatMaxWidthPx = number

const CHAT_FONT_STORAGE_KEY = "magnitude:chat-font-size"
const CHAT_MAX_WIDTH_STORAGE_KEY = "magnitude:chat-max-width"
/** Matches the previous fixed chat transcript / composer column (`max-w-[760px]`). */
export const DEFAULT_CHAT_MAX_WIDTH_PX = 760

const chatFontMetrics: Record<
  ChatFontSize,
  { size: string; line: string; code: string }
> = {
  sm: { size: "13px", line: "22px", code: "12px" },
  md: { size: "14px", line: "24px", code: "12px" },
  lg: { size: "16px", line: "26px", code: "13px" },
  xl: { size: "18px", line: "28px", code: "14px" },
  xxl: { size: "20px", line: "32px", code: "15px" },
}

const listeners = new Set<() => void>()
let preference: AppearancePreference = "system"
let chatFontSize: ChatFontSize = "md"
let chatMaxWidthPx: ChatMaxWidthPx = DEFAULT_CHAT_MAX_WIDTH_PX
let initialized = false
let mediaQuery: MediaQueryList | null = null

export const getResolvedAppearance = (): ResolvedAppearance => {
  if (preference !== "system") return preference
  const prefersDark =
    mediaQuery?.matches ??
    (typeof matchMedia === "function" &&
      matchMedia("(prefers-color-scheme: dark)").matches)
  return prefersDark ? "dark" : "light"
}

const readStoredChatFontSize = (): ChatFontSize | undefined => {
  if (typeof localStorage === "undefined") return undefined
  const stored = localStorage.getItem(CHAT_FONT_STORAGE_KEY)
  return stored === "sm" || stored === "md" || stored === "lg" || stored === "xl" || stored === "xxl"
    ? stored
    : undefined
}

/** Accepts `-1` (fluid) or a positive integer pixel width. */
export const parseChatMaxWidthPx = (raw: string): ChatMaxWidthPx | undefined => {
  const trimmed = raw.trim()
  if (!/^-?\d+$/.test(trimmed)) return undefined
  const value = Number(trimmed)
  if (value === -1) return -1
  if (Number.isInteger(value) && value > 0) return value
  return undefined
}

const readStoredChatMaxWidthPx = (): ChatMaxWidthPx | undefined => {
  if (typeof localStorage === "undefined") return undefined
  const stored = localStorage.getItem(CHAT_MAX_WIDTH_STORAGE_KEY)
  return stored === null ? undefined : parseChatMaxWidthPx(stored)
}

const applyChatFontSize = (): void => {
  const metrics = chatFontMetrics[chatFontSize]
  document.documentElement.style.setProperty("--chat-font-size", metrics.size)
  document.documentElement.style.setProperty("--chat-line-height", metrics.line)
  document.documentElement.style.setProperty("--chat-code-font-size", metrics.code)
  document.documentElement.dataset.chatFontSize = chatFontSize
}

const applyChatMaxWidth = (): void => {
  // -1 → 100% so `min(100%, var(--chat-content-max-width))` tracks the viewport.
  const css = chatMaxWidthPx === -1 ? "100%" : `${chatMaxWidthPx}px`
  document.documentElement.style.setProperty("--chat-content-max-width", css)
  document.documentElement.dataset.chatMaxWidth = String(chatMaxWidthPx)
}

const applyAppearance = (): void => {
  const resolved = getResolvedAppearance()
  document.documentElement.dataset.theme = resolved
  document.documentElement.style.colorScheme = resolved
  applyChatFontSize()
  applyChatMaxWidth()
}

const publish = (): void => {
  applyAppearance()
  listeners.forEach((listener) => listener())
}

export const initializeAppearance = (
  initial: AppearancePreference = "system",
  initialChatFontSize?: ChatFontSize,
  initialChatMaxWidthPx?: ChatMaxWidthPx,
): void => {
  if (initialized) return
  initialized = true
  injectPaletteCssVars()
  preference = initial
  chatFontSize = initialChatFontSize ?? readStoredChatFontSize() ?? "md"
  chatMaxWidthPx = initialChatMaxWidthPx ?? readStoredChatMaxWidthPx() ?? DEFAULT_CHAT_MAX_WIDTH_PX
  mediaQuery = matchMedia("(prefers-color-scheme: dark)")
  mediaQuery.addEventListener("change", () => {
    if (preference === "system") publish()
  })
  applyAppearance()
}

export const setAppearancePreference = (next: AppearancePreference): void => {
  if (preference === next) return
  preference = next
  publish()
}

export const setChatFontSize = (next: ChatFontSize): void => {
  if (chatFontSize === next) return
  chatFontSize = next
  try {
    localStorage.setItem(CHAT_FONT_STORAGE_KEY, next)
  } catch {
    // localStorage may be unavailable in restricted contexts.
  }
  publish()
}

export const setChatMaxWidthPx = (next: ChatMaxWidthPx): void => {
  if (next !== -1 && !(Number.isInteger(next) && next > 0)) return
  if (chatMaxWidthPx === next) return
  chatMaxWidthPx = next
  try {
    localStorage.setItem(CHAT_MAX_WIDTH_STORAGE_KEY, String(next))
  } catch {
    // localStorage may be unavailable in restricted contexts.
  }
  publish()
}

export const getAppearancePreference = (): AppearancePreference => preference

export const getChatFontSize = (): ChatFontSize => chatFontSize

export const getChatMaxWidthPx = (): ChatMaxWidthPx => chatMaxWidthPx

export const subscribeAppearance = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useAppearancePreference = (): AppearancePreference =>
  useSyncExternalStore(
    subscribeAppearance,
    getAppearancePreference,
    () => "system",
  )

export const useChatFontSize = (): ChatFontSize =>
  useSyncExternalStore(subscribeAppearance, getChatFontSize, () => "md")

export const useChatMaxWidthPx = (): ChatMaxWidthPx =>
  useSyncExternalStore(subscribeAppearance, getChatMaxWidthPx, () => DEFAULT_CHAT_MAX_WIDTH_PX)

export const useResolvedAppearance = (): ResolvedAppearance =>
  useSyncExternalStore(
    subscribeAppearance,
    getResolvedAppearance,
    () => "light",
  )