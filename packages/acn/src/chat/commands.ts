import { DateTime, Effect, Either, HashMap, Option } from "effect"
import type { ProjectionReader, ProjectionReadError, Transaction } from "@magnitudedev/event-engine"
import {
  type BranchParent,
  type BranchSelected,
  type ChatAttachment,
  ChatBusy,
  type ChatEditPayload,
  type ChatMessage,
  type ChatMessagePayload,
  ChatNotFound,
  type ChatRetryPayload,
  type ChatSelectPayload,
  type ChatStopPayload,
  InvalidChatRequest,
  latestResponse,
  runningResponse,
  type MessageId,
  type MessageSent,
  type ResponseStarted,
  type SessionEvent,
} from "@magnitudedev/acn-protocol"
import { Seen, type SeenId, type SeenState, Transcript, activeTranscript, type ChatTree } from "./folds"
import { Generation } from "./generation"

// The chat commands (packages/acn/docs/chat-sessions.md §Commands), as transaction bodies: each reads
// settled state, decides, and emits in one step under the engine's acceptance lock. A rejection
// commits nothing, and a command that already took effect, replayed, does nothing.

type Decision<Rejection> = Transaction<SessionEvent, Either.Either<void, Rejection>>

const accept = (events: ReadonlyArray<SessionEvent>): Decision<never> => ({ events, result: Either.void })
const reject = <Rejection>(rejection: Rejection): Decision<Rejection> => ({ events: [], result: Either.left(rejection) })

/**
 * The state a command decides on: whether its session exists, and the session's settled folds. A
 * session exists once its log holds anything; a log begins with its first message, so it does
 * exactly when its tree holds a node.
 */
export interface States {
  readonly exists: boolean
  readonly seen: SeenState
  readonly tree: ChatTree
  readonly transcript: ReadonlyArray<ChatMessage>
}

/** A command's body, at the time it is decided. */
export type Command<Rejection> = (read: ProjectionReader) => Effect.Effect<Decision<Rejection>, ProjectionReadError>

/** Reads what commands decide on. */
export const states = (read: ProjectionReader): Effect.Effect<States, ProjectionReadError> =>
  Effect.map(Effect.all({ seen: read.get(Seen), tree: read.get(Transcript) }), ({ seen, tree }) => ({
    exists: Option.isSome(tree.current),
    seen,
    tree,
    transcript: activeTranscript(tree),
  }))

const decided = <Rejection>(decide: (states: States, time: DateTime.Utc) => Decision<Rejection>): Command<Rejection> =>
  (read) => Effect.map(Effect.all([states(read), DateTime.now]), ([current, time]) => decide(current, time))

const idsInUse = new InvalidChatRequest({ reason: "ids_in_use" })

/** What the session used this ID for, if it used it. */
const named = (states: States, id: MessageId): Option.Option<SeenId> => HashMap.get(states.seen.ids, id)

/** The message this ID's response answers, if it names a response. */
const answered = (states: States, id: MessageId): Option.Option<MessageId> =>
  Option.flatMap(named(states, id), (used) => used._tag === "response" ? Option.some(used.message) : Option.none())

/** A command's IDs: all unused, used by this very command, which is replayed, or used otherwise. */
type Use = "unused" | "replayed" | "in_use"

/** A send is replayed only when its response answers its message. */
const sendUse = (states: States, input: ChatMessagePayload): Use =>
  Option.contains(answered(states, input.responseId), input.messageId)
    ? "replayed"
    : Option.isNone(named(states, input.messageId)) && Option.isNone(named(states, input.responseId))
    ? "unused"
    : "in_use"

/**
 * A retry is replayed when its response answers the same user message as the assistant it stood
 * beside (`replaces` still names that assistant for the client payload).
 */
const retryUse = (states: States, input: ChatRetryPayload): Use =>
  Option.isNone(named(states, input.responseId))
    ? "unused"
    : Option.exists(Option.all([answered(states, input.responseId), answered(states, input.replaces)]), ([own, replaced]) => own === replaced)
    ? "replayed"
    : "in_use"

/** A start is replayed only when its message is the session's first and its response answers it. */
const startUse = (states: States, input: ChatMessagePayload): Use =>
  !states.exists
    ? "unused"
    : states.transcript[0]?.id === input.messageId && sendUse(states, input) === "replayed"
    ? "replayed"
    : "in_use"

/** An edit is replayed when its new message and response are already linked. */
const editUse = (states: States, input: ChatEditPayload): Use =>
  Option.contains(answered(states, input.responseId), input.messageId)
    ? "replayed"
    : Option.isNone(named(states, input.messageId)) && Option.isNone(named(states, input.responseId))
    ? "unused"
    : "in_use"

