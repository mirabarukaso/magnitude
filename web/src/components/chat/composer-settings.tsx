import { useState } from "react"
import { Popover } from "@base-ui/react/popover"
import type { InferenceModel, SavedChatModelDefaults } from "@magnitudedev/sdk"
import type { ChatRequestSettings } from "@magnitudedev/client-common"
import { SlidersHorizontalIcon } from "@phosphor-icons/react"
import { ChatModelDefaultsEditor } from "./model-settings"

/** Model chat settings beside the composer; saves like Settings → Chat. */
export function ComposerChatSettings({
  model,
  saved,
  context,
  contextLimit,
  contextMode,
  onOpenModels,
  onLivePatch,
}: {
  model: InferenceModel
  saved: SavedChatModelDefaults
  context: number
  contextLimit: number | undefined
  contextMode: "auto-native" | "auto-limited" | "custom"
  onOpenModels?: () => void
  /** Applies edits to the open chat's draft immediately (defaults also autosave). */
  onLivePatch?: (change: Partial<ChatRequestSettings>) => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        aria-label="Chat settings for this model"
        className="chat-composer-icon"
      >
        <SlidersHorizontalIcon className="size-4" aria-hidden="true" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="top" align="end" sideOffset={6} className="isolate z-50">
          <Popover.Popup className="chat-popover chat-composer-settings-popover w-[min(25rem,calc(100vw-2rem))]">
            <div className="chat-composer-settings-scroll">
              <ChatModelDefaultsEditor
                key={model.id}
                model={model}
                saved={saved}
                context={context}
                contextLimit={contextLimit}
                contextMode={contextMode}
                onOpenModels={onOpenModels ? () => { setOpen(false); onOpenModels() } : undefined}
                onLivePatch={onLivePatch}
                className="p-3"
              />
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}