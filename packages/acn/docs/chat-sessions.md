# Chat sessions

**Read this before changing chat protocol, folds, commands, watch diffs, or `chats.sqlite` format.**
On rebase or upstream upgrade conflicts, prefer this document and the tests under `packages/acn/src/chat/` and `packages/acn-protocol/src/schemas/` over official Agent V1 / Session. Judge incoming official `main` with [`docs/portable-upgrade-judge.md`](../../../docs/portable-upgrade-judge.md) before rebasing. This portable Chat tree is the product contract; do not replace it with Session RPC, files, skills or a side panel. External agents use `/inference/v1`.

## Model

Each chat is one append-only session log of `SessionEvent`s. The fold builds a **message tree**. Watchers and generation see only the **active path**: root → `current` leaf.

| Concept | Meaning |
| --- | --- |
| Node | A user `message_sent` or assistant `response_started` (plus its output/end) |
| Parent | Explicit `BranchParent`, or absent (= child of the then-current tip) |
| Current | Leaf selected by the latest non-superseded path tip / `branch_selected` |
| Sibling | Same parent (or both roots); UI shows `<index+1/N>` when N > 1 |
| Fork | **New session** copying a path prefix — not a tree edge |

## Events

See `packages/acn-protocol/src/schemas/session-event.ts`.

- `message_sent` (stored v3): optional `parent`
- `response_started` (stored v2): optional `parent`; optional legacy `replaces`
- `response_output` / `response_ended`: unchanged, keyed by `responseId`
- `branch_selected` (stored v1): `selectionId` + `nodeId` (client-generated ids; replay-safe)

### Parent rules (rebase hotspot)

- **Absent `parent`** means attach as child of the fold’s `current` tip (first message of an empty tree is a root).
- **Never** decode a missing parent as `{ type: "root" }`. That would turn every later linear message into another root.
- Explicit `{ type: "root" }` is only for a sibling of the first user message (edit of the root user turn).
- Explicit `{ type: "message", id }` attaches under that node.

### Legacy `replaces` (rebase hotspot)

- Old retries wrote `response_started` with `replaces` set and no sibling semantics.
- The fold still **hides** the replaced id (`superseded`, removed from children). Do **not** reinterpret old `replaces` as visible siblings — that would change existing chats.
- **New** regenerations write `parent` = answered user message and leave `replaces` absent (true siblings).

## Tree fold

`Transcript` projection state is `ChatTree` (`packages/acn/src/chat/folds.ts`). `activeTranscript(tree)` walks parents from `current` to the root and attaches `branch: { index, siblings }` only when a node has more than one sibling.

`Seen` tracks id occupancy (`message` | `response` | `selection`) for replay.

## Commands / RPC

`packages/acn-protocol/src/boundary/chat.ts`, `packages/acn/src/chat/commands.ts`, `packages/acn/src/chat/service.ts`.

| RPC | Behavior |
| --- | --- |
| `StartChat` / `SendChatMessage` | Absent parent; tip continuation |
| `RetryChatResponse` | Anchor = ended assistant **on the active path**; emit sibling `response_started` with `parent` = that user message |
| `EditChatMessage` | Anchor user on path; sibling `message_sent` under same parent + new response; optional `retained` attachment ids |
| `SelectChatBranch` | Emit `branch_selected`; leaf-walk `nodeId` |
| `ForkChat` | Copy active path through `through` into new `forkId` as a **linear** event log (no parent / no `branch_selected`) + attachment rows; title `Fork of …` |

While a response is running on the path: edit, retry, select, send, and fork reject `ChatBusy`.

## Watch

`ChatUpdate.changed` may include `length`. Clients apply message sets, then slice to `length` when present (`applyChatUpdate`). Path switches that shorten the transcript **must** send `length` or the client keeps the old tail.

`branch_selected` and `response_output` do not bump session `time.updated` (`cacheChange` in `packages/storage/src/chat/session-record.ts`).

## Storage

`chatStoreVersion` is **3**. Bump again for any new event type, event version, or column. v2 → v3 is an empty DDL upgrade so older builds refuse the file as `newer_version` instead of failing mid-log.

## `messageCount`

Cached count of tree nodes: every `message_sent`, every `response_started` **without** `replaces`. With siblings this can exceed the active path length.

## UI notes (not protocol)

Composer and transcript chrome live under `web/src/components/chat/` and do not alter the event model.

| Surface | Behavior |
| --- | --- |
| Branch pager / Edit / Retry / Fork | Same-chat siblings and fork-to-new-chat; see commands above |
| Thinking level | One control: composer **chat settings** (system prompt / defaults). Not on the model picker or as a separate quick control. Chat request `reasoning_effort` overrides Models “Enable thinking by default” Off |
| Model picker | Shows display name plus GGUF / primary **file name** under the row (truncated; full name on hover) so same-named models stay distinguishable |
| New chat model | Defaults to the model currently loaded on this machine; overflow “New chat” carryover keeps the chat’s model |
| Context gauge | Ring beside the composer: used / remaining of the served context window. Click opens live turn stats and conversation totals (prompt / cached / output, prefill & decode speeds) |
| Markdown | chat-prose + KaTeX (remark-math) + Mermaid blocks |
| Font size | Composer chat-settings popover (S–XXL) and Settings → General; CSS variables on the transcript |
| Content width | Composer chat-settings + Settings → General: max width in px (`--chat-content-max-width`); `-1` = full available width |
| Model-row Est. tok/s | Not protocol: ACN overlays observed decode from finished generations onto Fits performance (`packages/acn/src/observed-decode-speed.ts`), including after Measure left `Estimated` — see [portable.md](../../../docs/portable.md#models) |
