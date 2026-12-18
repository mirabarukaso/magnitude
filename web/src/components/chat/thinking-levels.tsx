import type { ReasoningEffort, ResponseReasoningEffort } from "@magnitudedev/sdk"

/** Segmented thinking-level control used in chat model settings. */
export function ThinkingLevels({
  levels,
  effort,
  onEffort,
  label = "Thinking level",
  className,
}: {
  levels: readonly { readonly value: ReasoningEffort; readonly label: string }[]
  effort: ResponseReasoningEffort | undefined
  onEffort: (effort: ReasoningEffort) => void
  label?: string
  className?: string
}) {
  if (levels.length === 0) return null
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={className ?? "model-picker-levels"}
    >
      {levels.map((level) => (
        <button
          key={level.value}
          type="button"
          role="radio"
          aria-checked={level.value === effort}
          onClick={() => onEffort(level.value)}
        >
          {level.label}
        </button>
      ))}
    </div>
  )
}