import { useState } from "react"
import { Option } from "effect"
import { Popover } from "@base-ui/react/popover"
import type { ChatMessage, LiveResponse } from "@magnitudedev/sdk"
import { number, tokens } from "./shared"
import {
  compactTokens,
  contextGaugeStats,
  type ContextGaugeLevel,
  type ContextGaugeStats,
} from "./context-usage"

const RING = 36
const STROKE = 3.5
const RADIUS = (RING - STROKE) / 2
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

const levelClass: Record<ContextGaugeLevel, string> = {
  ok: "context-gauge-ok",
  warn: "context-gauge-warn",
  danger: "context-gauge-danger",
}

const rateLabel = (n: number) => `${Math.round(n).toLocaleString()} tok/s`

function ContextGaugeDial({ stats, size = "sm" }: { stats: ContextGaugeStats; size?: "sm" | "md" }) {
  const offset = CIRCUMFERENCE * (1 - Math.min(1, Math.max(0, stats.percent / 100)))
  const dim = size === "md" ? 28 : 22
  return (
    <svg
      width={dim}
      height={dim}
      viewBox={`0 0 ${RING} ${RING}`}
      className={`context-gauge-dial ${levelClass[stats.level]}`}
      aria-hidden="true"
    >
      <circle
        className="context-gauge-track"
        cx={RING / 2}
        cy={RING / 2}
        r={RADIUS}
        fill="none"
        strokeWidth={STROKE}
      />
      <circle
        className="context-gauge-fill"
        cx={RING / 2}
        cy={RING / 2}
        r={RADIUS}
        fill="none"
        strokeWidth={STROKE}
        strokeLinecap="round"
        strokeDasharray={CIRCUMFERENCE}
        strokeDashoffset={offset}
        transform={`rotate(-90 ${RING / 2} ${RING / 2})`}
      />
    </svg>
  )
}

function StatRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="context-gauge-row">
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  )
}

function ContextGaugePanel({ stats }: { stats: ContextGaugeStats }) {
  const usedLabel = `${compactTokens(stats.used)} / ${compactTokens(stats.total)}`
  return (
    <div className="context-gauge-panel">
      <div className="context-gauge-panel-head">
        <ContextGaugeDial stats={stats} size="md" />
        <div className="min-w-0">
          <p className="context-gauge-panel-title">Context</p>
          <p className="context-gauge-panel-used tabular-nums">{usedLabel}</p>
        </div>
      </div>
      <div
        className={`context-gauge-meter ${levelClass[stats.level]}`}
        role="progressbar"
        aria-label="Context used"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(stats.percent)}
      >
        <span style={{ width: `${stats.percent}%` }} />
      </div>
      <StatRow label="Used" value={tokens(stats.used)} />
      <StatRow label="Remaining" value={tokens(stats.remaining)} />
      {(stats.promptTokens !== null || stats.outputTokens !== null) && (
        <div className="context-gauge-section">
          <p className="context-gauge-section-title">{stats.live ? "This turn" : "Last turn"}</p>
          {stats.promptTokens !== null && <StatRow label="Prompt" value={tokens(stats.promptTokens)} />}
          {stats.cachedTokens !== null && stats.cachedTokens > 0 && (
            <StatRow label="Cached" value={tokens(stats.cachedTokens)} />
          )}
          {stats.outputTokens !== null && <StatRow label="Output" value={tokens(stats.outputTokens)} />}
          {stats.prefillTokPerSec !== null && <StatRow label="Prefill" value={rateLabel(stats.prefillTokPerSec)} />}
          {stats.decodeTokPerSec !== null && <StatRow label="Decode" value={rateLabel(stats.decodeTokPerSec)} />}
        </div>
      )}
      {stats.responses > 0 && (
        <div className="context-gauge-section">
          <p className="context-gauge-section-title">Conversation</p>
          <StatRow label="Responses" value={number(stats.responses)} />
          <StatRow label="Prompt total" value={tokens(stats.totalPrompt)} />
          {stats.totalCached > 0 && <StatRow label="Cached total" value={tokens(stats.totalCached)} />}
          <StatRow label="Output total" value={tokens(stats.totalOutput)} />
          {stats.avgPrefillTokPerSec !== null && (
            <StatRow label="Avg prefill" value={rateLabel(stats.avgPrefillTokPerSec)} />
          )}
          {stats.avgDecodeTokPerSec !== null && (
            <StatRow label="Avg decode" value={rateLabel(stats.avgDecodeTokPerSec)} />
          )}
        </div>
      )}
    </div>
  )
}

/**
 * Composer context dial: the ring shows used / remaining; click opens live and conversation stats.
 */
export function ContextGauge({
  messages,
  live,
  context,
}: {
  messages: readonly ChatMessage[]
  live: Option.Option<LiveResponse>
  context: number
}) {
  const [open, setOpen] = useState(false)
  const stats = contextGaugeStats(messages, live, context)
  const label = `Context usage: ${compactTokens(stats.used)} of ${compactTokens(stats.total)}`
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        type="button"
        aria-label={label}
        title={label}
        className={`context-gauge-trigger ${levelClass[stats.level]}`}
      >
        <ContextGaugeDial stats={stats} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="top" align="start" sideOffset={8} className="isolate z-50">
          <Popover.Popup
            role="dialog"
            aria-label="Context"
            className="chat-popover context-gauge-popover w-[16.5rem]"
          >
            <ContextGaugePanel stats={stats} />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
