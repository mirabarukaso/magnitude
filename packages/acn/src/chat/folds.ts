import { Array as Arr, DateTime, HashMap, HashSet, Option, Schema } from "effect"
import { Projection } from "@magnitudedev/event-engine"
import {
  appendOutput,
  type BranchParent,
  type ChatAssistantMessage,
  type ChatMessage,
  type ChatUserMessage,
  LiveResponse,
  MessageId,
  type MessageBranch,
  type ResponseEnded,
} from "@magnitudedev/acn-protocol"
import { ChatEngine, ResponseActivity } from "./engine"

// A session's folds (packages/acn/docs/chat-sessions.md §Tree): pure and synchronous, each over its
// own state. None is stored: each is what the session's log replays to.

/** What an ID the session used names: a user message, a response, or a branch selection. */
export const SeenId = Schema.Union(
  Schema.TaggedStruct("message", {}),
  Schema.TaggedStruct("response", { message: MessageId }),
  Schema.TaggedStruct("selection", {}),
)
export type SeenId = typeof SeenId.Type

export const SeenState = Schema.Struct({
  ids: Schema.HashMap({ key: MessageId, value: SeenId }),
  /** The latest user message appended, which an absent-parent response answers. */
  latest: Schema.Option(MessageId),
})
export type SeenState = typeof SeenState.Type

/**
 * Every message, response, and selection ID the session has used, with what it names, so a replayed
 * command finds its own effect.
 */
export const Seen = ChatEngine.Projection.singleton({
  name: "Seen",
  state: SeenState,
  initial: { ids: HashMap.empty(), latest: Option.none() } as SeenState,
  handlers: (on) => [
    on.event("message_sent", ({ event, state }) => Projection.set<SeenState>({
      ids: HashMap.set(state.ids, event.messageId, { _tag: "message" }),
      latest: Option.some(event.messageId),
    })),
    on.event("response_started", ({ event, state }) => {
      const message = Option.match(event.parent, {
        onSome: (parent) => parent._tag === "message" ? Option.some(parent.id) : state.latest,
        onNone: () => Option.match(event.replaces, {
          onSome: (replaced) => Option.flatMap(HashMap.get(state.ids, replaced), (used) =>
            used._tag === "response" ? Option.some(used.message) : Option.none()),
          onNone: () => state.latest,
        }),
      })
      return Option.match(message, {
        onNone: () => Projection.keep,
        onSome: (answered) => Projection.set<SeenState>({
          ...state,
          ids: HashMap.set(state.ids, event.responseId, { _tag: "response", message: answered }),
        }),
      })
    }),
    on.event("branch_selected", ({ event, state }) =>
      Projection.set<SeenState>({
        ...state,
        ids: HashMap.set(state.ids, event.selectionId, { _tag: "selection" }),
      })),
  ],
})

/** A node in the session message tree: its payload and parent link. */
export interface ChatNode {
  readonly parent: Option.Option<MessageId>
  readonly message: ChatMessage
}

/**
 * The session's message tree. Watchers and generation see only `activeTranscript(tree)`.
 */
export interface ChatTree {
  readonly nodes: HashMap.HashMap<MessageId, ChatNode>
  readonly children: HashMap.HashMap<MessageId, ReadonlyArray<MessageId>>
  readonly roots: ReadonlyArray<MessageId>
  readonly current: Option.Option<MessageId>
  readonly superseded: HashSet.HashSet<MessageId>
}

export const emptyTree: ChatTree = {
  nodes: HashMap.empty(),
  children: HashMap.empty(),
  roots: [],
  current: Option.none(),
  superseded: HashSet.empty(),
}

const ChatTreeSchema = Schema.declare(
  (input: unknown): input is ChatTree =>
    typeof input === "object" && input !== null && "nodes" in input && "current" in input,
)

/** Whether a message is this response. */
export const isResponse = (responseId: MessageId) => (message: ChatMessage): message is ChatAssistantMessage =>
  message._tag === "assistant" && message.id === responseId

/** A response as its end leaves it. */
export const withEnd = (message: ChatAssistantMessage, event: ResponseEnded): ChatAssistantMessage => ({
  ...message,
  end: Option.some({
    time: event.time,
    outcome: event.outcome,
    usage: event.usage,
    timings: event.timings,
  }),
})

const siblingsOf = (tree: ChatTree, id: MessageId): ReadonlyArray<MessageId> => {
  const node = HashMap.get(tree.nodes, id)
  if (Option.isNone(node)) return []
  return Option.match(node.value.parent, {
    onNone: () => tree.roots,
    onSome: (parent) => HashMap.get(tree.children, parent).pipe(Option.getOrElse(() => [])),
  })
}

