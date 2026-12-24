/**
 * Blank-box path policy for remote-sandbox file tools (PR #106).
 *
 * PURE module (no imports) so it is unit-testable without the SDK.
 *
 * Resolution rules when the remote layer is enabled:
 *   - relative input        → resolved against the sandbox tool cwd
 *                             (current sandbox cd state, else workspaceRoot)
 *   - under workspaceRoot   → allowed as-is (the agent's own files)
 *   - host upload root      → mapped to <workspaceRoot>/uploads/<rel>
 *                             (user attachments flow INTO the box)
 *   - anything else         → rejected: project/host files are invisible
 */

export type SandboxPathInput = {
  /** Current sandbox cwd (already sandbox-resolved). */
  toolCwd: string
  /** Absolute sandbox workspace root. */
  workspaceRoot: string
  /**
   * Absolute uploads root (CLEW_UPLOADS_DIR / tmp fallback). The SAME path
   * exists inside the sandbox (PR #108: uploads are pushed to their host
   * absolute path in the box) so prompt `@<absPath>` references work in
   * both bash and the file tools without translation.
   */
  uploadRoot: string
}

export class SandboxIsolationError extends Error {
  constructor(input: string, workspaceRoot: string) {
    super(
      `Sandbox mode: host path "${input}" is not accessible. ` +
        `The agent workspace is ${workspaceRoot} — use paths under it ` +
        `(relative paths resolve there automatically).`,
    )
    this.name = 'SandboxIsolationError'
  }
}

function expandTilde(p: string, toolCwd: string): string {
  if (p === '~') return toolCwd
  if (p.startsWith('~/')) return `${toolCwd}/${p.slice(2)}`
  return p
}

/** Normalize `.` / `..` segments without touching the filesystem. */
export function normalizeAbsolutePath(p: string): string {
  const isAbs = p.startsWith('/')
  const parts: string[] = []
  for (const seg of p.split('/')) {
    if (!seg || seg === '.') continue
    if (seg === '..') {
      if (parts.length > 0 && parts[parts.length - 1] !== '..') {
        parts.pop()
        continue
      }
      if (isAbs) continue // '/' .. is a no-op
    }
    parts.push(seg)
  }
  return (isAbs ? '/' : '') + parts.join('/')
}

export function isUnder(child: string, parent: string): boolean {
  const c = normalizeAbsolutePath(child)
  const p = normalizeAbsolutePath(parent)
  return c === p || c.startsWith(p.endsWith('/') ? p : `${p}/`)
}

export function resolveSandboxPath(raw: string, s: SandboxPathInput): string {
  const input = expandTilde(String(raw ?? '').trim(), s.toolCwd)
  if (!input) throw new SandboxIsolationError(String(raw), s.workspaceRoot)

  if (!input.startsWith('/')) {
    // Relative → always the sandbox cwd (never the host project).
    return normalizeAbsolutePath(`${s.toolCwd}/${input}`)
  }

  const abs = normalizeAbsolutePath(input)

  if (isUnder(abs, s.workspaceRoot)) return abs

  // Upload zone: identical path inside the box (pushed there at ensure) —
  // return as-is so bash `ls /tmp/clew-uploads/...` and FileRead agree.
  if (s.uploadRoot && isUnder(abs, s.uploadRoot)) return abs

  // Blank box: any other host path (the Skye repo, /etc, other users' data)
  // is invisible by design.
  throw new SandboxIsolationError(raw, s.workspaceRoot)
}

/**
 * True when the path belongs to the sandbox (workspace OR upload zone).
 * Used to keep host validation (realpath, project-cwd enforcement) away
 * from paths that only exist inside the box (PR #108). Omit `uploadRoot`
 * for workspace-only checks (e.g. the write-back mirror).
 */
export function isSandboxWorkspacePath(
  path: string,
  workspaceRoot: string,
  uploadRoot?: string,
): boolean {
  if (!path?.startsWith('/')) return false
  if (isUnder(path, workspaceRoot)) return true
  return uploadRoot ? isUnder(path, uploadRoot) : false
}
