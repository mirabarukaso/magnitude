import { useEffect, useState, type KeyboardEvent } from "react"
import { Input } from "../ui/input"
import {
  parseChatMaxWidthPx,
  setChatMaxWidthPx,
  useChatMaxWidthPx,
} from "../../stores/appearance-store"

/** Numeric max-width (px) for the chat column; `-1` = full available width. */
export function ChatMaxWidthControl({ className }: { className?: string } = {}) {
  const chatMaxWidthPx = useChatMaxWidthPx()
  const [draft, setDraft] = useState(String(chatMaxWidthPx))
  useEffect(() => {
    setDraft(String(chatMaxWidthPx))
  }, [chatMaxWidthPx])

  const commit = () => {
    const parsed = parseChatMaxWidthPx(draft)
    if (parsed === undefined) {
      setDraft(String(chatMaxWidthPx))
      return
    }
    setChatMaxWidthPx(parsed)
    setDraft(String(parsed))
  }

  return (
    <div className={className ?? "flex items-center gap-2"}>
      <Input
        type="text"
        inputMode="numeric"
        aria-label="Chat content max width in pixels"
        className="w-[7.5rem] tabular-nums"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
          if (event.key === "Enter") {
            event.preventDefault()
            commit()
            event.currentTarget.blur()
          }
        }}
      />
      <span className="text-xs text-slate-500">px</span>
    </div>
  )
}
