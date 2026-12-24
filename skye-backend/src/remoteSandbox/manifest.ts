/**
 * Static description of the remote sandbox Skye executes inside (PR #102).
 * The manifest is the single source of truth for template selection,
 * shell, idle lifetime and workspace-sync caps — providers consume it at
 * create time so every provider behaves the same way.
 */

export type SandboxManifest = {
  /** Provider key that must serve this manifest (e.g. 'e2b'). */
  provider: string
  /** Provider template name or ID. Override: SKYE_SANDBOX_TEMPLATE. */
  template: string
  /** argv used to run commands (mirrors the local bash login shell). */
  shell: readonly string[]
  /** Idle lifetime; refreshed after every exec so active chats survive. */
  idleTimeoutMs: number
  /** Workspace-sync caps (guards against pathological trees). */
  maxSyncFiles: number
  maxSyncBytes: number
  maxSyncFileBytes: number
  description: string
}

export const DEFAULT_MANIFEST: SandboxManifest = {
  provider: 'e2b',
  template: 'base',
  shell: ['/bin/bash', '-l', '-c'],
  idleTimeoutMs: 15 * 60 * 1000,
  maxSyncFiles: 3000,
  maxSyncBytes: 64 * 1024 * 1024,
  maxSyncFileBytes: 2 * 1024 * 1024,
  description:
    'Remote execution sandbox: Skye never runs agent commands on the host machine.',
}

export function getManifest(env: NodeJS.ProcessEnv = process.env): SandboxManifest {
  const template = env.SKYE_SANDBOX_TEMPLATE?.trim()
  return template ? { ...DEFAULT_MANIFEST, template } : DEFAULT_MANIFEST
}
