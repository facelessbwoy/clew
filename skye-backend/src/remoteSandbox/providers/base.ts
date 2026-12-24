/**
 * Remote sandbox provider contract (PR #102).
 *
 * A provider owns ONE sandbox per backend process (≈ per chat): create it
 * lazily, sync the workspace into it, run commands, refresh the idle
 * timeout, destroy on shutdown. Policy lives one level up (../manifest,
 * ../networkAllowedHosts, ../preInstalledPackages) and is applied by the
 * provider at create time. There is intentionally NO local/host provider —
 * when the remote layer is enabled, commands never execute on the host.
 */

export type RemoteExecParams = {
  command: string
  /** Absolute workspace path — mirrored 1:1 inside the sandbox. */
  cwd: string
  timeoutMs: number
  signal?: AbortSignal
  onStdout?: (data: string) => void
  onStderr?: (data: string) => void
  /** When true, capture $PWD after the command (cwd-tracking parity). */
  trackCwd?: boolean
}

export type RemoteExecResult = {
  exitCode: number
  stdout: string
  stderr: string
  interrupted: boolean
  /** Captured $PWD after the command, when trackCwd was set. */
  cwdAfter?: string
}

export type RemoteSyncResult = {
  written: number
  skipped: number
  truncated: boolean
}

export interface RemoteSandboxHandle {
  readonly id: string
  exec(params: RemoteExecParams): Promise<RemoteExecResult>
  syncWorkspace(root: string): Promise<RemoteSyncResult>
  refreshIdleTimeout(timeoutMs: number): Promise<void>
  destroy(): Promise<void>
}

export interface RemoteSandboxProvider {
  readonly name: string
  isConfigured(): boolean
  /**
   * Ensure a live sandbox exists. `root` is the host directory to sync
   * (must be the SAME path used as exec cwd so remote cwd always exists).
   */
  ensureSandbox(root?: string): Promise<RemoteSandboxHandle>
}
