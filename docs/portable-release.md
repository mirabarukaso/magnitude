# Publishing a portable fork release

How to publish this **unofficial** Windows portable build from a GitHub fork: push `portable`, set it as the default branch, create a Release, then attach the zip you built locally.

Product gates and layout: [portable.md](./portable.md) · Upgrade judgment: [portable-upgrade-judge.md](./portable-upgrade-judge.md) · Upstream upgrade checks: [portable-merge.md](./portable-merge.md) · Comparison with official `main`: [README](../README.md).

## What this is (and is not)

| This fork release | Not this |
|-------------------|----------|
| Unofficial **portable** Windows CLI + embedded browser UI | Official Magnitude Desktop / NSIS / Linux packages |
| Extract-and-run zip under a folder you choose (`MAGNITUDE_HOME`) | `%LOCALAPPDATA%` installer or PATH registration |
| Local GGUF only; lightweight Chat; `/inference/v1` for external agents | Hub search / pull / OAuth; official Agent V1, files, skills |
| Allowed outbound: configured non-HF web search + **loopback-only** OTLP | Hosted updates from magnitude.dev, remote OTLP, cloud gateways |

Upstream source: [magnitudedev/magnitude](https://github.com/magnitudedev/magnitude). License: [Apache-2.0](../LICENSE).

## End-user install (from a GitHub Release)

1. Download **only** the portable zip from **this fork’s** Releases (name like `magnitude-portable-windows-<version>-windows-x64-msvc.zip`). Do not use official Desktop/NSIS assets for this workflow.
2. Extract into an empty folder. To upgrade, stop the service and back up `.magnitude` before extracting over the existing portable tree. [Config recovery](./portable.md#config-overwrite-safety) is not a backup of chats or models.
3. Run `run-portable.cmd`.
4. Add a local GGUF folder under **Models → Model locations** (or set `MAGNITUDE_MODELS_DIR`).
5. Use **Measure** then **Load**; Context / Drafter stay local-only.

On Windows, `serve` must go through `magnitude-launcher.exe` (via `run-portable.cmd`). Do not run `magnitude.exe serve` from the version folder.

Optional: verify the zip SHA-256 published in the Release notes before extract.

## Maintainer: fork, push, default branch

1. On GitHub, **Fork** [magnitudedev/magnitude](https://github.com/magnitudedev/magnitude).
2. Check `git remote -v`. The [upgrade playbook](./portable-merge.md) uses `origin` for the official repository and `fork` for your fork. Add the fork remote only if missing:

   ```powershell
   git remote add fork https://github.com/<your-user>/magnitude.git
   git fetch fork
   ```

3. For a **new branch or fast-forward only**, verify the exact `portable` commit and push it when publication is authorized:

   ```powershell
   git push -u fork portable
   ```

4. In the fork: **Settings → General → Default branch** → set **`portable`**. The fork home page must not use official `main` as the comparison baseline. GitHub compare of `portable` against official `main` stays large because the product surfaces differ; that is expected after a rebase.

5. Optional: disable Issues on the fork (or leave a short Issues template that redirects). Bug reports for Magnitude itself belong at the **official** tracker — see [README](../README.md#support--issues).

### Publishing after a rebase

A successful local rebase can leave `portable` and `fork/portable` diverged. Do not run `git pull` to silence that status: it can reintroduce the old history.

1. Run `git fetch fork portable` and inspect `git log --left-right --oneline fork/portable...portable`. Compare the current fork tip with the saved pre-rebase tip. Stop if it contains work that has not been accounted for.
2. Prefer a new review branch if the published history must remain intact. Replacing `fork/portable` requires explicit approval and a backup of the old tip.
3. For an approved replacement, use `--force-with-lease=refs/heads/portable:<reviewed-fork-sha>` with the exact reviewed remote SHA, never plain `--force`. If the lease fails, stop and review the new remote commits. Verify the published SHA before tagging.

## Maintainer: GitHub Release (zip uploaded manually)

Build from a clean, reviewed commit with an existing [local planner bundle](./portable-planner-bundle.md#local-build-input). Both builds use [release/portable-windows/](./portable.md#build-and-clean) for upgrade output, separate from the installed copy. The release script recreates this tree but refuses a target containing `.magnitude/config.backup.json`.

```powershell
pwsh -NoProfile -File scripts/build-release-portable-windows.ps1
# Optional: -HostId windows-x64-msvc (default) · -ZipPath D:\dist\magnitude-portable.zip
```

Deliverable (default):

`release/dist/magnitude-portable-windows-<version>-windows-x64-msvc.zip`

Zip root must be the portable layout: `cli/`, `.magnitude/`, `run-portable.cmd` (no wrapper folder, and **no** `./` root entry — that breaks Windows Explorer Extract All). Packing uses `New-PortableWindowsZip` (named children via `tar -a`). Stay on **`.zip`**, not `.7z`: Explorer opens zip natively; 7z needs a third-party tool. Do **not** attach Desktop/NSIS packages or intermediate `release/<host>/` tarballs.

### Tag and Release

1. Tag the **same** commit you built from (example scheme — keep tags distinct from official releases):

   ```powershell
   git tag -a portable-windows-x64-<version> -m "Portable Windows x64 <version>"
   git push fork portable-windows-x64-<version>
   ```

2. On GitHub: **Releases → Draft a new release** from that tag.
3. Title example: `Portable Windows x64 <version> (unofficial)`.
4. Body checklist (English):
   - Unofficial portable build; not Magnitude Desktop.
   - Built from `portable` @ `<full sha>`.
   - Host: `windows-x64-msvc`.
   - Install: extract → `run-portable.cmd`.
   - SHA-256 of the zip (see below).
   - Links: this README, [portable.md](./portable.md), [openai-api.md](./openai-api.md).
   - Issues: official tracker only (link in README).
5. Create the Release **without** the asset first if needed, then **manually upload** the zip when the build finishes.
6. Publish when the asset and checksum are both present.

### Checksum

```powershell
Get-FileHash -Algorithm SHA256 .\release\dist\magnitude-portable-windows-*-windows-x64-msvc.zip
```

Paste the hash into the Release notes.

### Smoke before publish

For changes to packaging or the launcher, review the [build and distribution boundaries](./portable-modules/build.md). For an overwrite upgrade, check [config recovery](./portable-modules/state.md#overwrite-recovery--preserve) against the staged seed.

- `run-portable.cmd` starts; UI opens (Models / Settings / API / Chat).
- Add a local model folder; row lists without Hub/Explore.
- **Measure** → **Load**; Context dialog loads; Drafter lists built-in / on-disk only (no Hugging Face paste copy).
- Optional: with standing prices cleared, click **Load** and confirm auto-Measure + retry (console note about `prices pending`).
- Start a new chat with a chat-capable model loaded. Confirm it is selected, send a turn, open the context gauge and check Edit / Retry siblings, the `<index/N>` pager and Fork. Change S–XXL font size and confirm user text, replies, thinking and code scale. Verify that changing chat width in the composer also updates Settings.
- Overwrite-upgrade path: with a customized `.magnitude/config.json` and a prior `config.backup.json`, replace `config.json` with the portable seed and restart — config should restore from backup.
- Confirm no unexpected outbound (no HF Hub; OTLP only if you pointed a loopback collector).

### Do not ship

- Trees that contain user `cache/`, `logs/`, `state/`, or model weights under `.magnitude`
- Official installer artifacts, host tarballs left under `release/<host>/`
- Builds that failed the [upstream upgrade checks](./portable-merge.md) or the release smoke checks

## Versioning

- Prefer tags prefixed with `portable-` (or `portable-windows-x64-`) so they are not confused with upstream release tags.
- The `<version>` inside the zip filename comes from the staged CLI version string; keep the git tag aligned with that build when possible.

An upstream upgrade alone is not a release. When publishing a new build, create a fresh zip, checksum and tag. Do not silently replace an existing release asset.
