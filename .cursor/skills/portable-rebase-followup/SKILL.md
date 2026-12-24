---
name: portable-rebase-followup
description: >-
  After a Magnitude portable rebase from official main, strips unrelated official
  surfaces, takes core inference and shared-runtime upgrades, restores portable
  gates, and verifies the full lightweight Chat contract. Use when rebasing
  portable, resolving upgrade conflicts, finishing a portable upgrade, or
  checking that Chat still works after a rebase.
---

# Portable rebase follow-up

Use this skill after official `main` has been replayed onto a temporary portable branch, or when a finished rebase still needs strip, core-upgrade and Chat-keep verification. Judgment and replay stay in the playbooks; this skill is the post-rebase pass.

Do not push, tag, publish, refresh Hub, or touch `%USERPROFILE%\.magnitude`, `~/.magnitude`, `%LOCALAPPDATA%\Magnitude`, or a live installation. A local rebase does not authorize those steps.

## Read first

1. [Upgrade judgment](../../../docs/portable-upgrade-judge.md) — if the verdict is `defer`, stop. Do not invent a rebase.
2. [Upgrade playbook](../../../docs/portable-merge.md) — tiers A–D, overreach audit, strip checklist, smoke.
3. [Module map](../../../docs/portable-modules/README.md) — path-level REMOVE / DISABLE / OVERRIDE / PRESERVE / UPSTREAM.
4. [Chat sessions](../../../packages/acn/docs/chat-sessions.md) and [chat-keep.md](chat-keep.md) — portable Chat contract.

Start with a clean understanding of the saved portable tip, the new `main` tip, and whether replay has finished. If Git is still in a conflicted rebase, resolve by behavior using the playbook, then return here.

## Three jobs, in order

### 1. Strip unrelated surfaces

Incoming official `main` reintroduces product surfaces this fork does not ship. Git may restore them without a conflict.

Strip or re-gate:

- Desktop, NSIS, installer, CI, Changesets, Mintlify `docs/*.mdx`, Docker packaging
- Explore, Hugging Face Hub UI / login / pull, hosted updates, cloud catalogs and gateways
- Official Agent V1, Session RPC, files, skills, side panel, working folders
- Packages official `main` already deleted (`ai`, `providers`, `tracing`, `event-core`, `harness`, `skills`, `roles`, `scratchpad`, `shell-classifier`, `dom-extract`, `vcs`)

Use the README Removed / Disabled tables and the module-map REMOVE / DISABLE labels. Re-run the playbook overreach audit on the resolved tree, including clean merges and new files under previously deleted paths.

Stop and ask if a new surface is not in those tables.

### 2. Upgrade core, keep portable gates

Take official core work that portable still ships:

- Tier A: `inference/engine/**`, `inference/seismic/**`, kernels, model families, catalog/lock load path, service residency
- Tier B shared runtime portable still uses: CLI, ACN Models / Measure / Load, local discovery, `/inference/v1`, config, launcher

While taking those changes, restore portable overrides: Off / Path chat templates, Hub refuse, cache roots, offline planner bundle, Measure / Load advisory Context, Force load, `config.backup.json`.

Do not restore deleted packages to satisfy an import. Do not download product remotes to make the build or serve succeed.

### 3. Keep the full Chat contract

Portable Chat is the lightweight tree in `packages/acn/src/chat/`, `packages/storage/src/chat/` and `web/src/components/chat/`. Official Session / Agent is quarantine.

Read [chat-keep.md](chat-keep.md) and confirm every item. Git can delete or rewrite Chat paths on a clean merge. Restore the portable tree; a clean deletion is not a reason to adopt Agent V1.

Known rebase regressions to check even when tests are green:

- Missing `parent` must continue the current tip, never decode as root
- Edit must create a sibling user turn and rebuild the active path plus generation history
- Retry must create a sibling response; the pager shows `{index+1}/{N}`
- Path shortening must send watch `length`
- New chat prefers the loaded chat-capable model
- S–XXL font size must scale user text, replies, thinking and code; later official CSS must not override those variables

If a Chat behavior in the keep list is missing, restore it before calling the upgrade done.

## Verify

Cheapest checks that answer the question, in playbook order. ACN / storage: `bun --bun vitest`. Do not run hardware `mrig` unless a code change actually needs it and reading cannot answer.

Minimum Chat checks after any Chat, protocol, storage or CSS merge:

- `packages/acn/src/chat/folds.test.ts`
- sibling, edit-path and branch-selection cases in `packages/acn/src/chat/commands.test.ts`
- `web/src/components/chat.test.tsx` and `web/src/components/chat-loading.test.tsx`
- CSS: `.chat-prose` and `.chat-user-text` still read `--chat-font-size` / `--chat-line-height`; no later fixed `font-size`, `clamp(...)` or short-window line-height on transcript text

If the UI binary or browser is available on an isolated `MAGNITUDE_HOME`, confirm one new chat with a loaded model, Edit siblings, pager, font size and Fork. Do not use the live install.

## Report

Reply with:

- Strip: unrelated paths removed or re-gated, audit hits
- Core: inference / runtime upgrades kept, portable overrides restored
- Chat: keep-list result, restored paths, checks run and any not run
- Conflicts vs automatic merges
- Remaining product decisions

Do not move `portable` onto the candidate until the playbook verify and this pass both succeed and the old portable tip is unchanged.

## After Chat itself changes

If this upgrade intentionally changes Chat behavior, update `packages/acn/docs/chat-sessions.md`, `docs/portable-modules/state.md` and [chat-keep.md](chat-keep.md) in the same pass. The keep list must match the product that ships.
