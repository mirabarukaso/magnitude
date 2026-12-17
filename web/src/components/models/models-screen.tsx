import { useState, type ReactNode } from "react"
import { Option } from "effect"
import { Result, useAtomSet } from "@effect-atom/atom-react"
import { ArrowRightIcon, CircleNotchIcon, FolderOpenIcon, InfoIcon, PlayIcon, StopIcon } from "@phosphor-icons/react"
import type { LocalModel } from "@magnitudedev/sdk"
import { deriveHardwareRoles, modelDownloadFailureMessage, modelFailureLabel, useLocalInferenceHardware, useLocalModelCommandStatuses, useLocalModelMutations, useLocalModels } from "@magnitudedev/client-common"
import { Button } from "../ui/button"
import { ActionTooltip, TooltipProvider } from "../ui/tooltip"
import { ErrorNotice } from "../error-notice"
import { chatSettingsTarget } from "../chat/model-settings"
import { useChatModels } from "../chat/served-models"
import { useNavigate } from "../../session"
import { ModelsSkeleton } from "./skeletons"
import { cn } from "@/lib/utils"
import { Badge, cardClass, fitLabel } from "./parts"
import { ownedModel, transferLabel, unrunnableFile } from "./data"
import { ExploreKickoutCard, Hidden, Unrunnable, YourModels, type OwnedModel, type UnrunnableFile } from "./your-models"
import { HuggingFaceLogo } from "../model-logo"
import { PORTABLE_CLI_UI, PORTABLE_STRIP_EXPLORE } from "../../portable-strip"
import { DrafterDialog } from "./drafter-picker"
import { LiveContextDialog } from "./context-picker"
import { FilePathPicker, chatTemplateFilter, mmprojFilter } from "./file-path-picker"

const residencyOf = (model: LocalModel) => "residencyState" in model.acquisitionState ? model.acquisitionState.residencyState : undefined


function Status({ tone = "muted", busy = false, title, children }: { tone?: "muted" | "running" | "failed" | "warning"; busy?: boolean; title?: string; children: ReactNode }) {
  return <span title={title} className={cn(
    "inline-flex items-center gap-1.5 whitespace-nowrap text-xs",
    tone === "failed" ? "text-red-600 dark:text-red-400"
      : tone === "warning" ? "text-orange-700 dark:text-orange-300"
      : tone === "running" ? "text-green-700 dark:text-green-400"
      : "text-slate-500",
  )}>
    {busy ? <CircleNotchIcon className="size-3.5 motion-safe:animate-spin" /> : tone === "running" && <span className="size-1.5 rounded-full bg-green-600 dark:bg-green-400" />}
    {children}
  </span>
}

