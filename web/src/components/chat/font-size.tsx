import { Button } from "../ui/button"
import {
  setChatFontSize,
  useChatFontSize,
  type ChatFontSize,
} from "../../stores/appearance-store"

const sizes: ReadonlyArray<{ value: ChatFontSize; label: string }> = [
  { value: "sm", label: "S" },
  { value: "md", label: "M" },
  { value: "lg", label: "L" },
  { value: "xl", label: "XL" },
  { value: "xxl", label: "XXL" },
]

/** S–XXL control for transcript `.chat-prose` (global, not per-model). */
export function ChatFontSizeControl({ className }: { className?: string } = {}) {
  const chatFontSize = useChatFontSize()
  return (
    <div
      className={className ?? "inline-flex rounded-md border border-slate-300 p-0.5 dark:border-slate-700"}
      role="group"
      aria-label="Chat font size"
    >
      {sizes.map(({ value, label }) => (
        <Button
          key={value}
          size="sm"
          variant={chatFontSize === value ? "secondary" : "ghost"}
          aria-pressed={chatFontSize === value}
          onClick={() => setChatFontSize(value)}
        >
          {label}
        </Button>
      ))}
    </div>
  )
}
