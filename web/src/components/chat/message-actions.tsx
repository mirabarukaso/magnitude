import { useState } from "react"
import { Option } from "effect"
import type { MessageBranch, MessageId } from "@magnitudedev/sdk"
import { CaretLeftIcon, CaretRightIcon, GitForkIcon } from "@phosphor-icons/react"
import { Button } from "../ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "../ui/dialog"

const sibling = (branch: MessageBranch, delta: -1 | 1): Option.Option<MessageId> => {
  const id = branch.siblings[branch.index + delta]
  return id === undefined ? Option.none() : Option.some(id)
}

/** Prev / index / next when a message has multiple siblings on the active path. */
export function ChatBranchPager({
  branch,
  select,
  disabled,
}: {
  branch: Option.Option<MessageBranch>
  select: (nodeId: MessageId) => void
  disabled?: boolean
}) {
  return Option.match(branch, {
    onNone: () => null,
    onSome: (b) => {
      const prev = sibling(b, -1)
      const next = sibling(b, 1)
      return (
        <span className="inline-flex items-center gap-0.5 tabular-nums" aria-label="Response branch">
          <button
            type="button"
            className="chat-message-action"
            aria-label="Previous branch"
            title="Previous branch"
            disabled={disabled || Option.isNone(prev)}
            onClick={() => Option.match(prev, { onNone: () => undefined, onSome: select })}
          >
            <CaretLeftIcon />
          </button>
          <span className="min-w-[2.25rem] text-center text-[11px]">
            {b.index + 1}/{b.siblings.length}
          </span>
          <button
            type="button"
            className="chat-message-action"
            aria-label="Next branch"
            title="Next branch"
            disabled={disabled || Option.isNone(next)}
            onClick={() => Option.match(next, { onNone: () => undefined, onSome: select })}
          >
            <CaretRightIcon />
          </button>
        </span>
      )
    },
  })
}

/** Confirms, then forks the conversation through the hovered message. */
export function ChatForkAction({
  onFork,
  disabled,
  label = "Fork conversation",
}: {
  onFork: () => void
  disabled?: boolean
  label?: string
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        className="chat-message-action"
        aria-label={label}
        title={label}
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        <GitForkIcon />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent showCloseButton={false} className="sm:max-w-md">
          <DialogTitle>Fork this conversation?</DialogTitle>
          <DialogDescription>
            Opens a new chat with everything up to this point. This conversation stays as it is.
          </DialogDescription>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                setOpen(false)
                onFork()
              }}
            >
              Fork
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}