export function modelRowAction(
  view: OwnedModel,
  model: LocalModel,
  { loadPending, assessPending = false, onLoad, onAssess, onStop, onCancel, onRetryInstall }: {
    readonly loadPending: boolean
    readonly assessPending?: boolean
    readonly onLoad: () => void
    readonly onAssess?: () => void
    readonly onStop: () => void
    readonly onCancel: () => void
    readonly onRetryInstall: () => void
  },
): ReactNode {
  const state = model.acquisitionState
  const stop = <Button size="sm" variant="outline" onClick={onStop}><StopIcon />Stop</Button>
  const forceLoad = PORTABLE_CLI_UI && !view.quant.fits && !view.needsMeasure
  const load = <Button
    size="sm"
    variant="outline"
    onClick={onLoad}
    title={forceLoad
      ? "Measure says this may not fit. Load anyway with the chosen context."
      : view.firstLoadSetup
        ? "First load measures hardware and compiles kernels once for this machine, then loads the model."
        : undefined}
  ><PlayIcon />{forceLoad ? "Force load" : "Load"}</Button>
  const measure = onAssess
    ? <Button
      size="sm"
      variant="outline"
      onClick={onAssess}
      title="Checks whether this model fits. Hardware measurement and kernel compile run on the first Load."
    >Measure</Button>
    : null
  const needsMeasure = PORTABLE_CLI_UI && model.servingState._tag !== "Assessed"
  if (state._tag === "Installing" || state._tag === "Updating") {
    const { text, fraction } = transferLabel(state.progress)
    return <span className="flex items-center gap-2">
      <span className="flex w-28 flex-col items-end gap-1">
        <span className="text-xs tabular-nums text-slate-500">{text}</span>
        <span className="h-1 w-full overflow-hidden rounded-full bg-slate-150 dark:bg-slate-750">{fraction !== null && <span className="block h-full bg-blue-600 dark:bg-blue-400" style={{ width: `${fraction * 100}%` }} />}</span>
      </span>
      <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
    </span>
  }
  if (state._tag === "Optimizing") return <Status busy>Optimizing…</Status>
  const residency = residencyOf(model)
  switch (residency?._tag) {
    case "Requested": return <span className="flex items-center gap-2"><Status busy>Loading…</Status>{stop}</span>
    case "Loading": {
      // queued = standing-figure / admission wait (not weight progress) — never show "Loading 0%".
      const label = residency.stage === "queued"
        ? "Waiting for hardware…"
        : residency.stage === "preparing" || residency.stage === "initializing" || residency.stage === "finalizing"
          ? "Loading…"
          : `Loading ${Math.round(residency.fraction * 100)}%`
      return <span className="flex items-center gap-2"><Status busy title={residency.stage}>{label}</Status>{stop}</span>
    }
    case "Ready": {
      const gpuCount = residency.devices?.length ?? residency.mesh?.gpuCount ?? 1
      return <span className="flex items-center gap-2">
        <Status tone="running">Running</Status>
        {gpuCount > 1 && <Badge>{gpuCount} GPUs</Badge>}
        {stop}
      </span>
    }
    case "Stopping": return <Status busy>Stopping…</Status>
  }
  if (state._tag === "InstallFailed" || state._tag === "UpdateFailed") {
    return <span className="flex items-center gap-2">
      <Status tone="failed" title={modelDownloadFailureMessage(state.failure)}>Download failed</Status>
      <Button size="sm" variant="outline" onClick={onRetryInstall}>Retry</Button>
    </span>
  }
  if (view.unsupported !== null) {
    return <Status>
      Not supported
      <ActionTooltip
        label={view.unsupported}
        trigger={<button type="button" aria-label={view.unsupported} className="inline-flex rounded-sm text-slate-400 hover:text-slate-600 focus-visible:outline-2 focus-visible:outline-blue-500 dark:text-slate-500 dark:hover:text-slate-300"><InfoIcon aria-hidden="true" className="size-3.5" /></button>}
      />
    </Status>
  }
  if (state._tag === "Unavailable") return <Status tone="failed" title={state.failure.message}>Files unavailable</Status>
  if (view.assessmentFailure !== null) {
    if (PORTABLE_CLI_UI) {
      return <span className="flex items-center gap-2">
        <Status tone="warning" title={view.assessmentFailure}>Assessment failed</Status>
        {assessPending ? <Status busy>Measuring…</Status> : measure}
      </span>
    }
    return <Status tone="failed">
      Assessment failed
      <ActionTooltip
        label={view.assessmentFailure}
        trigger={<button type="button" aria-label={view.assessmentFailure} className="inline-flex rounded-sm text-red-500 hover:text-red-700 focus-visible:outline-2 focus-visible:outline-blue-500 dark:text-red-400 dark:hover:text-red-300"><InfoIcon aria-hidden="true" className="size-3.5" /></button>}
      />
    </Status>
  }
  // Portable: a Measure again from … replaces the row action while the request is in flight.
  if (PORTABLE_CLI_UI && assessPending) {
    return <Status busy title="Measuring this model — progress also prints in the serve console">Measuring…</Status>
  }
  // Portable: unassessed models must Measure before Load (idle Assessing is not a fit verdict).
  if (needsMeasure) {
    return <span className="flex items-center gap-2">
      <Status tone="warning" title="Run Measure before Load">Click Measure</Status>
      {measure}
    </span>
  }
  if (!view.quant.fits) {
    if (PORTABLE_CLI_UI) {
      // After Measure, DoesNotFit still allows Force load; re-measure lives in the … menu.
      return <span className="flex items-center gap-2">
        <Status tone="warning" title={fitLabel(view.quant)}>{fitLabel(view.quant)}</Status>
        {loadPending ? <Status busy>Loading…</Status> : load}
      </span>
    }
    return <Status busy={view.quant.measuring}>{fitLabel(view.quant)}</Status>
  }
  if (loadPending) return <Status busy>Loading…</Status>
  if (residency?._tag === "Failed" || view.failure !== null) {
    const label = view.failure?.label ?? (residency?._tag === "Failed" ? modelFailureLabel(residency.failure) : "Couldn’t load")
    return <span className="flex items-center gap-2"><Status tone={view.failure?.severity === "info" ? "muted" : "failed"} title={view.failure?.summary}>{label}</Status>{!PORTABLE_CLI_UI && view.quant.measuring ? <Status busy>{fitLabel(view.quant)}</Status> : load}</span>
  }
  // Desktop: standing hardware measurements block Load (409 prices_pending).
  // Portable: Measure already finished → Load; memory/VRAM changes reset assessment → Measure.
  if (view.quant.measuring && !PORTABLE_CLI_UI) {
    return <Status busy>{fitLabel(view.quant)}</Status>
  }
  return load
}

