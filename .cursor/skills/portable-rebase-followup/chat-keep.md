# Portable Chat keep list

Authoritative protocol: [`packages/acn/docs/chat-sessions.md`](../../../packages/acn/docs/chat-sessions.md). This list is the post-rebase checklist for the Chat that currently ships. Official Agent V1 / Session is out of scope.

## Protocol and storage

- Append-only session log folded into a message tree. Watchers and generation see only the active path.
- Absent `parent` attaches to the current tip. Never decode a missing parent as root.
- Legacy `replaces` stays hidden. New retries write sibling `response_started` with `parent` and no `replaces`.
- Edit creates a sibling `message_sent` under the same parent plus a new `response_started`. The new path is what generation uses.
- Retry creates a sibling response under the answered user message.
- Select writes `branch_selected`. Fork copies a linear prefix into a new session and leaves the source unchanged.
- Watch path shortening sends `length`; `applyChatUpdate` slices the client transcript.
- `chatStoreVersion` stays compatible with existing `chats.sqlite` files. Bump only with a real event or schema change.
- Busy path rejects edit, retry, select, send and fork with `ChatBusy`. Stop ends the running response.
- Rename, remove, list, attachments and per-model defaults stay on the portable Chat RPCs.

Restore these paths if Git replaced or deleted them: `packages/acn-protocol/src/schemas/session-event.ts`, `packages/acn-protocol/src/boundary/chat.ts`, `packages/acn/src/chat/`, `packages/storage/src/chat/`, `packages/client-common/src/chat/`.

## Browser Chat

- Sidebar: paged list, in-progress mark, rename, delete.
- New chat prefers the loaded chat-capable model, else the first servable model.
- Picker: loaded models first; display name plus GGUF / file name; search matches both.
- Transcript: copy, timestamps, Edit, Retry, Fork. When `message.branch` is present, the pager shows carets and `{index+1}/{siblings.length}`. Actions reveal on hover or focus via `.chat-message-actions`.
- Composer: Stop while running; thinking and per-model defaults in chat settings; attachments; paste limits; context gauge.
- Markdown / KaTeX / Mermaid on assistant replies.
- S–XXL font size in composer settings and Settings → General. Metrics in `appearance-store.ts`. User bubbles and the edit box use `chat-user-text`. Transcript CSS reads `--chat-font-size`, `--chat-line-height` and `--chat-code-font-size`. Thinking is `0.95` of the body size. Later official CSS may restyle chrome; it must not pin transcript `font-size` / `line-height`, `clamp(...)` or a short-window line-height over those variables.
- Content width uses `--chat-content-max-width`. `-1` is full available width. Browser-stored, not `config.backup.json`.

## Checks

- ACN / storage: `bun --bun vitest` on the affected Chat tests.
- Web: `chat.test.tsx` (pager `1/2`), `chat-loading.test.tsx` (loaded-model new chat and post-edit pager).
- After a `tailwind.css` or Chat UI merge, grep for later transcript `font-size` / `line-height` overrides before calling font size kept.
