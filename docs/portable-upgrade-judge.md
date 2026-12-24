# Portable upgrade judgment

Use this document **after** fetching official `main` and **before** rebasing `portable`. Classify the incoming delta first. A rebase is expensive and reintroduces official surfaces that this fork strips; skip it when the incoming work cannot improve local inference or the shared runtime portable still ships.

Playbook: [portable-merge.md](./portable-merge.md). Product comparison: [README](../README.md#vs-main). Module map: [portable-modules/README.md](./portable-modules/README.md). After a rebase, the [follow-up skill](../.cursor/skills/portable-rebase-followup/SKILL.md) strips unrelated surfaces, takes core upgrades and keeps Chat.

## Current milestone

This is the alignment point for the next upgrade. Agents must start here. Diff official `main` from the official SHA below. Do not reuse an older portable tip or an older merge base as the start of the next judgment. If a later judgment recorded a **Deferred** official SHA, continue from that deferred SHA instead.

```text
MILESTONE portable-0.3.51
official_main b7cd1c34201d93cfe3d48fa74602664d73d9f9f1
official_version 0.3.51
portable_branch portable
chat lightweight-tree
red_line no-product-downloads; no-default-user-magnitude-home
next_judgment_starts_at official_main
```

| Key | Value |
|-----|-------|
| Milestone | `portable-0.3.51` |
| Official `main` | `b7cd1c34201d93cfe3d48fa74602664d73d9f9f1` (0.3.51) |
| Portable branch | `portable` at the commit that last updated this milestone |
| Chat contract | Lightweight Chat tree in `packages/acn/src/chat/` and `packages/storage/src/chat/` |
| RED LINE | No product downloads during build / serve; no I/O on `%USERPROFILE%\.magnitude`, `~/.magnitude` or `%LOCALAPPDATA%\Magnitude` |
| Next judgment starts at | official `b7cd1c34201d93cfe3d48fa74602664d73d9f9f1` |

After a later successful upgrade or a recorded skip, replace this block. Keep the previous milestone in a dated record below.

## Priority

Classify every incoming path. The highest matching class decides.

1. **LLM / core algorithm (highest).** `inference/engine/**`, `inference/seismic/**`, kernels, model families, generation, scheduler, executor, templates/grammar, and catalog/lock changes that affect local load, service assessment, residency or measurement. If this class changed, **rebase**.
2. **Shared runtime portable still uses.** CLI / ACN / web Models, Measure / Load, local discovery, OpenAI API, config, launcher. Correctness or gate changes need a rebase or at least a human review.
3. **Portable-owned contracts.** Lightweight Chat tree, config backup, staging, zip, RED LINE. Official edits to these paths are quarantined. Do not adopt official Agent / Session chat.
4. **Already removed or unrelated.** Desktop, NSIS, CI, Changesets, Mintlify, Explore, Hub UI, hosted update, cloud proxy, Agent V1, files / skills / side panel, and packages official `main` already deleted. If **only** this class changed, **do not rebase now**.

## Procedure

1. Read the [current milestone](#current-milestone). Record official `main` SHA, local `portable` SHA, and `git merge-base portable main`.
2. Diff from the milestone official SHA, or from a later **Deferred** official SHA, to the new official tip. Do not treat already skipped UI or stripped surfaces as a fresh reason to rebase.
3. List the incoming delta with `git diff --name-status <base-or-deferred-sha> <official-sha>`.
4. Fill the change table: path, summary, action (`TAKE` / `GATE` / `IGNORE` / `REVIEW`).
5. Answer the review questions.
6. Write the verdict: `rebase-now`, `defer`, or `review`.
7. If the verdict is `defer`, add a skip mark and stop. Tell the operator that a rebase is not needed now.

Suggested skip mark:

```text
Deferred: official <sha> has no core inference delta
```

## Review questions

- Did core inference (engine, Seismic, kernels, generation, scheduler, catalog/lock load path) actually change?
- Is a catalog / lock change only metadata, or does it change local load, assessment, residency or measurement?
- Was Chat / Agent V1 / Session mistaken for a required follow? Portable keeps the lightweight Chat tree; official Agent is out of scope.
- Does any new code bypass the RED LINE (product downloads during build / serve, or default user Magnitude directories)?

## Verdicts

| Verdict | Meaning | Next step |
|---------|---------|-----------|
| `rebase-now` | Core inference or required shared runtime changed | Follow [portable-merge.md](./portable-merge.md) on a temporary branch, then the [rebase follow-up skill](../.cursor/skills/portable-rebase-followup/SKILL.md) |
| `defer` | Incoming delta is only UI, Agent, Desktop, CI, or other stripped surfaces | Write the skip mark. Do not rebase |
| `review` | Shared runtime changed, but the product effect is unclear | Inspect the listed paths, then choose `rebase-now` or `defer` |

A local rebase still does not authorize a push, tag, release, or replacement of a running installation.

---

## Record: official 0.3.49 → 0.3.51

| Field | Value |
|-------|-------|
| Date | 2026-12-24 |
| Official `main` | `b7cd1c34201d93cfe3d48fa74602664d73d9f9f1` (0.3.51) |
| Local `portable` before upgrade | `3c17b31c841f838bffa8dd09631c3de06cefd19b` |
| Merge base | `0db32981877ffe1b3c43e1a54e061568d1c84f7f` (0.3.49) |
| Verified local `portable` | upgrade branch tip after focused checks; moved locally, not pushed |
| Verdict | `rebase-now` |
| Skip mark | none — core inference changed |

### Incoming change summary

| Class | Summary | Action |
|-------|---------|--------|
| 1. Core algorithm | Engine, Seismic, kernels, executor, templates and residency moved, including Elastic EQ1–EQ8 and fused RHT256 | TAKE, then restore portable Off/Path template overrides, Hub refuse, cache roots and Measure / Load |
| 2. Shared runtime | Models, TLS / IPv6 network access, Elastic quant labels, local planner-bundle build input, launcher 0.3.51 | TAKE with portable gates; keep Measure / Load, Force load, advisory Context and config backup |
| 3. Portable contracts | Official Chat remains Agent V1 / Session / files / skills | GATE. Keep the lightweight Chat tree |
| 4. Removed / unrelated | Desktop, CI, Changesets, Mintlify, installer, Explore, Hub, hosted updates | IGNORE / REMOVE. New files under deleted paths were stripped, including `.changeset/feat-elastic-quantization.md` |

### Review answers

- Core inference changed: yes.
- Catalog / lock: unchanged in this delta. Do not refresh the planner bundle during the upgrade.
- Chat / Agent: keep portable lightweight Chat. Official Agent stays out of scope.
- RED LINE: official installer, Hub, discovery, update and default-home paths still need the portable gates after rebase.

### Decision

`rebase-now`. After replay, strip revived official surfaces, restore Chat and RED LINE gates, then verify.

---

## Record: official 0.3.41 → 0.3.49

| Field | Value |
|-------|-------|
| Date | 2026-12-22 |
| Official `main` | `0db32981877ffe1b3c43e1a54e061568d1c84f7f` (0.3.49) |
| Local `portable` before upgrade | `c475d3d2d72e4531ff76b0aad521cba23b2694a9` |
| Merge base | `ba5c8e927dae0c393e7d016fc698ca1f15f0af8d` (0.3.41) |
| Verified local `portable` | upgrade branch tip after focused checks; moved locally, not pushed |
| Verdict | `rebase-now` |
| Skip mark | none — core inference changed |

### Incoming change table

| Class | Paths | Summary | Action |
|-------|-------|---------|--------|
| 1. Core algorithm | `inference/engine/**` (~243 files), `inference/seismic/**` (~64), `inference/service/**` (~34), `inference/catalog/**` | Executor / scheduler / Metal / Vulkan / CUDA / templates / catalog and residency fixes across 0.3.42–0.3.49 | TAKE, then restore portable Off/Path template overrides, Hub refuse, cache roots and Measure / Load |
| 2. Shared runtime | `packages/acn/**`, `packages/acn-protocol/**`, `packages/storage/**`, `packages/client-common/**`, `web/src/**`, `cli/src/**`, `packages/icn/**`, `packages/launcher/**` | Models, assessment, config storage, RPC and launcher updates that portable still ships | REVIEW then TAKE with portable gates; keep Measure / Load and config backup |
| 3. Portable contracts | Official Chat rewrite to Agent V1 Session; files / skills RPCs; working-folder chat | Official replaced lightweight chat with Agent session protocol | GATE. Keep `packages/acn/src/chat/` and `packages/storage/src/chat/`. Do not take official Session |
| 4. Removed / unrelated | `packages/agent/**` (new V1 tree), `packages/ai`, `providers`, `tracing`, `event-core`, `harness`, `skills`, `roles`, `scratchpad`, `shell-classifier`, `dom-extract`, `vcs` deleted on official `main`; Desktop, CI, Changesets, Mintlify, Explore, Hub, hosted updates | Agent V1, files panel, skills, Desktop and publication surfaces | IGNORE / REMOVE. Follow official deletion of obsolete packages. Do not restore them |

### Review answers

- Core inference changed: yes. Engine, Seismic, kernels, generation, scheduler, templates and service assessment / residency all moved.
- Catalog / lock: treat as core-adjacent. Take the official catalog files; do not refresh the planner bundle during the upgrade. A missing local bundle still stops packaging; only `scripts/refresh-portable-planner-bundle.ps1 -AllowHub` may refresh it later.
- Chat / Agent: official Chat is Agent V1 (tools, skills, working directory, files panel). Portable lightweight Chat already has the tree, attachments, Stop, rename / delete, model picker, Markdown / KaTeX / Mermaid, thinking, font, width and the context ring. Sidebar search, unread marks and resizable sidebar are optional and out of this upgrade.
- RED LINE: official build, Hub, discovery, update and installer paths still need the portable gates after rebase.

### Decision

`rebase-now`. Do not skip. After replay, strip Agent V1 and any revived Desktop / CI / Explore / Hub / update / cloud surfaces, restore the portable Chat tree and gates, then verify.

GitHub compare of `portable` against official `main` stays large after a successful rebase: the product surfaces differ. Rebase only resets the behind count onto the new engine.
