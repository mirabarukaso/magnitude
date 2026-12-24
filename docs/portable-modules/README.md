# Portable module map

Use this index after the [upgrade judgment](../portable-upgrade-judge.md) and twice during the [upgrade playbook](../portable-merge.md): classify the incoming changes before replay, then inspect the resulting code, including clean merges. After replay, the [rebase follow-up skill](../../.cursor/skills/portable-rebase-followup/SKILL.md) strips unrelated surfaces, takes core upgrades and checks the [Chat keep list](../../.cursor/skills/portable-rebase-followup/chat-keep.md). The [product comparison](../../README.md#vs-main) defines what ships. These notes identify where the behavior lives and how to check it.

## Find the affected boundary

- [Build and distribution](build.md) — deleted workspaces, installer and CI paths, shared release tooling, staging, launcher and cache roots.
- [Runtime and network](runtime.md) — portable detection, Hub, discovery, Explore, updates, service routes and telemetry.
- [Inference and models](inference.md) — upstream engine work, planner compatibility, templates, Context, Drafter, Measure and Load.
- [Persistent state and chat](state.md) — config recovery, upgrade notices, portable Chat events, storage, active paths and UI preferences. Official Agent V1 / Session is out of scope.

Follow the behavior across modules. For example, a new download command needs review at the CLI, ACN and engine boundaries, even if its UI is hidden. A file named `chat` may implement engine templates rather than stored conversations.

## How to resolve a change

The playbook's A–D tiers group changes by responsibility. These labels describe the decision for a particular entry point, **not** a Git strategy for the entire file.

- **REMOVE** — keep the implementation out of the tree, including build references and registrations. Check new files under previously deleted paths.
- **DISABLE** — shared code may remain, but the portable call path must refuse, skip or stay unregistered. Check direct callers as well as the UI.
- **OVERRIDE** — integrate the upstream change while retaining the specified portable behavior and fallback.
- **PRESERVE** — keep the fork's contract, including compatibility with existing data. Port useful upstream changes around it.
- **UPSTREAM** — take official fixes unless they cross a documented boundary. Follow moved implementations and new callers.

## Read-only comparison

Run from the repository root in PowerShell. Use the **original** merge base and saved portable tip recorded before replay. Do not recompute the base from a rebased candidate.

```powershell
$base = '<recorded-merge-base>'
$old = '<saved-portable-tip>'
git diff --name-status --find-renames $base main
git diff --name-status --find-renames $base $old
```

After replay, on the candidate branch, inspect both what changed since the old portable build and what still differs from official `main`:

```powershell
git diff --name-status --find-renames $old HEAD
git diff --name-status --find-renames main HEAD
git status --short
```

The `git diff` commands above compare **committed trees**. For pending resolutions also inspect `git diff main -- <path>` and untracked files. A rename, a new registration or a dependency change can bypass an old deletion without producing a conflict. Trace unfamiliar paths to their callers before assigning a label. Stop for a product decision if no existing rule applies.

## Maintenance

Update the relevant page when an owner moves, a gate changes or a regression gains a focused check. Link to source files and stable symbol names, not line numbers or a frozen file inventory. Keep per-upgrade SHAs, conflict lists and test results in the upgrade report. The [mandatory audit](../portable-merge.md#overreach-audit-red-line--every-upgrade) still applies to paths not yet listed here.
