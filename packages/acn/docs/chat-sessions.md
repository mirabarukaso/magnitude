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
| `ListChats` | Paged summaries, including `running` for the sidebar in-progress mark |
| `StartChat` / `SendChatMessage` | Absent parent; tip continuation. Start may carry the first attachments |
| `RetryChatResponse` | Anchor = ended assistant **on the active path**; emit sibling `response_started` with `parent` = that user message |
| `EditChatMessage` | Anchor user on path; sibling `message_sent` under same parent + new response; optional `retained` attachment ids. Generation must continue from the new active path |
| `SelectChatBranch` | Emit `branch_selected`; leaf-walk `nodeId` |
| `ForkChat` | Copy active path through `through` into new `forkId` as a **linear** event log (no parent / no `branch_selected`) + attachment rows; title `Fork of …` |
| `StopChatResponse` | End the running response; already-ended is a no-op |
| `RenameChat` / `RemoveChat` | Sidebar title change and delete. Rename fails if the expected current title is stale |
| `WatchChat` | Snapshot, then `changed` / `removed` |
| `ReadChatAttachment` | Stored image bytes or extracted document text |
| `ListChatModelDefaults` / `SaveChatModelDefaults` / `ClearChatModelDefaults` | Per-model Settings → Chat defaults (system prompt, sampling, stop, thinking) |

While a response is running on the path: edit, retry, select, send, and fork reject `ChatBusy`. Stop remains available.

## Watch

`ChatUpdate.changed` may include `length`. Clients apply message sets, then slice to `length` when present (`applyChatUpdate` in `packages/acn-protocol/src/schemas/chat.ts`). Path switches that shorten the transcript **must** send `length` or the client keeps the old tail.

`branch_selected` and `response_output` do not bump session `time.updated` (`cacheChange` in `packages/storage/src/chat/session-record.ts`).

## Storage

`chatStoreVersion` is **3**. Bump again for any new event type, event version, or column. v2 → v3 is an empty DDL upgrade so older builds refuse the file as `newer_version` instead of failing mid-log.

## `messageCount`

Cached count of tree nodes: every `message_sent`, every `response_started` **without** `replaces`. With siblings this can exceed the active path length.

## UI notes (not protocol)

Composer and transcript chrome live under `web/src/components/chat/` and do not alter the event model. After a rebase, this table is the keep list for the browser Chat, together with the protocol above.

| Surface | Behavior |
| --- | --- |
| Sidebar | Paged recent chats (30), in-progress mark, rename and delete. Opening a row selects that chat |
| New chat | Header **New chat** starts an empty draft |
| Branch pager / Edit / Retry / Fork | Same-chat siblings and fork-to-new-chat; see commands above. Pager renders carets plus `{index+1}/{siblings.length}` when `message.branch` is present |
| Message actions | Copy, timestamps, Edit, Fork, Retry and the pager sit in `.chat-message-actions` and reveal on hover or keyboard focus |
| Busy | While a response runs: Stop on the composer; Edit / Retry / Select / Send / Fork stay disabled |
| Overflow | When a turn outgrows context, **New chat** carryover copies that turn into a new draft and keeps this chat’s model |
| Attachments | Composer uploads plus stored image / document chips on user messages |
| Paste | Composer paste limits in `web/src/components/chat/paste.ts`; text that arrives with a picture is taken as text |
| Thinking level | One control: composer **chat settings** (system prompt / defaults). Not on the model picker or as a separate quick control. Chat request `reasoning_effort` overrides Models “Enable thinking by default” Off |
| Model picker | Loaded models first. Display name plus GGUF / primary **file name** under the row (truncated; full name on hover). Search matches name and file name |
| New chat model | Defaults to the model currently loaded on this machine when that model is chat-capable (`preferredChatModelId`); otherwise the first servable model |
| Context gauge | Ring beside the composer: used / remaining of the served context window. Click opens live turn stats and conversation totals (prompt / cached / output, prefill & decode speeds) |
| Markdown | `.chat-prose` + KaTeX (remark-math) + Mermaid blocks. Body, lists and quotes follow `--chat-font-size` / `--chat-line-height`. Headings keep their own sizes |
| Font size | Composer chat-settings popover (S–XXL) and Settings → General. Stored as `magnitude:chat-font-size`. Appearance store writes `--chat-font-size`, `--chat-line-height` and `--chat-code-font-size` on `:root` |
| Content width | Composer chat-settings + Settings → General: max width in px (`--chat-content-max-width`); `-1` = full available width. Stored as a browser preference, not in `config.backup.json` |
| Model-row Est. tok/s | Not protocol: ACN overlays observed decode from finished generations onto Fits performance (`packages/acn/src/observed-decode-speed.ts`), including after Measure left `Estimated` — see [portable.md](../../../docs/portable.md#models) |

### Font size (rebase hotspot)

S–XXL metrics live in `web/src/stores/appearance-store.ts`. Transcript rules live in `web/src/styles/tailwind.css`:

- User bubbles and the edit box use `.chat-user-text`, not Tailwind `text-sm leading-6`.
- Assistant body uses `.chat-prose` with `font-size: var(--chat-font-size)` and `line-height: var(--chat-line-height)`.
- Thinking uses `calc(var(--chat-font-size) * 0.95)` and inherits `--chat-line-height` from `.chat-prose`.
- Code uses `--chat-code-font-size`.
- Later official shell CSS may restyle color, letter-spacing, tables and chrome. It must not set a later `font-size` / `line-height` on `.chat-prose`, `.chat-user-text` or `.chat-hover-group > .whitespace-pre-wrap`, and must not reintroduce a viewport `clamp(...)` or a short-window line-height that overrides those variables.

Composer input chrome is separate from the transcript setting.
