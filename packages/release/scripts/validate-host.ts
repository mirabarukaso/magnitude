import { writeAppleConsumerReceipt } from "./apple/distribution"
import { runAppleBuild } from "./apple/compile-bun"
import { fileSha256 } from "./build/common"
import { readFile, stat } from "node:fs/promises"
import { resolve } from "node:path"
import { Schema } from "effect"
import { ReleaseArtifactSchema } from "../src/contracts"
import { acnArchive, cliArchive, cliOnlyArchive, hostById, icnBaseArchive, type HostId } from "../src/targets"
import { smokeHostArchives } from "./build/host"

const hostId = process.argv[2] as HostId | undefined
if (hostId === undefined) {
  throw new Error("usage: validate-host.ts <host-id> <artifact-directory>")
}
const host = hostById(hostId)
const root = resolve(process.argv[3] ?? `release/${hostId}`)
const artifact = Schema.decodeUnknownSync(Schema.parseJson(ReleaseArtifactSchema))(
  await readFile(resolve(root, `icn-base-${hostId}.artifact.json`), "utf8")
)

// Portable branch: CLI-only artifacts only (Electron Desktop packaging removed).
const ids = ["cli", "acn", "icn-base", "cli-only"].map(kind => `${kind}-${hostId}`)
const artifacts = await Promise.all(ids.map(async (id) => {
  const metadata = Schema.decodeUnknownSync(Schema.parseJson(ReleaseArtifactSchema))(await readFile(resolve(root, `${id}.artifact.json`), "utf8"))
  if (metadata.id !== id || Number((await stat(resolve(root, metadata.filename))).size) !== metadata.bytes || await fileSha256(resolve(root, metadata.filename)) !== metadata.sha256) throw new Error(`Consumer received changed ${id} bytes`)
  return metadata
}))

await smokeHostArchives(
  host,
  resolve(root, cliArchive(hostId)),
  resolve(root, acnArchive(hostId)),
  resolve(root, icnBaseArchive(hostId)),
  artifact,
  resolve(root, cliOnlyArchive(hostId)),
  { skipExecution: false, skipDesktopLifecycle: true },
)

if (hostId.startsWith("darwin-")) await runAppleBuild(writeAppleConsumerReceipt(root, artifacts))