const withBranch = (message: ChatMessage, siblings: ReadonlyArray<MessageId>): ChatMessage => {
  if (siblings.length <= 1) {
    return Option.isSome(message.branch) ? { ...message, branch: Option.none() } : message
  }
  const index = siblings.indexOf(message.id)
  if (index < 0) return message
  const branch: MessageBranch = { index, siblings: siblings as Arr.NonEmptyReadonlyArray<MessageId> }
  return Option.exists(message.branch, (existing) => existing.index === branch.index && existing.siblings === siblings)
    ? message
    : { ...message, branch: Option.some(branch) }
}

/** Latest leaf under `nodeId` (last child recursively), or `nodeId` when it has no children. */
export const leafOf = (tree: ChatTree, nodeId: MessageId): MessageId => {
  let id = nodeId
  for (;;) {
    const kids = HashMap.get(tree.children, id).pipe(Option.getOrElse(() => [] as ReadonlyArray<MessageId>))
    const next = kids.at(-1)
    if (next === undefined) return id
    id = next
  }
}

/**
 * The active path from root through `current`, with `branch` filled when a node has siblings.
 * This is what watch, generation, and commands that reason about the visible transcript use.
 */
export const activeTranscript = (tree: ChatTree): ReadonlyArray<ChatMessage> => {
  if (Option.isNone(tree.current)) return []
  const path: MessageId[] = []
  let id: Option.Option<MessageId> = tree.current
  while (Option.isSome(id)) {
    path.push(id.value)
    id = HashMap.get(tree.nodes, id.value).pipe(Option.flatMap((node) => node.parent))
  }
  path.reverse()
  return path.flatMap((messageId) => {
    const node = HashMap.get(tree.nodes, messageId)
    if (Option.isNone(node)) return []
    return [withBranch(node.value.message, siblingsOf(tree, messageId))]
  })
}

const removeChild = (
  children: HashMap.HashMap<MessageId, ReadonlyArray<MessageId>>,
  parent: MessageId,
  child: MessageId,
): HashMap.HashMap<MessageId, ReadonlyArray<MessageId>> => {
  const list = HashMap.get(children, parent).pipe(Option.getOrElse(() => [] as ReadonlyArray<MessageId>))
  const next = list.filter((id) => id !== child)
  return next.length === 0 ? HashMap.remove(children, parent) : HashMap.set(children, parent, next)
}

const appendChild = (
  children: HashMap.HashMap<MessageId, ReadonlyArray<MessageId>>,
  parent: MessageId,
  child: MessageId,
): HashMap.HashMap<MessageId, ReadonlyArray<MessageId>> => {
  const list = HashMap.get(children, parent).pipe(Option.getOrElse(() => [] as ReadonlyArray<MessageId>))
  return HashMap.set(children, parent, Arr.append(list, child))
}

/** Resolve where a new node attaches given optional explicit parent and the current tip. */
const resolveParent = (
  tree: ChatTree,
  parent: Option.Option<BranchParent>,
): Option.Option<MessageId> =>
  Option.match(parent, {
    onNone: () => tree.current,
    onSome: (explicit) => explicit._tag === "root" ? Option.none() : Option.some(explicit.id),
  })

const insertNode = (
  tree: ChatTree,
  id: MessageId,
  parent: Option.Option<MessageId>,
  message: ChatMessage,
): ChatTree => {
  const nodes = HashMap.set(tree.nodes, id, { parent, message })
  if (Option.isNone(parent)) {
    return { ...tree, nodes, roots: Arr.append(tree.roots, id), current: Option.some(id) }
  }
  return {
    ...tree,
    nodes,
    children: appendChild(tree.children, parent.value, id),
    current: Option.some(id),
  }
}

const updateNodeMessage = (
  tree: ChatTree,
  responseId: MessageId,
  update: (message: ChatAssistantMessage) => ChatAssistantMessage,
): ChatTree | null => {
  const node = HashMap.get(tree.nodes, responseId)
  if (Option.isNone(node) || node.value.message._tag !== "assistant") return null
  return {
    ...tree,
    nodes: HashMap.set(tree.nodes, responseId, {
      ...node.value,
      message: update(node.value.message),
    }),
  }
}

/**
 * The session message tree. Its active path is every user message and response on the branch tip;
 * legacy `replaces` still hides the replaced response rather than keeping it as a sibling.
 */
