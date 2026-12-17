import { useMemo, useState } from "react"
import { Result } from "@effect-atom/atom-react"
import { Option } from "effect"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog"
import { Button } from "../ui/button"
import { Input } from "../ui/input"
import { useDirectoryBrowser } from "../folder-picker"

/** Filters sibling candidates under a model folder for portable file selection. */
export type FilePathFilter = (name: string) => boolean

/**
 * Chooses a file on the machine running Magnitude: absolute path input plus matching
 * siblings under `initialDirectory` (portable builds have no native open-file dialog).
 */
export function FilePathPicker({
  open,
  onOpenChange,
  initialDirectory,
  initialPath,
  title,
  description,
  confirmLabel = "Use file",
  filter,
  onChoose,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  initialDirectory: Option.Option<string>
  initialPath?: string | null
  title: string
  description: string
  confirmLabel?: string
  filter: FilePathFilter
  onChoose: (path: string) => void
}) {
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      {open && <FilePathBrowser
        initialDirectory={initialDirectory}
        initialPath={initialPath ?? ""}
        confirmLabel={confirmLabel}
        filter={filter}
        onCancel={() => onOpenChange(false)}
        onChoose={path => { onOpenChange(false); onChoose(path) }}
      />}
    </DialogContent>
  </Dialog>
}

function FilePathBrowser({
  initialDirectory,
  initialPath,
  confirmLabel,
  filter,
  onCancel,
  onChoose,
}: {
  initialDirectory: Option.Option<string>
  initialPath: string
  confirmLabel: string
  filter: FilePathFilter
  onCancel: () => void
  onChoose: (path: string) => void
}) {
  const browser = useDirectoryBrowser(initialDirectory)
  const [path, setPath] = useState(initialPath)
  const candidates = useMemo(() => {
    if (!Result.isSuccess(browser.listing)) return []
    return browser.listing.value.files.filter(entry => filter(entry.name))
  }, [browser.listing, filter])
  const trimmed = path.trim()
  return <>
    <form className="flex gap-2" onSubmit={event => { event.preventDefault(); if (trimmed) onChoose(trimmed) }}>
      <Input
        aria-label="File path"
        value={path}
        onChange={event => setPath(event.target.value)}
        className="min-w-0 flex-1 font-mono text-xs"
        placeholder="Absolute path to file"
      />
    </form>
    <div className="mt-3 max-h-56 min-h-24 overflow-y-auto rounded-md border border-slate-200 dark:border-slate-700" aria-label="Matching files">
      {Result.isFailure(browser.listing) ? (
        <p className="px-3 py-6 text-center text-sm text-slate-500">Couldn’t list this folder. Paste an absolute path above.</p>
      ) : !Result.isSuccess(browser.listing) ? (
        <p className="px-3 py-6 text-center text-sm text-slate-500">Looking for files…</p>
      ) : candidates.length === 0 ? (
        <p className="px-3 py-6 text-center text-sm text-slate-500">No matching files in this folder.</p>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {candidates.map(entry => (
            <li key={entry.path}>
              <button
                type="button"
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-500 dark:hover:bg-slate-800"
                onClick={() => { setPath(entry.path); onChoose(entry.path) }}
              >
                <span className="min-w-0 truncate font-mono text-xs">{entry.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
    <DialogFooter>
      <Button variant="outline" onClick={onCancel}>Cancel</Button>
      <Button disabled={trimmed.length === 0} onClick={() => onChoose(trimmed)}>{confirmLabel}</Button>
    </DialogFooter>
  </>
}

export const mmprojFilter: FilePathFilter = (name) => {
  const lower = name.toLowerCase()
  return lower.endsWith(".gguf") && (lower.includes("mmproj") || /\.mmproj/i.test(name))
}

export const chatTemplateFilter: FilePathFilter = (name) => {
  const lower = name.toLowerCase()
  return lower.endsWith(".jinja") || lower.endsWith(".txt")
}
