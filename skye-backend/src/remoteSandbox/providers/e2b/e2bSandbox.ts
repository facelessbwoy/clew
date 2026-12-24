/**
 * E2B remote sandbox provider (PR #102) — the real thing, no mocks.
 *
 * Lifecycle (one sandbox per backend process ≈ per chat):
 *   ensureSandbox()  → create from manifest template (idle-limited), apply
 *                      network policy + package policy, sync the workspace
 *                      (secrets excluded), register best-effort shutdown.
 *   exec()           → run through e2b's command API with streaming output,
 *                      timeout, abort signal and $PWD capture; refresh the
 *                      idle timer; transparently recreate once if the
 *                      sandbox expired mid-chat.
 *   destroy()        → kill the sandbox.
 */

import { Sandbox } from 'e2b'
import { readdir, readFile, stat } from 'fs/promises'
import { join, sep } from 'path'
import { logForDebugging } from '../../../utils/debug.js'
import { errorMessage } from '../../../utils/errors.js'
import { getManifest, type SandboxManifest } from '../../manifest.js'
import { buildAllowOut } from '../../networkAllowedHosts.js'
import { ensurePreinstalledPackages } from '../../preInstalledPackages.js'
import type {
  RemoteExecParams,
  RemoteExecResult,
  RemoteSandboxHandle,
  RemoteSandboxProvider,
  RemoteSyncResult,
} from '../base.js'

/** Directories never synced into the sandbox (any depth). */
const EXCLUDE_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  '.turbo',
  '.cache',
  '.parcel-cache',
  'coverage',
  '.venv',
  'venv',
  '__pycache__',
  '.mypy_cache',
  '.pytest_cache',
  '.tox',
  '.output',
])

/** Files never synced — secrets stay on the host (PR #102 secrets guard). */
const EXCLUDE_FILE_PATTERNS: readonly RegExp[] = [
  /^\.env($|\.)/,
  /\.pem$/,
  /\.key$/,
  /^\.netrc$/,
  /^\.npmrc$/,
  /^\.git-credentials$/,
  /\.log$/,
]

// Smaller batches keep each Promise.all wave from tripping API rate limits
// on first sync (a mid-size repo is ~2k files).
const SYNC_BATCH_SIZE = 25

function toSandboxPath(hostPath: string): string {
  return sep === '/' ? hostPath : hostPath.split(sep).join('/')
}

class E2BSandboxHandle implements RemoteSandboxHandle {
  private synced = false

  constructor(
    private readonly sbx: Sandbox,
    readonly id: string,
    private readonly manifest: SandboxManifest,
  ) {}

  async exec(params: RemoteExecParams): Promise<RemoteExecResult> {
    const marker = `/tmp/.clew-remote-cwd-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`
    const wrapped = params.trackCwd
      ? `${params.command}\nprintf '%s' "$PWD" > '${marker}'`
      : params.command

    try {
      const result = await this.sbx.commands.run(wrapped, {
        cwd: params.cwd,
        timeoutMs: params.timeoutMs,
        signal: params.signal,
        shell: [...this.manifest.shell],
        onStdout: params.onStdout,
        onStderr: params.onStderr,
      })

      let cwdAfter: string | undefined
      if (params.trackCwd) {
        try {
          const captured = await this.sbx.files.read(marker)
          const trimmed = captured.trim()
          if (trimmed) cwdAfter = trimmed
        } catch {
          // Command exited before the marker was written — no cwd change.
        }
        void this.sbx.files.remove(marker).catch(() => undefined)
      }

      await this.refreshIdleTimeout(this.manifest.idleTimeoutMs).catch(() => undefined)

      return {
        exitCode: result.exitCode,
        stdout: result.stdout ?? '',
        stderr: result.stderr ?? '',
        interrupted: false,
        cwdAfter,
      }
    } catch (error) {
      if (params.signal?.aborted) {
        return { exitCode: 130, stdout: '', stderr: '', interrupted: true }
      }
      // Non-zero exits surface as CommandExitError which carries the result.
      const withResult = error as Partial<RemoteExecResult> & { exitCode?: number }
      if (typeof withResult.exitCode === 'number') {
        return {
          exitCode: withResult.exitCode,
          stdout: (withResult.stdout as string | undefined) ?? '',
          stderr: (withResult.stderr as string | undefined) ?? '',
          interrupted: false,
        }
      }
      throw new Error(`[remoteSandbox:exec] ${errorMessage(error)}`)
    }
  }