export const Transcript = ChatEngine.Projection.singleton({
  name: "Transcript",
  state: ChatTreeSchema,
  initial: emptyTree,
  handlers: (on) => [
    on.event("message_sent", ({ event, state }) => {
      const message: ChatUserMessage = {
        _tag: "user",
        id: event.messageId,
        text: event.text,
        attachments: event.attachments,
        time: event.time,
        branch: Option.none(),
      }
      return Projection.set(insertNode(state, event.messageId, resolveParent(state, event.parent), message))
    }),
    on.event("response_started", ({ event, state }) => {
      const message: ChatAssistantMessage = {
        _tag: "assistant",
        id: event.responseId,
        model: event.model,
        reasoningEffort: event.reasoningEffort,
        settings: event.settings,
        started: event.time,
        content: [],
        end: Option.none(),
        branch: Option.none(),
      }
      // Legacy retry: hide the replaced response and take its parent slot.
      if (Option.isSome(event.replaces)) {
        const replacedId = event.replaces.value
        const replaced = HashMap.get(state.nodes, replacedId)
        if (Option.isNone(replaced)) return Projection.keep
        const parent = replaced.value.parent
        let next: ChatTree = {
          ...state,
          superseded: HashSet.add(state.superseded, replacedId),
          nodes: HashMap.remove(state.nodes, replacedId),
        }
        next = Option.match(parent, {
          onNone: () => ({ ...next, roots: next.roots.filter((id) => id !== replacedId) }),
          onSome: (parentId) => ({ ...next, children: removeChild(next.children, parentId, replacedId) }),
        })
        // Drop the replaced node from children maps where it was a parent (descendants stay orphaned
        // only if they existed — legacy retries never had siblings under them in linear logs).
        next = { ...next, children: HashMap.remove(next.children, replacedId) }
        return Projection.set(insertNode(next, event.responseId, parent, message))
      }
      return Projection.set(insertNode(state, event.responseId, resolveParent(state, event.parent), message))
    }),
    on.event("response_output", ({ event, state }) => {
      const next = updateNodeMessage(state, event.responseId, (message) => ({
        ...message,
        content: appendOutput(message.content, {
          _tag: event.part,
          text: event.deltas.join(""),
          time: { started: event.time, ended: DateTime.add(event.time, { millis: Arr.lastNonEmpty(event.at) }) },
        }),
      }))
      return next ? Projection.set(next) : Projection.keep
    }),
    on.event("response_ended", ({ event, state }) => {
      const next = updateNodeMessage(state, event.responseId, (message) => withEnd(message, event))
      return next ? Projection.set(next) : Projection.keep
    }),
    on.event("branch_selected", ({ event, state }) => {
      if (HashSet.has(state.superseded, event.nodeId)) return Projection.keep
      if (Option.isNone(HashMap.get(state.nodes, event.nodeId))) return Projection.keep
      return Projection.set({ ...state, current: Option.some(leafOf(state, event.nodeId)) })
    }),
  ],
})

const updateLive = (
  state: Option.Option<LiveResponse>,
  responseId: MessageId,
  update: (live: LiveResponse) => LiveResponse
) =>
  Option.match(Option.filter(state, (live) => live.id === responseId), {
    onNone: () => Projection.keep,
    onSome: (live) => Projection.set(Option.some(update(live))),
  })

/**
 * The running response's live state: its phase and latest timings, and the output streamed since
 * its last recorded group. Recording a group moves its output from here to the transcript in the
 * same settlement, and ending the response clears this in the settlement that records the end. A
 * watcher reads both in one step and receives each settlement as one update, which a client applies
 * in one step, so a client never shows output twice or misses any.
 */
export const Live = ChatEngine.Projection.singleton({
  name: "Live",
  state: Schema.Option(LiveResponse),
  initial: Option.none<LiveResponse>(),
  handlers: (on) => [
    on.event("response_started", ({ event }) =>
      Projection.set(Option.some<LiveResponse>({
        id: event.responseId,
        phase: Option.none(),
        usage: Option.none(),
        timings: Option.none(),
        pending: Option.none(),
      }))),
    on.ambient(ResponseActivity, ({ value: latest, state }) =>
      Option.match(latest, {
        onNone: () => Projection.keep,
        onSome: (value) => updateLive(state, value.responseId, (live) => {
        switch (value._tag) {
          case "phase":
            return { ...live, phase: Option.some(value.phase) }
          case "report":
            return { ...live, usage: Option.some(value.usage), timings: Option.some(value.timings) }
          case "output":
            return {
              ...live,
              pending: Option.some(Option.match(live.pending, {
                onNone: () => value.part,
                onSome: (open) => Arr.lastNonEmpty(appendOutput([open], value.part)),
              })),
            }
        }
      }),
      })),
    on.event("response_output", ({ event, state }) =>
      updateLive(state, event.responseId, (live) => ({ ...live, pending: Option.none() }))),
    on.event("response_ended", ({ event, state }) =>
      Option.exists(state, (live) => live.id === event.responseId) ? Projection.set(Option.none()) : Projection.keep),
  ],
})

/**
 * The last moment a running response was known to be alive (DESIGN A2): the later of its start and
 * the end of its last recorded output. Nothing but its output joins the log while it runs.
 */
export const lastObserved = (response: ChatAssistantMessage): DateTime.Utc =>
  Option.match(Arr.last(response.content), {
    onNone: () => response.started,
    onSome: (part) => DateTime.max(response.started, part.time.ended),
  })