/**
 * What finds a model's other quants on Hugging Face: its repository's name without owner or `-GGUF`, else its name,
 * led by the repository it came from.
 */
const quantSearch = (view: OwnedModel): { readonly query: string; readonly first: string | null } => {
  const repository = view.quant.repository?.split("/").pop()?.replace(/[-_.]?gguf$/i, "")
  return { query: repository && repository.length > 0 ? repository : view.name, first: view.quant.repository }
}

/**
 * The user's visible models (`list`), or `empty` while none is visible, then those hidden and the files that can't run
 * yet, so unhiding a model brings the list back in the empty state's place.
 */
export function OwnedModels({ list, empty, hidden, unrunnable, onUnhide, onDeleteHidden, hiddenDefaultOpen = false }: {
  list: ReactNode | null
  empty: ReactNode
  hidden: readonly OwnedModel[]
  unrunnable: readonly UnrunnableFile[]
  onUnhide: (model: OwnedModel) => void
  onDeleteHidden?: (model: OwnedModel) => void
  hiddenDefaultOpen?: boolean
}) {
  return <TooltipProvider>
    {list ?? empty}
    <Hidden models={hidden} onUnhide={onUnhide} onDelete={onDeleteHidden} defaultOpen={hiddenDefaultOpen} />
    <Unrunnable files={unrunnable} />
  </TooltipProvider>
}

