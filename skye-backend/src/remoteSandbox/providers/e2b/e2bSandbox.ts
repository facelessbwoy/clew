/**
 * E2B remote sandbox provider (PR #102) — the real thing, no mocks.
 *
 * BLANK BOX (PR #106): the host project is NEVER synced. The sandbox gets
 * an empty workspace root (/home/user/skye), user uploads pushed in, and a
 * preinstalled data-stack template (auto-built once, see template.ts).
 *
 * Lifecycle (one sandbox per backend process ≈ per chat):
 *   ensureSandbox()  → ensure template exists (one-time build), create from
 *                      manifest template (idle-limited), apply network
 *                      policy, prepare workspace + push uploads, register
 *                      best-effort shutdown.
 *   exec()           → run through e2b's command API with streaming output,
 *                      timeout, abort signal and $PWD capture; refresh the
 *                      idle timer; transparently recreate once if the
 *                      sandbox expired mid-chat.
 *   destroy()        → kill the sandbox.
 */

import { Sandbox } from 'e2b'
import { readdir, readFile, stat } from 'fs/promises'
import { basename, join } from 'path'
import { tmpdir } from 'os'
import { logForDebugging } from '../../../utils/debug.js'
import { errorMessage } from '../../../utils/errors.js'
import { getManifest, type SandboxManifest } from '../../manifest.js'
import { buildEgressPolicy } from '../../networkAllowedHosts.js'
import { ensurePreinstalledPackages } from '../../preInstalledPackages.js'
import {
  ensureSandboxTemplate,
  rebuildSandboxTemplate,
} from '../../template.js'
import type {
  RemoteExecParams,
  RemoteExecResult,
  RemoteSandboxFiles,
  RemoteSandboxHandle,
  RemoteSandboxProvider,
} from '../base.js'

/** Caps for the one-way host→sandbox UPLOAD push (never the repo). */
const UPLOAD_BATCH_SIZE = 25


class E2BSandboxHandle implements RemoteSandboxHandle {
  constructor(
    private readonly sbx: Sandbox,
    readonly id: string,
    private readonly manifest: SandboxManifest,
  ) {}

  /** e2b Filesystem, typed as the provider-agnostic surface for fs.ts. */
  get files(): RemoteSandboxFiles {
    return this.sbx.files as unknown as RemoteSandboxFiles
  }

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

  /**
   * Push user uploads (host) into <workspaceRoot>/uploads — one-way, so
   * attachments referenced via @filepath are visible inside the box.
   * The PROJECT REPO is never synced (blank box).
   */
  async pushUploads(): Promise<{ written: number; skipped: number }> {
    const manifest = this.manifest
    const uploadRoot =
      process.env.CLEW_UPLOADS_DIR?.trim() || join(tmpdir(), 'clew-uploads')
    // PR #108: push to the SAME absolute path the prompt embeds, so bash
    // and the file tools both see `@<host upload path>` inside the box.
    const targetBase = uploadRoot.replace(/\/$/, '')
    let written = 0
    let skipped = 0
    let bytes = 0
    const names = await readdir(uploadRoot).catch(() => [] as string[])
    const entries: { host: string; name: string; size: number; mtimeMs: number }[] =
      []
    for (const name of names) {
      if (name.endsWith('.meta.json')) continue
      const host = join(uploadRoot, name)
      const st = await stat(host).catch(() => null)
      if (!st?.isFile()) continue
      if (st.size > manifest.maxUploadBytes) {
        skipped += 1
        continue
      }
      bytes += st.size
      if (entries.length >= manifest.maxUploadFiles || bytes > manifest.maxUploadBytes) {
        skipped += 1
        continue
      }
      entries.push({ host, name, size: st.size, mtimeMs: st.mtimeMs })
    }
    for (let i = 0; i < entries.length; i += UPLOAD_BATCH_SIZE) {
      const batch = entries.slice(i, i + UPLOAD_BATCH_SIZE)
      const files = await Promise.all(
        batch.map(async e => ({
          path: `${targetBase}/${e.name}`,
          data: await readFile(e.host),
          _mtimeMs: e.mtimeMs,
        })),
      )
      await this.sbx.files.write(
        files.map(f => ({ path: f.path, data: f.data })),
      )
      written += files.length
    }
    if (written > 0) {
      logForDebugging(`remoteSandbox: pushed ${written} upload(s) into box`)
    }
    return { written, skipped }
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

  async ensureSandbox(): Promise<RemoteSandboxHandle> {
    if (this.handle) {
      const alive = await this.handle
        .refreshIdleTimeout(getManifest().idleTimeoutMs)
        .then(() => true)
        .catch(() => false)
      // refreshIdleTimeout only proves the control plane answers; a real
      // expiry surfaces on exec and triggers one transparent rebuild there.
      if (alive) {
        // Pick up any uploads that arrived since the last command.
        await this.handle.pushUploads().catch(() => undefined)
        return this.handle
      }
      await this.handle.destroy().catch(() => undefined)
      this.handle = null
    }
    if (!this.creating) {
      this.creating = this.create().finally(() => {
        this.creating = null
      })
    }
    return this.creating
  }

  private async create(): Promise<E2BSandboxHandle> {
    if (!this.isConfigured()) {
      throw new Error(
        'Remote sandbox is enabled but E2B_API_KEY is not set. ' +
          'Add the key or set SKYE_REMOTE_SANDBOX=off to execute on the host.',
      )
    }
    const manifest = getManifest()
    // One-time template build (data stack) if the account lacks it.
    const template = await ensureSandboxTemplate()
    logForDebugging(
      `remoteSandbox: creating e2b sandbox (template=${template}, idle=${manifest.idleTimeoutMs}ms)`,
    )
    const createOnce = () =>
      Sandbox.create({
        template,
        timeoutMs: manifest.idleTimeoutMs,
        network: buildEgressPolicy(),
      })
    let sbx: Sandbox
    try {
      sbx = await createOnce()
    } catch (error) {
      const msg = errorMessage(error)
      // PR #107 self-heal: a failed build can leave the template name
      // registered WITHOUT a default tag — rebuild once and retry.
      if (/tag '[^']+' does not exist for template/.test(msg)) {
        logForDebugging(
          'remoteSandbox: default tag missing for template — rebuilding once and retrying create',
        )
        await rebuildSandboxTemplate()
        try {
          sbx = await createOnce()
        } catch (retryError) {
          throw new Error(`[remoteSandbox:create] ${errorMessage(retryError)}`)
        }
      } else {
        // Stage-tagged so the tool card shows exactly where it failed
        // (e.g. bad key → auth error, bad template/network → API 400).
        throw new Error(`[remoteSandbox:create] ${msg}`)
      }
    }
    const handle = new E2BSandboxHandle(sbx, sbx.sandboxId, manifest)
    try {
      await ensurePreinstalledPackages(sbx)
      // Blank box: create the empty workspace root (write creates parents).
      await sbx.files.write(`${manifest.workspaceRoot}/.keep`, '')
      await handle.pushUploads()
    } catch (error) {
      await handle.destroy().catch(() => undefined)
      throw new Error(`[remoteSandbox:prepare] ${errorMessage(error)}`)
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