/** A select is replayed when its selection id was already recorded. */
const selectUse = (states: States, input: ChatSelectPayload): Use =>
  Option.exists(named(states, input.selectionId), (used) => used._tag === "selection")
    ? "replayed"
    : Option.isNone(named(states, input.selectionId))
    ? "unused"
    : "in_use"

const pathIndex = (transcript: ReadonlyArray<ChatMessage>, id: MessageId): number =>
  transcript.findIndex((message) => message.id === id)

const onPath = (transcript: ReadonlyArray<ChatMessage>, id: MessageId): boolean =>
  pathIndex(transcript, id) >= 0

const parentOfEdited = (tree: ChatTree, of: MessageId): Option.Option<BranchParent> => {
  const node = HashMap.get(tree.nodes, of)
  if (Option.isNone(node)) return Option.none()
  return Option.match(node.value.parent, {
    onNone: () => Option.some({ _tag: "root" as const }),
    onSome: (id) => Option.some({ _tag: "message" as const, id }),
  })
}

const messageSent = (
  input: { readonly messageId: MessageId; readonly text: string },
  attachments: ReadonlyArray<ChatAttachment>,
  time: DateTime.Utc,
  parent: Option.Option<BranchParent> = Option.none(),
): MessageSent => ({
  _tag: "message_sent",
  time,
  messageId: input.messageId,
  text: input.text,
  attachments,
  parent,
})

const responseStarted = (
  input: { readonly responseId: MessageId; readonly model: ResponseStarted["model"]; readonly reasoningEffort: ResponseStarted["reasoningEffort"]; readonly settings: ResponseStarted["settings"] },
  replaces: Option.Option<MessageId>,
  time: DateTime.Utc,
  parent: Option.Option<BranchParent> = Option.none(),
): ResponseStarted => ({
  _tag: "response_started",
  time,
  responseId: input.responseId,
  replaces,
  parent,
  model: input.model,
  reasoningEffort: input.reasoningEffort,
  settings: input.settings,
})

const branchSelected = (input: ChatSelectPayload, time: DateTime.Utc): BranchSelected => ({
  _tag: "branch_selected",
  time,
  selectionId: input.selectionId,
  nodeId: input.nodeId,
})

/** Whether a start already took effect, which makes model validation unnecessary. */
export const startReplayed = (input: ChatMessagePayload) => (states: States) => startUse(states, input) === "replayed"

/** Whether a send already took effect, which makes model validation unnecessary. */
export const sendReplayed = (input: ChatMessagePayload) => (states: States) => sendUse(states, input) === "replayed"

/** Whether a retry already took effect. */
export const retryReplayed = (input: ChatRetryPayload) => (states: States) => retryUse(states, input) === "replayed"

export const editReplayed = (input: ChatEditPayload) => (states: States) => editUse(states, input) === "replayed"

export const selectReplayed = (input: ChatSelectPayload) => (states: States) => selectUse(states, input) === "replayed"

/**
 * Starts a chat with its first message: its first events, whose commit creates the session's record.
 * Only a session that does not exist starts; one this start already started is left as it is.
 */
export const start = (
  input: ChatMessagePayload,
  attachments: ReadonlyArray<ChatAttachment> = [],
): Command<InvalidChatRequest> =>
  decided<InvalidChatRequest>((states, time) => {
    switch (startUse(states, input)) {
      case "replayed":
        return accept([])
      case "in_use":
        return reject(idsInUse)
      case "unused":
        return accept([messageSent(input, attachments, time), responseStarted(input, Option.none(), time)])
    }
  })

export const send = (
  input: ChatMessagePayload,
  attachments: ReadonlyArray<ChatAttachment> = [],
): Command<ChatNotFound | ChatBusy | InvalidChatRequest> =>
  decided<ChatNotFound | ChatBusy | InvalidChatRequest>((states, time) => {
    if (!states.exists) return reject(new ChatNotFound({ chatId: input.chatId }))
    switch (sendUse(states, input)) {
      case "replayed":
        return accept([])
      case "in_use":
        return reject(idsInUse)
      case "unused":
        return Option.isSome(runningResponse(states.transcript))
          ? reject(new ChatBusy({ chatId: input.chatId }))
          : accept([messageSent(input, attachments, time), responseStarted(input, Option.none(), time)])
    }
  })

/**
 * Regenerates an ended assistant on the active path as a sibling under the same user message.
 * `replaces` in the payload names that assistant for the client; new events do not store `replaces`.
 */
