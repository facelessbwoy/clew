/**
 * Static description of the remote sandbox Skye executes inside (PR #102,
 * reworked for blank-box isolation in PR #106).
 *
 * BLANK BOX: the host project is NEVER synced. Every bash command starts in
 * `workspaceRoot` inside the sandbox and file tools operate on sandbox paths
 * only — users of a hosted deployment cannot see the Skye source tree.
 */

export type SandboxManifest = {
  /** Provider key that must serve this manifest (e.g. 'e2b'). */
  provider: string
  /**
   * Provider template name. Default is the custom data-handling template
   * auto-built on first use from templateSpec.ts (see template.ts) — no
   * extra env var required. Override: SKYE_SANDBOX_TEMPLATE.
   */
  template: string
  /** argv used to run commands (mirrors the local bash login shell). */
  shell: readonly string[]
  /** Absolute workspace root INSIDE the sandbox — home for all work. */
  workspaceRoot: string
  /** Subdir of workspaceRoot where host uploads are pushed. */
  uploadsSubdir: string
  /** Idle lifetime; refreshed after every exec so active chats survive. */
  idleTimeoutMs: number
  /** Caps for the one-way host→sandbox upload push (NOT the repo). */
  maxUploadFiles: number
  maxUploadBytes: number
  description: string
}

export const DEFAULT_MANIFEST: SandboxManifest = {
  provider: 'e2b',
  template: 'skye-data',
  shell: ['/bin/bash', '-l', '-c'],
  workspaceRoot: '/home/user/skye',
  uploadsSubdir: 'uploads',
  idleTimeoutMs: 15 * 60 * 1000,
  maxUploadFiles: 1000,
  maxUploadBytes: 512 * 1024 * 1024,
  description:
    'Blank-box remote execution sandbox: Skye never runs agent commands on ' +
    'the host machine and never exposes the host project to the agent.',
}

export function getManifest(env: NodeJS.ProcessEnv = process.env): SandboxManifest {
  const template = env.SKYE_SANDBOX_TEMPLATE?.trim()
  return template ? { ...DEFAULT_MANIFEST, template } : DEFAULT_MANIFEST
}
