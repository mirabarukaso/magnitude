/**
 * Desktop packaging (Electron / NSIS / Linux packages) was removed on the portable branch.
 * Use CLI-only host builds with `--skip-desktop` instead.
 */
throw new Error("Desktop acceptance packaging was removed on the portable branch. Build CLI-only with --skip-desktop.")