export const retry = (input: ChatRetryPayload): Command<ChatNotFound | ChatBusy | InvalidChatRequest> =>
  decided<ChatNotFound | ChatBusy | InvalidChatRequest>((states, time) => {
    if (!states.exists) return reject(new ChatNotFound({ chatId: input.chatId }))
    switch (retryUse(states, input)) {
      case "replayed":
        return accept([])
      case "in_use":
        return reject(idsInUse)
      case "unused": {
        if (Option.isSome(runningResponse(states.transcript))) {
          return reject(new ChatBusy({ chatId: input.chatId }))
        }
        const target = states.transcript.find((message) => message.id === input.replaces)
        if (target === undefined) {
          // Legacy clients may still hit not_latest when the named response is off-path.
          return Option.exists(latestResponse(states.transcript), (latest) => latest.id === input.replaces)
            ? reject(new InvalidChatRequest({ reason: "not_assistant_message" }))
            : reject(new InvalidChatRequest({ reason: "not_on_path" }))
        }
        if (target._tag !== "assistant") {
          return reject(new InvalidChatRequest({ reason: "not_assistant_message" }))
        }
        if (Option.isNone(target.end)) {
          return reject(new ChatBusy({ chatId: input.chatId }))
        }
        const userId = answered(states, input.replaces)
        if (Option.isNone(userId)) {
          return reject(new InvalidChatRequest({ reason: "no_such_message" }))
        }
        return accept([
          responseStarted(input, Option.none(), time, Option.some({ _tag: "message", id: userId.value })),
        ])
      }
    }
  })

/**
 * Edits a user message on the active path: appends a sibling user message under the same parent,
 * then starts a new response to it.
 */
export const edit = (
  input: ChatEditPayload,
  attachments: ReadonlyArray<ChatAttachment> = [],
): Command<ChatNotFound | ChatBusy | InvalidChatRequest> =>
  decided<ChatNotFound | ChatBusy | InvalidChatRequest>((states, time) => {
    if (!states.exists) return reject(new ChatNotFound({ chatId: input.chatId }))
    switch (editUse(states, input)) {
      case "replayed":
        return accept([])
      case "in_use":
        return reject(idsInUse)
      case "unused": {
        if (Option.isSome(runningResponse(states.transcript))) {
          return reject(new ChatBusy({ chatId: input.chatId }))
        }
        const of = states.transcript.find((message) => message.id === input.of)
        if (of === undefined) {
          return Option.isNone(HashMap.get(states.tree.nodes, input.of))
            ? reject(new InvalidChatRequest({ reason: "no_such_message" }))
            : reject(new InvalidChatRequest({ reason: "not_on_path" }))
        }
        if (of._tag !== "user") {
          return reject(new InvalidChatRequest({ reason: "not_user_message" }))
        }
        const parent = parentOfEdited(states.tree, input.of)
        if (Option.isNone(parent)) {
          return reject(new InvalidChatRequest({ reason: "no_such_message" }))
        }
        return accept([
          messageSent(input, attachments, time, parent),
          responseStarted(input, Option.none(), time),
        ])
      }
    }
  })

/** Selects a node (leaf-walked) as the current branch tip. */
export const select = (input: ChatSelectPayload): Command<ChatNotFound | ChatBusy | InvalidChatRequest> =>
  decided<ChatNotFound | ChatBusy | InvalidChatRequest>((states, time) => {
    if (!states.exists) return reject(new ChatNotFound({ chatId: input.chatId }))
    switch (selectUse(states, input)) {
      case "replayed":
        return accept([])
      case "in_use":
        return reject(idsInUse)
      case "unused": {
        if (Option.isSome(runningResponse(states.transcript))) {
          return reject(new ChatBusy({ chatId: input.chatId }))
        }
        if (Option.isNone(HashMap.get(states.tree.nodes, input.nodeId))) {
          return reject(new InvalidChatRequest({ reason: "no_such_message" }))
        }
        return accept([branchSelected(input, time)])
      }
    }
  })

/**
 * Stops the named response only if it is the one running, in the same step that checks it, so a
 * stop can never reach a later response. Its generation records the end.
 */
export const stop = ({ chatId, responseId }: ChatStopPayload): Command<ChatNotFound | InvalidChatRequest> =>
  decided<ChatNotFound | InvalidChatRequest>((states) => {
    if (!states.exists) return reject(new ChatNotFound({ chatId }))
    if (Option.isNone(answered(states, responseId))) return reject(new InvalidChatRequest({ reason: "no_such_response" }))
    return Option.exists(runningResponse(states.transcript), (response) => response.id === responseId)
      ? { events: [], interrupts: [Generation], result: Either.void }
      : accept([])
  })

/** Whether `id` sits on the active path (for fork `through` validation in the service). */
export const messageOnPath = onPath
