import { existsSync } from 'fs'
import { basename, dirname, join } from 'path'

/** Canonical memory filenames, primary first (SKEW.md is our default). */
export const MEMORY_FILE_CANDIDATES = ['SKEW.md', 'CLAUDE.md', 'AGENTS.md'] as const
export const LOCAL_MEMORY_FILE_CANDIDATES = ['SKEW.local.md', 'CLAUDE.local.md'] as const

/**
 * Resolve an existing memory file next to `primaryPath`, trying
 * SKEW.md -> CLAUDE.md -> AGENTS.md (or the local variants). Falls back to
 * `primaryPath` when none exist, so write/create flows get SKEW.md by default.
 */
export function resolveExistingMemoryPath(primaryPath: string): string {
  if (existsSync(primaryPath)) return primaryPath
  const dir = dirname(primaryPath)
  const primary = basename(primaryPath)
  const candidates = primary.endsWith('.local.md')
    ? LOCAL_MEMORY_FILE_CANDIDATES
    : MEMORY_FILE_CANDIDATES
  for (const name of candidates) {
    if (name === primary) continue
    const candidate = join(dir, name)
    if (existsSync(candidate)) return candidate
  }
  return primaryPath
}
