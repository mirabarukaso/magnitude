import { acnExecutableRelativePath } from "../../src/macos-app"
import { buildMacApp } from "../apple/build-app"
import { stageCliOnlyPayload } from "./cli-only"
import { verifyWindowsPeBinary } from "./windows-pe"
import { signWindowsCode, windowsSigning } from "./windows-signing"
import { BunContext } from "@effect/platform-bun"
import { appleSigning, signAppleCode, appleCommand, verifyNotaryCredentials } from "../apple/signing"
import { runAppleBuild } from "../apple/compile-bun"
import { notarizeAppleUnit, regularAppleFiles, writeAppleReceipt } from "../apple/distribution"
import {
  access,
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { basename, dirname, resolve } from "node:path"
import { Effect, Option, Schedule, Schema } from "effect"
import { IcnInstallationDeclaration } from "@magnitudedev/icn-protocol"
import {
  type ReleaseArtifact,
} from "../../src/contracts"
import {
  acnArchive,
  cliArchive,
  cliOnlyArchive,
  cliOnlyPayloadPaths,
  currentHost,
  hostById,
  icnBaseArchive,
  type HostId,
  type ReleaseHost,
} from "../../src/targets"
import { buildAcnBinary } from "./acn"
import { buildCliBinary } from "./cli"
import {
  buildArchive,
  type ArchiveSource,
  run,
  verifyAppleDeploymentTarget,
  verifyOwnedLoaderPaths,
} from "./common"
import { buildInferenceBinary, type InferenceBuild } from "../../../../inference/scripts/compile"
import { smokeInstallation } from "../../../../inference/scripts/smoke"
import { ACN_COORDINATION_REVISION } from "@magnitudedev/version"
import { appleRequirement } from "../../src/trust"
import { ACN_EXECUTABLE_NAME } from "../../src/executables"
import {
  INFERENCE_PLANNER_BUNDLE,
  inferenceExecutablePath,
  inferenceRequiredPaths,
} from "../../src/inference-installation"

const PROJECT_ROOT = resolve(import.meta.dirname, "../../../..")

export const canExecuteHost = (host: ReleaseHost, arch: string = process.arch): boolean =>
  !(host.id === "windows-arm64-msvc" && arch !== "arm64")

export const smokeHostArchives = async (
  host: ReleaseHost,
  cliArchivePath: string,
  acnArchivePath: string,
  icnArchivePath: string,
  icnArtifact: ReleaseArtifact,
  cliOnlyArchivePath: string,
  options?: {
    readonly skipDesktopLifecycle?: boolean
    readonly skipExecution?: boolean
    /** Only verify cli-only + icn-base (portable Windows iteration / release). */
    readonly portableOnly?: boolean
  },
): Promise<void> => {
  const root = await mkdtemp(resolve(tmpdir(), `magnitude-${host.id}-`))
  try {
    const [cliRoot, acnRoot, icnRoot, cliOnlyRoot] = ["cli", "acn", "icn", "cli-only"].map((name) =>
      resolve(root, name)
    ) as [string, string, string, string]
    await Promise.all([cliRoot, acnRoot, icnRoot, cliOnlyRoot].map((directory) =>
      mkdir(directory, { recursive: true, mode: 0o700 })
    ))
    const portableOnly = options?.portableOnly === true
    if (!portableOnly) {
      await run(["tar", "-xzf", cliArchivePath, "-C", cliRoot])
      await run(["tar", "-xzf", acnArchivePath, "-C", acnRoot])
    }
    await run(["tar", "-xzf", icnArchivePath, "-C", icnRoot])
    await run(["tar", "-xzf", cliOnlyArchivePath, "-C", cliOnlyRoot])

    const packageJson = JSON.parse(
      await readFile(resolve(PROJECT_ROOT, "packages/launcher/package.json"), "utf8"),
    ) as { readonly version?: string }
    const version = packageJson.version
    if (!version) throw new Error("CLI package has no version")
    const extension = host.executableExtension

    // Static verification always runs, including when cross-compiling windows-arm64-msvc on x64.
    const cliOnlyFiles = (await readdir(cliOnlyRoot)).sort()
    if (JSON.stringify(cliOnlyFiles) !== JSON.stringify(cliOnlyPayloadPaths(host.id))) throw new Error(`${host.id} CLI-only archive has the wrong files`)
    await Promise.all([
      ...(portableOnly ? [] : [
        access(resolve(cliRoot, `bin/magnitude-cli${extension}`)),
        access(resolve(acnRoot, acnExecutableRelativePath(host.id))),
      ]),
      ...inferenceRequiredPaths(host).map((path) => access(resolve(icnRoot, path))),
    ])

    if (host.id.startsWith("windows-")) {
      const expectedArchitecture = host.id === "windows-arm64-msvc" ? "arm64" : "x64"
      const requireSigned = (await Effect.runPromise(windowsSigning)).mode === "artifact-signing"
      if (!portableOnly) {
        await verifyWindowsPeBinary(resolve(cliRoot, "bin/magnitude-cli.exe"), {
          expectedArchitecture,
          requireSigned,
          requireEmbeddedSigned: requireSigned,
          requireVersionInfo: true,
          requireManifest: true,
          expectedOriginalFilename: "magnitude-cli.exe",
        })
        await verifyWindowsPeBinary(resolve(acnRoot, acnExecutableRelativePath(host.id)), {
          expectedArchitecture,
          requireSigned,
          requireEmbeddedSigned: requireSigned,
          requireVersionInfo: true,
          requireManifest: true,
          expectedOriginalFilename: `${ACN_EXECUTABLE_NAME}.exe`,
        })
      } else {
        await verifyWindowsPeBinary(resolve(cliOnlyRoot, "magnitude.exe"), {
          expectedArchitecture,
          requireSigned,
          requireEmbeddedSigned: requireSigned,
          requireVersionInfo: true,
          requireManifest: true,
          expectedOriginalFilename: "magnitude-cli.exe",
        })
        await verifyWindowsPeBinary(resolve(cliOnlyRoot, `${ACN_EXECUTABLE_NAME}.exe`), {
          expectedArchitecture,
          requireSigned,
          requireEmbeddedSigned: requireSigned,
          requireVersionInfo: true,
          requireManifest: true,
          expectedOriginalFilename: `${ACN_EXECUTABLE_NAME}.exe`,
        })
      }
      await verifyWindowsPeBinary(resolve(cliOnlyRoot, "magnitude-launcher.exe"), {
        expectedArchitecture,
        requireSigned,
        requireVersionInfo: true,
        requireManifest: true,
        expectedOriginalFilename: "magnitude-launcher.exe",
      })
      await verifyWindowsPeBinary(resolve(cliOnlyRoot, "desktop-host.node"), {
        expectedArchitecture,
        requireSigned,
        requireVersionInfo: true,
        expectedOriginalFilename: "desktop-host.node",
      })
      await verifyWindowsPeBinary(resolve(icnRoot, inferenceExecutablePath(host)), {
        expectedArchitecture,
        requireSigned,
        requireVersionInfo: true,
        requireManifest: true,
        expectedOriginalFilename: "magnitude-inference.exe",
      })
    }

    const executeRuntimeChecks = options?.skipExecution !== undefined
      ? !options.skipExecution
      : canExecuteHost(host)

    if (executeRuntimeChecks) {
      if (!portableOnly) {
        if (
          (await run([
            resolve(cliRoot, `bin/magnitude-cli${extension}`),
            "--version",
          ])).trim() !== version
        ) throw new Error(`${host.id} CLI archive returned the wrong version`)
        if (
          (await run([
            resolve(acnRoot, acnExecutableRelativePath(host.id)),
            "version",
          ])).trim() !== version
        ) throw new Error(`${host.id} ACN archive returned the wrong version`)
        if (
          Number((await run([
            resolve(acnRoot, acnExecutableRelativePath(host.id)),
            "coordination-revision",
          ])).trim()) !== ACN_COORDINATION_REVISION
        ) throw new Error(`${host.id} ACN archive returned the wrong coordination revision`)
        if (!(await run([
          resolve(acnRoot, acnExecutableRelativePath(host.id)),
          "doctor",
        ])).includes("ripgrep")) {
          throw new Error(`${host.id} ACN archive has no working embedded ripgrep`)
        }
      }
      if ((await run([resolve(cliOnlyRoot, `magnitude${extension}`), "--version"])).trim() !== version) throw new Error(`${host.id} CLI-only CLI returned the wrong version`)
      if ((await run([resolve(cliOnlyRoot, `${ACN_EXECUTABLE_NAME}${extension}`), "version"])).trim() !== version) throw new Error(`${host.id} CLI-only service returned the wrong version`)
      if (portableOnly) {
        if (
          Number((await run([
            resolve(cliOnlyRoot, `${ACN_EXECUTABLE_NAME}${extension}`),
            "coordination-revision",
          ])).trim()) !== ACN_COORDINATION_REVISION
        ) throw new Error(`${host.id} CLI-only service returned the wrong coordination revision`)
        if (!(await run([
          resolve(cliOnlyRoot, `${ACN_EXECUTABLE_NAME}${extension}`),
          "doctor",
        ])).includes("ripgrep")) {
          throw new Error(`${host.id} CLI-only service has no working embedded ripgrep`)
        }
      }

      const declaration = resolve(icnRoot, "installation.json")
      await writeFile(declaration, `${Schema.encodeSync(
        Schema.parseJson(IcnInstallationDeclaration),
      )({
        schemaVersion: 1,
        nativeBuild: Option.getOrThrow(icnArtifact.nativeBuild),
      })}\n`)
      // Portable iteration: skip inference serve smoke (needs a Hub-complete planner bundle for
      // every curated catalog model). Local GGUF still works at runtime under MAGNITUDE_HOME.
      if (!portableOnly) {
        await smokeInstallation(declaration)
      } else {
        console.log("portable-only: skipping inference installation smoke (no Hub catalog refresh)")
      }
      if (host.id.startsWith("darwin-")) {
        // Portable branch: no Electron Desktop DMG; verify CLI + service app + cli-only signatures only.
        await run([resolve(cliRoot, "bin/magnitude-cli"), "native-runtime-check"])
        const app = resolve(acnRoot, "Magnitude.app")
        const signing = await runAppleBuild(appleSigning)
        await run(["/usr/bin/codesign", "--verify", "--deep", "--strict", "-R", `=${appleRequirement("dev.magnitude.service", signing.team)}`, app])
        await run(["/usr/bin/codesign", "--verify", "--strict", "-R", `=${appleRequirement("dev.magnitude.cli", signing.team)}`, resolve(cliRoot, "bin/magnitude-cli")])
        for (const [file, identifier] of [["magnitude", "dev.magnitude.cli"], [ACN_EXECUTABLE_NAME, "dev.magnitude.service"], ["desktop-host.node", "dev.magnitude.desktop-host"], ["magnitude-command", "dev.magnitude.command"]] as const) {
          await run(["/usr/bin/codesign", "--verify", "--strict", "-R", `=${appleRequirement(identifier, signing.team)}`, resolve(cliOnlyRoot, file)])
        }
        if (signing.mode === "developer-id") await runAppleBuild(appleCommand("/usr/bin/xcrun", "stapler", "validate", app))
      }
    }
  } finally {
    await Effect.runPromise(Effect.tryPromise(() => rm(root, { recursive: true, force: true })).pipe(
      Effect.retry({ times: 6, schedule: Schedule.spaced("500 millis"), while: error => process.platform === "win32" &&
        Schema.is(Schema.Struct({ code: Schema.Literal("EPERM", "EBUSY", "ENOTEMPTY") }))(error.cause) }),
    ))
  }
}

/** The one inference artifact of a host: the service, its app-local/runtime libraries and the planner inputs. */
export const inferenceArchiveSources = (
  host: ReleaseHost,
  inference: InferenceBuild,
  plannerBundle: string,
): readonly ArchiveSource[] => {
  const sources: readonly ArchiveSource[] = [
    { path: inferenceExecutablePath(host), source: inference.binary, mode: 0o755 },
    ...inference.executableLibraries.map((source) => ({ path: `bin/${basename(source)}`, source, mode: 0o755 })),
    { path: INFERENCE_PLANNER_BUNDLE, source: plannerBundle, mode: 0o644 },
    ...inference.runtimeLibraries.map((source) => ({ path: `runtime/${basename(source)}`, source, mode: 0o755 })),
    ...inference.runtimeNotices.map((source) => ({ path: `runtime/${basename(source)}`, source, mode: 0o644 })),
  ]
  const paths = new Set(sources.map((source) => source.path))
  if (paths.size !== sources.length) throw new Error(`${host.id} inference artifact has duplicate files`)
  const missing = inferenceRequiredPaths(host).filter((path) => !paths.has(path))
  if (missing.length > 0) throw new Error(`${host.id} inference artifact is missing ${missing.join(", ")}`)
  return sources
}

export const parseHostBuildArgs = (argv: readonly string[]): {
  readonly hostId: HostId
  readonly catalogRoot: string
  readonly outputRoot: string
  readonly skipDesktopLifecycle: boolean
  readonly skipDesktop: boolean
  readonly incrementalInference: boolean
  readonly portableOnly: boolean
} => {
  let skipDesktopLifecycle = false
  let skipDesktop = false
  let incrementalInference = false
  let portableOnly = false
  const positional: string[] = []
  for (const arg of argv) {
    if (arg === "--skip-desktop-lifecycle") {
      skipDesktopLifecycle = true
    } else if (arg === "--skip-desktop") {
      skipDesktop = true
    } else if (arg === "--incremental-inference") {
      incrementalInference = true
    } else if (arg === "--portable-only") {
      portableOnly = true
    } else if (arg.startsWith("-")) {
      throw new Error(`Unknown host build flag: ${arg}`)
    } else {
      positional.push(arg)
    }
  }
  const hostId = (positional[0] as HostId | undefined) ?? currentHost()
  return {
    hostId,
    catalogRoot: resolve(positional[1] ?? "inference/target/catalog-inputs"),
    outputRoot: resolve(positional[2] ?? `release/${hostId}`),
    skipDesktopLifecycle,
    skipDesktop,
    incrementalInference,
    portableOnly,
  }
}

export const buildHostArtifacts = async (
  hostId: HostId,
  catalogRoot: string,
  outputRoot: string,
  options?: {
    readonly skipDesktopLifecycle?: boolean
    readonly skipDesktop?: boolean
    readonly incrementalInference?: boolean
    readonly portableOnly?: boolean
  },
): Promise<void> => {
  const host = hostById(hostId)
  // Portable branch: Electron Desktop / NSIS packaging sources were removed. CLI-only only.
  if (!options?.skipDesktop) {
    throw new Error("Desktop packaging was removed on the portable branch. Pass --skip-desktop (CLI-only).")
  }
  const portableOnly = options?.portableOnly === true
  if (portableOnly && !host.id.startsWith("windows-")) {
    throw new Error("--portable-only is only supported for Windows hosts")
  }
  if (host.id.startsWith("darwin-")) await runAppleBuild(verifyNotaryCredentials)
  const output = resolve(outputRoot)
  await rm(output, { recursive: true, force: true })
  await mkdir(output, { recursive: true, mode: 0o700 })

  await run([
    "bun",
    "run",
    resolve(PROJECT_ROOT, "packages/version/scripts/generate-version.ts"),
  ], { cwd: PROJECT_ROOT })
  const version = Schema.decodeUnknownSync(Schema.parseJson(Schema.Struct({ version: Schema.NonEmptyString })))(
    await readFile(resolve(PROJECT_ROOT, "packages/launcher/package.json"), "utf8"),
  ).version

  const cliArchivePath = resolve(output, cliArchive(host.id))
  const acnArchivePath = resolve(output, acnArchive(host.id))
  const icnArchivePath = resolve(output, icnBaseArchive(host.id))
  const cliOnlyArchivePath = resolve(output, cliOnlyArchive(host.id))
  const plannerBundlePath = resolve(catalogRoot, "model-planner-inputs.bundle")

  // Track A (Rust inference) and Track B (JS CLI -> ACN -> Desktop + OS packaging) have disjoint inputs
  // and build directories, so overlapping them hides JS/Desktop/notarization behind Cargo compilation.
  const inferenceTrack = (async () => {
    const inference = await buildInferenceBinary({
      host,
      profile: "release",
      diagnostics: "all",
      incremental: options?.incrementalInference === true,
    })
    await verifyOwnedLoaderPaths({
      host: host.id,
      executable: inference.binary,
      runtime: inference.runtimeLibraries,
    })
    await verifyAppleDeploymentTarget(host.id, [inference.binary])
    if (host.id.startsWith("darwin-")) {
      await runAppleBuild(signAppleCode(inference.binary, `dev.magnitude.inference.${basename(inference.binary)}`, "native"))
    }
    await chmod(inference.binary, 0o755)
    const icnNotary = host.id.startsWith("darwin-")
      ? await runAppleBuild(notarizeAppleUnit("inference", output, [inference.binary]))
      : Option.none()
    const icnArtifact = host.id.startsWith("windows-")
      ? undefined
      : await buildArchive(
        icnArchivePath,
        resolve(output, `icn-base-${host.id}.artifact.json`),
        {
          id: `icn-base-${host.id}`,
          kind: "icn-base",
          host: Option.some(host.id),
          nativeBuild: Option.some(inference.identity.native_build),
        },
        inferenceArchiveSources(host, inference, plannerBundlePath),
      )
    return { inference, icnNotary, icnArtifact }
  })()

  const platformTrack = (async () => {
    const cli = await buildCliBinary(host.bunTarget)
    const acn = await buildAcnBinary(host.bunTarget)
    await verifyAppleDeploymentTarget(host.id, [cli, acn])
    if (host.id.startsWith("darwin-")) {
      for (const kind of ["cli", "acn"]) {
        const embedded = await runAppleBuild(regularAppleFiles(resolve(PROJECT_ROOT, "bin/apple-inputs", kind)))
        await verifyAppleDeploymentTarget(host.id, embedded.map((file) => file.source))
      }
    }
    await chmod(cli, 0o755)
    await chmod(acn, 0o755)

    const buildCliArtifact = () => buildArchive(
      cliArchivePath,
      resolve(output, `cli-${host.id}.artifact.json`),
      {
        id: `cli-${host.id}`,
        kind: "cli",
        host: Option.some(host.id),
        nativeBuild: Option.none(),
      },
      [{
        path: `bin/magnitude-cli${host.executableExtension}`,
        source: cli,
        mode: 0o755,
      }],
    )
    const buildCliOnlyArtifact = (sources: readonly ArchiveSource[]) => buildArchive(
      cliOnlyArchivePath,
      resolve(output, `cli-only-${host.id}.artifact.json`),
      {
        id: `cli-only-${host.id}`,
        kind: "desktop",
        host: Option.some(host.id),
        nativeBuild: Option.none(),
      },
      sources,
    )
    const buildAcnArtifact = (sources: readonly ArchiveSource[]) => buildArchive(
      acnArchivePath,
      resolve(output, `acn-${host.id}.artifact.json`),
      {
        id: `acn-${host.id}`,
        kind: "acn",
        host: Option.some(host.id),
        nativeBuild: Option.none(),
      },
      sources,
    )
    const emptyDesktop = {
      desktopArtifacts: [] as readonly ReleaseArtifact[],
      desktopNotary: Option.none(),
    }

    if (host.id.startsWith("darwin-")) {
      const [cliResult, appResult, cliOnlyResult] = await Promise.all([
        (async () => {
          const notarization = await runAppleBuild(notarizeAppleUnit("cli", output, [cli, resolve(PROJECT_ROOT, "bin/apple-inputs/cli")]))
          const artifact = await buildCliArtifact()
          return { artifact, notarization }
        })(),
        (async () => {
          const appRoot = resolve(output, ".app-build")
          const app = await runAppleBuild(buildMacApp(appRoot, acn, version, ACN_COORDINATION_REVISION))
          const notarization = await runAppleBuild(notarizeAppleUnit("app", output, [app, resolve(PROJECT_ROOT, "bin/apple-inputs/acn")]))
          if ((await runAppleBuild(appleSigning)).mode === "developer-id") {
            await runAppleBuild(appleCommand("/usr/bin/xcrun", "stapler", "staple", app))
            await runAppleBuild(appleCommand("/usr/bin/xcrun", "stapler", "validate", app))
          }
          const acnSources = (await runAppleBuild(regularAppleFiles(app))).map((file) => ({ ...file, path: `Magnitude.app/${file.path}` }))
          const artifact = await buildAcnArtifact(acnSources)
          return { artifact, notarization }
        })(),
        (async () => {
          const cliOnly = await runAppleBuild(stageCliOnlyPayload({ host, cli, service: acn, stage: resolve(output, ".cli-only"), output }))
          await verifyAppleDeploymentTarget(host.id, cliOnly.sources.filter((source) => source.mode === 0o755).map((source) => source.source))
          const artifact = await buildCliOnlyArtifact(cliOnly.sources)
          return { artifact, notarization: cliOnly.notarization }
        })(),
      ])
      return {
        cliArtifact: cliResult.artifact,
        acnArtifact: appResult.artifact,
        cliOnlyArtifact: cliOnlyResult.artifact,
        ...emptyDesktop,
        cliNotary: cliResult.notarization,
        appNotary: appResult.notarization,
        cliOnlyNotary: cliOnlyResult.notarization,
      }
    }

    if (host.id.startsWith("linux-")) {
      const [cliArtifact, acnArtifact, cliOnlyArtifact] = await Promise.all([
        buildCliArtifact(),
        buildAcnArtifact([{ path: `bin/${ACN_EXECUTABLE_NAME}${host.executableExtension}`, source: acn, mode: 0o755 }]),
        (async () => {
          const cliOnly = await runAppleBuild(stageCliOnlyPayload({ host, cli, service: acn, stage: resolve(output, ".cli-only"), output }))
          return buildCliOnlyArtifact(cliOnly.sources)
        })(),
      ])
      return {
        cliArtifact,
        acnArtifact,
        cliOnlyArtifact,
        ...emptyDesktop,
        cliNotary: Option.none(),
        appNotary: Option.none(),
        cliOnlyNotary: Option.none(),
      }
    }

    if (host.id === "windows-arm64-msvc" || host.id === "windows-x64-msvc") {
      await Effect.runPromise(Effect.forEach([cli, acn], file => signWindowsCode(file), { discard: true }).pipe(Effect.provide(BunContext.layer)))
      const cliOnly = await runAppleBuild(stageCliOnlyPayload({ host, cli, service: acn, stage: resolve(output, ".cli-only"), output }))
      const cliOnlyArtifact = await buildCliOnlyArtifact(cliOnly.sources)
      if (portableOnly) {
        return {
          cliArtifact: cliOnlyArtifact,
          acnArtifact: cliOnlyArtifact,
          cliOnlyArtifact,
          ...emptyDesktop,
          cliNotary: Option.none(),
          appNotary: Option.none(),
          cliOnlyNotary: Option.none(),
        }
      }
      const [cliArtifact, acnArtifact] = await Promise.all([
        buildCliArtifact(),
        buildAcnArtifact([{ path: `bin/${ACN_EXECUTABLE_NAME}${host.executableExtension}`, source: acn, mode: 0o755 }]),
      ])
      return {
        cliArtifact,
        acnArtifact,
        cliOnlyArtifact,
        ...emptyDesktop,
        cliNotary: Option.none(),
        appNotary: Option.none(),
        cliOnlyNotary: Option.none(),
      }
    }

    throw new Error(`Unsupported release host ${host.id}`)
  })()

  const [inferenceResult, platformResult] = await Promise.all([inferenceTrack, platformTrack])
  let icnArtifact = inferenceResult.icnArtifact
  if (icnArtifact === undefined) {
    // Sign Windows inference binary after Track B finishes so signtool never runs concurrently.
    await Effect.runPromise(signWindowsCode(inferenceResult.inference.binary).pipe(Effect.provide(BunContext.layer)))
    icnArtifact = await buildArchive(
      icnArchivePath,
      resolve(output, `icn-base-${host.id}.artifact.json`),
      {
        id: `icn-base-${host.id}`,
        kind: "icn-base",
        host: Option.some(host.id),
        nativeBuild: Option.some(inferenceResult.inference.identity.native_build),
      },
      inferenceArchiveSources(host, inferenceResult.inference, plannerBundlePath),
    )
  }

  await smokeHostArchives(
    host,
    cliArchivePath,
    acnArchivePath,
    icnArchivePath,
    icnArtifact,
    cliOnlyArchivePath,
    {
      skipDesktopLifecycle: options?.skipDesktopLifecycle,
      portableOnly,
    },
  )
  if (host.id.startsWith("darwin-")) {
    await runAppleBuild(writeAppleReceipt(
      output,
      [
        platformResult.cliArtifact,
        platformResult.acnArtifact,
        icnArtifact,
        platformResult.cliOnlyArtifact,
        ...platformResult.desktopArtifacts,
      ],
      [
        platformResult.cliNotary,
        inferenceResult.icnNotary,
        platformResult.appNotary,
        platformResult.desktopNotary,
        platformResult.cliOnlyNotary,
      ],
      true,
    ))
    await rm(resolve(output, ".app-build"), { recursive: true, force: true })
  }
  await rm(resolve(output, ".desktop-build"), { recursive: true, force: true })
  await rm(resolve(output, ".cli-only"), { recursive: true, force: true })
}

if (import.meta.main) {
  const parsed = parseHostBuildArgs(process.argv.slice(2))
  await buildHostArtifacts(
    parsed.hostId,
    parsed.catalogRoot,
    parsed.outputRoot,
    {
      skipDesktopLifecycle: parsed.skipDesktopLifecycle,
      skipDesktop: parsed.skipDesktop,
      incrementalInference: parsed.incrementalInference,
      portableOnly: parsed.portableOnly,
    },
  )
}