/** Models: the user's models, or a calm empty prompt with direct paths to Explore or Model folders. */
export function ModelsScreen({ onExplore, onOpenFolders, empty }: {
  onExplore: (search: { readonly query: string; readonly first: string | null }) => void
  onOpenFolders?: () => void
  empty?: ReactNode
}) {
  const models = useLocalModels()
  const hardware = useLocalInferenceHardware()
  const mutations = useLocalModelMutations()
  const commandStatuses = useLocalModelCommandStatuses()
  const [pendingHidden, setPendingHidden] = useState<ReadonlySet<string>>(new Set())
  const [deleted, setDeleted] = useState<ReadonlySet<string>>(new Set())
  const [picking, setPicking] = useState<OwnedModel | null>(null)
  const [pickingContext, setPickingContext] = useState<OwnedModel | null>(null)
  const [pickingProjector, setPickingProjector] = useState<OwnedModel | null>(null)
  const [pickingTemplate, setPickingTemplate] = useState<OwnedModel | null>(null)
  const navigate = useNavigate()
  const setChatSettingsTarget = useAtomSet(chatSettingsTarget)
  // The models chat can use, the same list Settings → Chat offers, by local model id: only these get a settings shortcut.
  const chat = useChatModels()
  const chatModels = new Set(chat.models.flatMap(model => { const found = chat.localFor(model.id); return found ? [String(found.modelId)] : [] }))
  if (Result.isFailure(models)) return <ErrorNotice title="Couldn’t load your models" description="Model information is unavailable. Check the service in Settings." />
  if (!Result.isSuccess(models) || !Result.isSuccess(hardware)) return <ModelsSkeleton />
  const memory = deriveHardwareRoles(hardware.value).servingMemory
  const onComputer = models.value.models.filter(model => !deleted.has(model.modelId) && !pendingHidden.has(model.modelId) && (Option.isSome(model.origin) || model.acquisitionState._tag !== "NotInstalled"))
  const hiddenSource = models.value.hidden.filter(model => !deleted.has(model.modelId))
  const byId = new Map<string, LocalModel>([...onComputer, ...hiddenSource].map(model => [model.modelId, model]))
  const owned = onComputer.map(model => ownedModel(model, memory, commandStatuses.get(model.modelId)))
  const hidden = hiddenSource.map(model => ownedModel(model, memory))
  const action = (view: OwnedModel) => {
    const model = byId.get(view.modelId)
    if (!model) return null
    return modelRowAction(view, model, {
      loadPending: commandStatuses.get(model.modelId)?.pendingOperations.includes("load") ?? false,
      assessPending: commandStatuses.get(model.modelId)?.pendingOperations.includes("assess") ?? false,
      onLoad: () => mutations.load(model.modelId),
      onAssess: () => mutations.assess(model.modelId),
      onStop: () => mutations.stop(),
      onCancel: () => mutations.cancel(model.modelId),
      onRetryInstall: () => mutations.install(model.modelId),
    })
  }
  const hide = (view: OwnedModel) => {
    const model = byId.get(view.modelId)
    if (!model) return
    mutations.hide(model.modelId)
    setPendingHidden(current => new Set([...current, view.modelId]))
  }
  const remove = (view: OwnedModel) => {
    const model = byId.get(view.modelId)
    if (!model) return
    if (Option.exists(model.origin, origin => origin._tag === "Found")) {
      mutations.hide(model.modelId)
      setPendingHidden(current => new Set([...current, view.modelId]))
    } else {
      mutations.remove(model.modelId)
      setDeleted(current => new Set([...current, view.modelId]))
    }
  }
  const unhide = (view: OwnedModel) => {
    const model = models.value.hidden.find(hiddenModel => hiddenModel.modelId === view.modelId)
    if (!model) return
    mutations.unhide(model.modelId)
    setPendingHidden(current => new Set([...current].filter(modelId => modelId !== view.modelId)))
  }
  const choosing = picking === null ? undefined : byId.get(picking.modelId)
  const choosingContext = pickingContext === null ? undefined : byId.get(pickingContext.modelId)
  const choosingProjector = pickingProjector === null ? undefined : byId.get(pickingProjector.modelId)
  const choosingTemplate = pickingTemplate === null ? undefined : byId.get(pickingTemplate.modelId)
  const defaultEmpty = (
    <div className={cn(cardClass, "flex flex-col items-center gap-3 px-6 py-12 text-center")}>
      <span className="flex size-10 items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800">
        {PORTABLE_STRIP_EXPLORE
          ? <FolderOpenIcon className="size-6 text-slate-500" />
          : <HuggingFaceLogo className="size-6" />}
      </span>
      <div className="space-y-1">
        <p className="text-sm font-medium text-slate-900 dark:text-slate-100">No models on this computer yet</p>
        <p className="text-xs text-slate-500">
          {PORTABLE_STRIP_EXPLORE
            ? "Point Magnitude at a local GGUF folder to get started"
            : "Download a Magnitude Pick, search Hugging Face, or point to an existing GGUF folder"}
        </p>
      </div>
      <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
        {!PORTABLE_STRIP_EXPLORE && (
          <Button size="sm" onClick={() => onExplore({ query: "", first: null })}>
            Explore models
            <ArrowRightIcon aria-hidden="true" />
          </Button>
        )}
        {onOpenFolders && (
          <Button size="sm" variant={PORTABLE_STRIP_EXPLORE ? "default" : "outline"} onClick={onOpenFolders}>
            <FolderOpenIcon aria-hidden="true" />
            Model folders
          </Button>
        )}
      </div>
    </div>
  )
  return <div>
    <OwnedModels list={owned.length === 0 ? null : <YourModels models={owned} action={action}
        onExploreQuants={view => onExplore(quantSearch(view))} onHide={hide} onRemove={remove} onDrafter={setPicking}
        onAssess={view => {
          const model = byId.get(view.modelId)
          if (model) mutations.assess(model.modelId)
        }}
        onDrafterEnabled={(view, enabled) => {
          const model = byId.get(view.modelId)
          if (!model) return
          if (!enabled) {
            mutations.setDrafter(model.modelId, { _tag: "None" })
            return
          }
          // Prefer restoring a still-attached local/built-in drafter; otherwise Auto.
          mutations.setDrafter(
            model.modelId,
            Option.match(model.drafter, {
              onNone: () => ({ _tag: "Auto" as const }),
              onSome: (drafter) => ({ _tag: "Reference" as const, reference: drafter.reference }),
            }),
          )
        }}
        onChatSettings={view => { setChatSettingsTarget(view.modelId); navigate("settings") }}
        hasChatSettings={view => chatModels.has(view.modelId)}
        onContext={setPickingContext}
        onOpenFolders={onOpenFolders}
        onQuickContext={(view, tokens) => {
          const model = byId.get(view.modelId)
          if (model) mutations.setContext(model.modelId, { _tag: "Fixed", tokens })
        }}
        onProjector={(view, load) => {
          const model = byId.get(view.modelId)
          if (!model) return
          if (!load) {
            mutations.setProjector(model.modelId, { _tag: "None" })
            return
          }
          mutations.setProjector(
            model.modelId,
            model.projectorChoice._tag === "Path" ? model.projectorChoice : { _tag: "Auto" },
          )
        }}
        onProjectorChange={setPickingProjector}
        onChatTemplate={(view, use) => {
          const model = byId.get(view.modelId)
          if (!model) return
          if (!use) {
            mutations.setChatTemplate(model.modelId, { _tag: "Off" })
            return
          }
          mutations.setChatTemplate(
            model.modelId,
            model.chatTemplateChoice._tag === "Path" ? model.chatTemplateChoice : { _tag: "Model" },
          )
        }}
        onChatTemplateChange={setPickingTemplate}
        onThinking={(view, enabled) => {
          const model = byId.get(view.modelId)
          if (model) {
            mutations.setReasoningDefault(
              model.modelId,
              enabled ? { _tag: "Model" } : { _tag: "Off" },
              model.thinkingBudgetTokens,
            )
          }
        }} />}
      empty={empty ?? defaultEmpty}
      hidden={hidden}
      unrunnable={models.value.unsupported.map(unrunnableFile)}
      onUnhide={unhide}
      onDeleteHidden={remove} />
    {owned.length > 0 && !PORTABLE_STRIP_EXPLORE && <ExploreKickoutCard onExplore={() => onExplore({ query: "", first: null })} />}
    {picking && choosing && <DrafterDialog model={choosing} bits={picking.quant.bits} onClose={() => setPicking(null)}
      onChoose={choice => mutations.setDrafter(choosing.modelId, choice)} />}
    {pickingContext && choosingContext && <LiveContextDialog model={choosingContext} bits={pickingContext.quant.bits} memory={memory}
      onClose={() => setPickingContext(null)} onChoose={choice => mutations.setContext(choosingContext.modelId, choice)} />}
    {pickingProjector && choosingProjector && <FilePathPicker
      open
      onOpenChange={open => { if (!open) setPickingProjector(null) }}
      initialDirectory={Option.fromNullable(pickingProjector.location)}
      initialPath={choosingProjector.projectorChoice._tag === "Path" ? choosingProjector.projectorChoice.path : Option.getOrNull(choosingProjector.projectorPath)}
      title="Choose multimodal projector"
      description="Pick an mmproj GGUF beside the model, or paste an absolute path."
      filter={mmprojFilter}
      onChoose={path => {
        mutations.setProjector(choosingProjector.modelId, { _tag: "Path", path })
        setPickingProjector(null)
      }}
    />}
    {pickingTemplate && choosingTemplate && <FilePathPicker
      open
      onOpenChange={open => { if (!open) setPickingTemplate(null) }}
      initialDirectory={Option.fromNullable(pickingTemplate.location)}
      initialPath={choosingTemplate.chatTemplateChoice._tag === "Path" ? choosingTemplate.chatTemplateChoice.path : Option.getOrNull(choosingTemplate.chatTemplatePath)}
      title="Choose chat template"
      description="Pick a .jinja or .txt template beside the model, or paste an absolute path."
      filter={chatTemplateFilter}
      onChoose={path => {
        mutations.setChatTemplate(choosingTemplate.modelId, { _tag: "Path", path })
        setPickingTemplate(null)
      }}
    />}
  </div>
}
