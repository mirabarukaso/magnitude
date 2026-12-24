# Persistent state and chat

[Module map](README.md) · [Config overwrite safety](../portable.md#config-overwrite-safety) · [Chat protocol](../../packages/acn/docs/chat-sessions.md)

## Overwrite recovery — PRESERVE

The package generator and runtime share a seed format. A change to either side needs a compatibility check on the other.

1. [Windows staging](../../scripts/portable-windows-stage.ps1) writes the seed. Compare its fields with `PORTABLE_CONFIG_SEED_KEYS` and `isPortableSeedConfig` in [config-backup.ts](../../packages/storage/src/config/config-backup.ts). A new unrecognized seed key can make a replacement look user-authored.
2. [Config storage](../../packages/storage/src/config/storage.ts) maintains `config.backup.json`. A seed overwrite can restore a complete, decodable backup. Never replace a complete user config with the seed or treat a seed as a complete backup.
3. `isPortablePackageUpgrade` distinguishes a changed or legacy version from a same-version extraction. Both can need restoration. [Server startup](../../packages/acn/src/server.ts) handles restoration before [refreshPortablePlannerCatalogIfPending](../../packages/acn/src/portable-catalog-refresh.ts). Despite its name, this function logs a hint and consumes the notice; it does not launch a tool.

**Check:** use [seed classification tests](../../packages/storage/src/config/config-backup.test.ts) and [storage tests](../../packages/storage/src/config/storage.test.ts). Check fresh seed, complete config, seed over backup, legacy backup and same-version re-extraction. The [staging stop condition](build.md#windows-staging-and-launch--preserve) protects build output; it must not block runtime recovery. Catalog drift is handled [in memory](inference.md#planner-bundle--override), independently of backup presence.

## Session tree — PRESERVE

The [session specification](../../packages/acn/docs/chat-sessions.md) owns event semantics. List changes to these paths separately from engine chat changes and from official Agent V1 / Session. Do not replay official Session, files or skills over the portable tree, even if Git merges cleanly or deletes the portable Chat paths.

- **Wire format:** `packages/acn-protocol/src/` — [session events](../../packages/acn-protocol/src/schemas/session-event.ts), [message schema](../../packages/acn-protocol/src/schemas/chat-message.ts), [chat schema](../../packages/acn-protocol/src/schemas/chat.ts) and [RPC boundary](../../packages/acn-protocol/src/boundary/chat.ts). A missing parent continues the current tip; it is not an explicit root.
- **Persistence:** `packages/storage/src/chat/` — [stored events](../../packages/storage/src/chat/stored-event.ts), [session records](../../packages/storage/src/chat/session-record.ts) and [store](../../packages/storage/src/chat/store-live.ts). Preserve replay of legacy `replaces` events and old stored versions.
- **Projection and commands:** `packages/acn/src/chat/` — [folds](../../packages/acn/src/chat/folds.ts), [commands](../../packages/acn/src/chat/commands.ts), [generation](../../packages/acn/src/chat/generation.ts) and [service](../../packages/acn/src/chat/service.ts). Edit and retry add siblings. Selection changes the active path for generation and watchers. Fork creates a separate session.
- **Client and UI:** `packages/client-common/src/chat/`, [chat operations](../../packages/client-common/src/operations/chat.ts), [chat screen](../../web/src/components/chat.tsx) and `web/src/components/chat/`. Preserve sidebar list / rename / delete, sibling navigation with the `<index/N>` pager, edit, retry, fork, attachments, stop, busy-state restrictions, and watch updates that shorten the active path.

**Check:** ACN and storage tests need `bun --bun vitest`. Select the affected tests from [event schemas](../../packages/acn-protocol/src/schemas/session-event.test.ts), [chat updates](../../packages/acn-protocol/src/schemas/chat.test.ts), [storage replay](../../packages/storage/src/chat/store.test.ts), [folds](../../packages/acn/src/chat/folds.test.ts) and [commands](../../packages/acn/src/chat/commands.test.ts). Verify old messages still replay, inactive siblings stay accessible, edit rebuilds the active path and generation history, and a fork does not alter its source. Web Chat tests: [chat.test.tsx](../../web/src/components/chat.test.tsx) and [chat-loading.test.tsx](../../web/src/components/chat-loading.test.tsx).

## Chat preferences — OVERRIDE

Review [app wiring](../../web/src/app.tsx), [appearance store](../../web/src/stores/appearance-store.ts), [transcript CSS](../../web/src/styles/tailwind.css) and [model picker](../../web/src/components/chat/model-picker.tsx) separately from protocol changes. Keep loaded-model preference for new chats, file names in the picker, adjustable width, S–XXL font size on user text, replies, thinking and code, the context gauge and thinking controls. Official later CSS may restyle Chat chrome; it must not override `--chat-font-size` / `--chat-line-height` / `--chat-code-font-size`, and user bubbles plus the edit box stay on `chat-user-text`. Take unrelated UI fixes when they preserve these behaviors.

**Check:** inspect [model picker](../../web/src/components/chat/model-picker.test.tsx), [chat UI tests](../../web/src/components/chat.test.tsx) and [chat loading tests](../../web/src/components/chat-loading.test.tsx) for the changed control. After any `tailwind.css` merge, confirm `.chat-prose` and `.chat-user-text` still read the appearance variables and that no later rule sets a fixed transcript `font-size`, `clamp(...)` or short-window line-height. Do not infer protocol compatibility from a successful render.
