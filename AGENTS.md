# Magnitude

Magnitude runs AI models locally. Most work is the inference engine in `inference/`: the Rust engine,
the Seismic kernel language and compiler, native kernels for Metal, CUDA, Vulkan and CPU, and `mrig`
for checks and measurements on hardware. See `inference/AGENTS.md` for engine work.

Chat sessions (event log, message tree / active path, edit·retry siblings, fork, watch diffs) are
specified in [`packages/acn/docs/chat-sessions.md`](packages/acn/docs/chat-sessions.md). Read that
before changing chat protocol or folds. On rebase conflicts prefer the portable lightweight Chat
tree over official Agent V1 / Session. After a portable rebase, follow
[`.cursor/skills/portable-rebase-followup/SKILL.md`](.cursor/skills/portable-rebase-followup/SKILL.md):
strip unrelated surfaces, take core upgrades, and keep the full Chat contract.

## Portable safeguards

These rules apply to `portable` and its temporary upgrade branches.

- **No product downloads** during build, packaging or serve, including first run. Reuse or copy
  [local planner inputs](docs/portable-planner-bundle.md). A stale bundle warrants a hint only;
  a missing build input must stop packaging. Never run the manual Hub refresh as part of an upgrade.
- Do not read or write `%USERPROFILE%\.magnitude`, `~/.magnitude` or `%LOCALAPPDATA%\Magnitude`.
  `release/portable-windows/` is reusable [upgrade output](docs/portable.md#build-and-clean);
  the working installation lives elsewhere. A seed `config.json` is expected. If the selected
  staging root contains `.magnitude/config.backup.json`, stop and use another output directory.
  Never remove the backup to make a build proceed or clean a live installation.
- After fetching official `main`, read the current milestone in the
  [upgrade judgment](docs/portable-upgrade-judge.md#current-milestone), then fill that judgment
  before any rebase. Start the incoming diff at the milestone official SHA. Skip the rebase when
  the incoming delta is only UI or already stripped surfaces.
- Follow the [upgrade playbook](docs/portable-merge.md) before and after replaying commits.
  Use the [module map](docs/portable-modules/README.md) for code paths, decisions and focused checks.
  After replay, run the [rebase follow-up skill](.cursor/skills/portable-rebase-followup/SKILL.md).
  Preserve the portable gates and lightweight Chat tree even when Git merges cleanly. Report actual
  conflicts separately from automatic merges. Stop for a decision if product behavior is ambiguous.
- A local rebase does not authorize a push, tag, release or replacement of a running installation.

## Engineering principles

These must hold for every design and every change.

1. **Widest first.** Solve a problem at the widest scope it actually has.
   - The root cause, never the symptom.
   - The class of issues, not the one instance observed.
   - Structure before detail: detail built on structure that changes is
     wasted work.
2. **Minimal entropy.** The system holds no more parts, and no more ways of
   doing the same thing, than it needs.
   - Responsibilities that should have a single owner have a single owner,
     never competing or separately maintained implementations.
   - What can be a clean abstraction is built as one, with deliberate
     ownership, dependencies and surface area, and integrated so that it
     fully eliminates competing authorities.
   - Logic and data must earn their existence.
3. **Correct by construction.** States that should not be valid have no
   representation, in data, logical paths or errors.
   - Invariants live in the fundamental structure — types, ownership,
     logic and control flow. Layers of validation, guards or ceremony must
     not exist where the structure itself can forbid the state.
   - Paths believed impossible are eliminated by construction as far as
     possible. Where their existence is outside our control, they are
     treated as invariant violations (panic), never swept away or hidden.
4. **Strict upgrade.** Every change is equal or better on every axis it
   touches: correctness, performance, cleanliness.
   - Trade-offs are presumed avoidable until proven otherwise; most are an
     engineering problem not yet solved, not a choice with a downside.
   - The only exception is an exchange the change's stated requirements
     explicitly call for, which is rare.

## Running checks and measurements

Hardware checks and measurements run only through `mrig` (`uv run --project inference/evaluation mrig …`;
`mrig --help` lists the instruments). Run each in the background with `--purpose` and `--estimate`,
and keep working while it runs.

- **Only run to decide.** Run a check only when you need information to decide the next step (or to
  verify a completed change) and reading, arithmetic, or existing results (`mrig runs`) cannot answer
  it. Make sure the run actually exercises the changed path and can resolve the effect above noise.
- **Use the cheapest check that answers the question.** Move up the cost ladder only as far as the
  question requires:
  `read/reason → compile → unit test → kernel bench → model step → whole model`.
  Scope to what changed — one representative case per affected path, model, and backend. Never run
  broad suites or sweeps.
- **Validate in batches, correctness before timing.** Don't re-run after every small edit, and don't
  measure performance until correctness is established. Check `mrig runs` first to avoid duplicate
  runs or busy hosts.
- **React to failures and overruns.** Read a failure fully before running anything again. If a run
  exceeds its estimate, re-evaluate whether it is the right check rather than blindly waiting it out.