  async syncWorkspace(root: string): Promise<RemoteSyncResult> {
    if (this.synced) return { written: 0, skipped: 0, truncated: false }
    const manifest = this.manifest
    const entries: { path: string; data: Uint8Array }[] = []
    let skipped = 0
    let bytes = 0
    let truncated = false

    const walk = async (dir: string): Promise<void> => {
      if (truncated) return
      const items = await readdir(dir, { withFileTypes: true }).catch(() => [])
      for (const item of items) {
        if (entries.length >= manifest.maxSyncFiles || bytes >= manifest.maxSyncBytes) {
          truncated = true
          return
        }
        const full = join(dir, item.name)
        if (item.isDirectory()) {
          if (EXCLUDE_DIRS.has(item.name)) continue
          await walk(full)
          continue
        }
        if (!item.isFile()) continue // symlinks and specials are skipped
        if (EXCLUDE_FILE_PATTERNS.some(re => re.test(item.name))) continue
        const st = await stat(full).catch(() => null)
        if (!st?.isFile()) continue
        if (st.size > manifest.maxSyncFileBytes) {
          skipped += 1
          continue
        }
        const data = await readFile(full).catch(() => null)
        if (!data) {
          skipped += 1
          continue
        }
        bytes += st.size
        entries.push({ path: toSandboxPath(full), data })
      }
    }

    await walk(root)

    for (let i = 0; i < entries.length; i += SYNC_BATCH_SIZE) {
      const batch = entries.slice(i, i + SYNC_BATCH_SIZE)
      await this.sbx.files.write(batch)
    }

    this.synced = true
    logForDebugging(
      `remoteSandbox sync: ${entries.length} files (${bytes} bytes) into ${this.id}` +
        (skipped ? `, skipped ${skipped}` : '') +
        (truncated ? ' (truncated at manifest caps)' : ''),
    )
    return { written: entries.length, skipped, truncated }
  }

  async refreshIdleTimeout(timeoutMs: number): Promise<void> {
    await this.sbx.setTimeout(timeoutMs)
  }

  async destroy(): Promise<void> {
    try {
      await this.sbx.kill()
    } catch {
      // Already dead — nothing to do.
    }
  }
}

export class E2BSandboxProvider implements RemoteSandboxProvider {
  readonly name = 'e2b'
  private handle: E2BSandboxHandle | null = null
  private creating: Promise<E2BSandboxHandle> | null = null
  private shutdownHooked = false

  isConfigured(): boolean {
    return Boolean(process.env.E2B_API_KEY?.trim())
  }

  async ensureSandbox(root?: string): Promise<RemoteSandboxHandle> {
    if (this.handle) {
      const alive = await this.handle
        .refreshIdleTimeout(getManifest().idleTimeoutMs)
        .then(() => true)
        .catch(() => false)
      // refreshIdleTimeout only proves the control plane answers; a real
      // expiry surfaces on exec and triggers one transparent rebuild there.
      if (alive) return this.handle
      await this.handle.destroy().catch(() => undefined)
      this.handle = null
    }
    if (!this.creating) {
      this.creating = this.create(root ?? process.cwd()).finally(() => {
        this.creating = null
      })
    }
    return this.creating
  }

  private async create(syncRoot: string): Promise<E2BSandboxHandle> {
    if (!this.isConfigured()) {
      throw new Error(
        'Remote sandbox is enabled but E2B_API_KEY is not set. ' +
          'Add the key or set SKYE_REMOTE_SANDBOX=off to execute on the host.',
      )
    }
    const manifest = getManifest()
    logForDebugging(
      `remoteSandbox: creating e2b sandbox (template=${manifest.template}, idle=${manifest.idleTimeoutMs}ms)`,
    )
    let sbx: Sandbox
    try {
      sbx = await Sandbox.create({
        template: manifest.template,
        timeoutMs: manifest.idleTimeoutMs,
        network: { allowOut: buildAllowOut() },
      })
    } catch (error) {
      // Stage-tagged so the tool card shows exactly where it failed
      // (e.g. bad key → auth error, bad template/network → API 400).
      throw new Error(`[remoteSandbox:create] ${errorMessage(error)}`)
    }
    const handle = new E2BSandboxHandle(sbx, sbx.sandboxId, manifest)
    try {
      await ensurePreinstalledPackages(sbx)
      await handle.syncWorkspace(syncRoot)
    } catch (error) {
      await handle.destroy().catch(() => undefined)
      throw new Error(`[remoteSandbox:sync] ${errorMessage(error)}`)
    }
    this.handle = handle
    this.hookShutdown(handle)
    return handle
  }

  private hookShutdown(handle: RemoteSandboxHandle): void {
    if (this.shutdownHooked) return
    this.shutdownHooked = true
    const kill = () => {
      void handle.destroy().catch(() => undefined)
    }
    process.once('beforeExit', kill)
    process.once('SIGTERM', kill)
    process.once('SIGINT', kill)
  }

  /** Drop a dead handle so the next ensureSandbox() rebuilds it. */
  invalidate(): void {
    const dead = this.handle
    this.handle = null
    if (dead) void dead.destroy().catch(() => undefined)
  }
}
