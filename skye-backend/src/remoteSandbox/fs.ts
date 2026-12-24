/**
 * Blank-box file-tool facade (PR #106).
 *
 * When the remote layer is enabled, the six file tools (Read/Write/Edit/
 * Notebook/Glob/Grep) route through this module instead of host fs:
 *
 *   - paths   → pathPolicy.ts (sandbox workspace only; uploads mapped in;
 *               host/project paths rejected with SandboxIsolationError)
 *   - content → the chat's e2b sandbox Filesystem API
 *   - search  → `rg` executed INSIDE the sandbox (same flags/output shape
 *               as the host ripgrep path, so tool parsing is unchanged)
 *   - PDFs    → bytes materialized to a host temp file (extension + mtime
 *               preserved) so the existing pdfjs/poppler pipeline runs
 *               unmodified; temp files are cache-keyed by path|mtime|size
 *
 * Host mode (no key / SKYE_REMOTE_SANDBOX=off): every helper delegates to
 * the existing host implementations — zero behavior change.
 *
 * SYNC fs operations on the remote implementation throw: file tools were
 * converted to the async twins below; a throw means a missed call site.
 */

import { createHash } from 'crypto'
import { mkdirSync, statSync, utimesSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { basename, dirname, join } from 'path'
import type * as fs from 'fs'
import { getFsImplementation, type FsOperations } from '../utils/fsOperations.js'
import { pwd } from '../utils/cwd.js'
import {
  detectEncodingForResolvedPath,
  detectLineEndingsForString,
  readFileSyncWithMetadata,
  type LineEndingType,
} from '../utils/fileRead.js'
import { getFileModificationTimeAsync, writeTextContent } from '../utils/file.js'
import { getManifest } from './manifest.js'
import { getRemoteSandboxProvider, isRemoteSandboxEnabled } from './provider.js'
import {
  isSandboxWorkspacePath,
  resolveSandboxPath,
} from './pathPolicy.js'

// ── mode / cwd / paths ─────────────────────────────────────────────────────

export function remoteFileMode(): boolean {
  return isRemoteSandboxEnabled()
}

function uploadRoot(): string {
  return (
    process.env.CLEW_UPLOADS_DIR?.trim() ||
    join(tmpdir(), 'clew-uploads')
  )
}

/** Cwd for tool path resolution: sandbox state when remote, else host pwd. */
export function toolCwd(): string {
  if (!remoteFileMode()) return pwd()
  const root = getManifest().workspaceRoot
  const current = pwd()
  return isSandboxWorkspacePath(current, root) ? current : root
}

/** Resolve a tool input path (host expandPath in host mode; policy in remote). */
export function resolveToolPath(input: string): string {
  if (!remoteFileMode()) {
    // Lazy import avoids a cycle: path.ts → cwd → bootstrap (host only).
    return expandPathHost(input)
  }
  return resolveSandboxPath(input, {
    toolCwd: toolCwd(),
    workspaceRoot: getManifest().workspaceRoot,
    uploadRoot: uploadRoot(),
    uploadsSubdir: getManifest().uploadsSubdir,
  })
}

import { expandPath as expandPathHost } from '../utils/path.js'

// ── e2b plumbing ───────────────────────────────────────────────────────────

async function sandboxFs() {
  const provider = await getRemoteSandboxProvider()
  const handle = await provider.ensureSandbox()
  return handle
}

function enoentIfMissing(error: unknown, path: string): never {
  const name = (error as { name?: string; code?: string })?.name ?? ''
  const code = (error as { code?: string })?.code ?? ''
  if (
    name === 'FileNotFoundError' ||
    code === 'FileNotFoundError' ||
    code === 'ENOENT' ||
    /not found|no such file/i.test(String((error as Error)?.message ?? ''))
  ) {
    const e = new Error(`ENOENT: no such file or directory, open '${path}'`)
    ;(e as NodeJS.ErrnoException).code = 'ENOENT'
    throw e
  }
  throw error
}

type EntryLike = {
  name: string
  type?: string
  path: string
  size: number | bigint
  mode: number
  modifiedTime?: { seconds?: number | string; nanos?: number }
}

function entryMtimeMs(entry: EntryLike): number {
  const ts = entry.modifiedTime
  if (!ts) return 0
  const seconds = Number(ts.seconds ?? 0)
  const nanos = Number(ts.nanos ?? 0)
  return seconds * 1000 + nanos / 1e6
}

function makeStats(entry: EntryLike, path: string): fs.Stats {
  const isDir = entry.type === 'directory'
  const isLink = entry.type === 'symlink'
  const mtimeMs = entryMtimeMs(entry)
  const size = Number(entry.size ?? 0)
  const mode = entry.mode ?? (isDir ? 0o755 : 0o644)
  const base = {
    size,
    mode,
    mtimeMs,
    atimeMs: mtimeMs,
    ctimeMs: mtimeMs,
    birthtimeMs: mtimeMs,
    blksize: 4096,
    blocks: Math.ceil(size / 4096),
    dev: 0,
    ino: 0,
    uid: 0,
    gid: 0,
    rdev: 0,
    nlink: isDir ? 2 : 1,
    path,
    isFile: () => !isDir && !isLink,
    isDirectory: () => isDir,
    isSymbolicLink: () => isLink,
    isBlockDevice: () => false,
    isCharacterDevice: () => false,
    isFIFO: () => false,
    isSocket: () => false,
  }
  return base as unknown as fs.Stats
}

function makeDirent(entry: EntryLike): fs.Dirent {
  const isDir = entry.type === 'directory'
  const isLink = entry.type === 'symlink'
  return {
    name: entry.name,
    parentPath: dirname(entry.path),
    path: dirname(entry.path),
    isFile: () => !isDir && !isLink,
    isDirectory: () => isDir,
    isSymbolicLink: () => isLink,
    isBlockDevice: () => false,
    isCharacterDevice: () => false,
    isFIFO: () => false,
    isSocket: () => false,
  } as unknown as fs.Dirent
}

function syncRemote(op: string): never {
  throw new Error(
    `remote sandbox: synchronous fs operation "${op}" is not available ` +
      'in sandbox mode (PR #106). This call site must use the async twin.',
  )
}

/** Remote FsOperations: async methods backed by e2b; sync methods throw. */
const REMOTE_FS: FsOperations = {
  cwd: () => toolCwd(),
  existsSync: () => syncRemote('existsSync'),
  statSync: () => syncRemote('statSync'),
  lstatSync: () => syncRemote('lstatSync'),
  readFileSync: () => syncRemote('readFileSync'),
  readFileBytesSync: () => syncRemote('readFileBytesSync'),
  readSync: () => syncRemote('readSync'),
  appendFileSync: () => syncRemote('appendFileSync'),
  copyFileSync: () => syncRemote('copyFileSync'),
  unlinkSync: () => syncRemote('unlinkSync'),
  renameSync: () => syncRemote('renameSync'),
  linkSync: () => syncRemote('linkSync'),
  symlinkSync: () => syncRemote('symlinkSync'),
  readlinkSync: () => syncRemote('readlinkSync'),
  realpathSync: () => syncRemote('realpathSync'),
  mkdirSync: () => syncRemote('mkdirSync'),
  readdirSync: () => syncRemote('readdirSync'),
  readdirStringSync: () => syncRemote('readdirStringSync'),
  isDirEmptySync: () => syncRemote('isDirEmptySync'),
  rmdirSync: () => syncRemote('rmdirSync'),
  rmSync: () => syncRemote('rmSync'),
  createWriteStream: () => syncRemote('createWriteStream'),

  async stat(path: string): Promise<fs.Stats> {
    const sbx = await sandboxFs()
    try {
      if (!(await sbx.files.exists(path))) {
        enoentIfMissing(new Error('missing'), path)
      }
      const parent = dirname(path) || '/'
      if (parent === path) {
        // Root: synthesize directory stats.
        return makeStats(
          { name: '/', type: 'directory', path, size: 0, mode: 0o755 },
          path,
        )
      }
      const entries = (await sbx.files.list(parent)) as EntryLike[]
      const entry = entries.find(e => e.name === basename(path))
      if (!entry) enoentIfMissing(new Error('missing'), path)
      return makeStats(entry!, path)
    } catch (error) {
      return enoentIfMissing(error, path)
    }
  },

  async readdir(path: string): Promise<fs.Dirent[]> {
    const sbx = await sandboxFs()
    try {
      const entries = (await sbx.files.list(path)) as EntryLike[]
      return entries.map(makeDirent)
    } catch (error) {
      return enoentIfMissing(error, path)
    }
  },

  async readFile(path: string, options: { encoding: BufferEncoding }): Promise<string> {
    const sbx = await sandboxFs()
    try {
      return await sbx.files.read(path, { format: 'text' })
    } catch (error) {
      return enoentIfMissing(error, path)
    }
  },

  async readFileBytes(path: string, maxBytes?: number): Promise<Buffer> {
    const sbx = await sandboxFs()
    try {
      const data = await sbx.files.read(path, { format: 'bytes' })
      const buf = Buffer.isBuffer(data)
        ? data
        : Buffer.from(data as Uint8Array)
      return maxBytes !== undefined && buf.length > maxBytes
        ? buf.subarray(0, maxBytes)
        : buf
    } catch (error) {
      return enoentIfMissing(error, path)
    }
  },

  async mkdir(path: string): Promise<void> {
    const sbx = await sandboxFs()
    try {
      await sbx.files.makeDir(path)
    } catch (error) {
      // Idempotent: existing dir is fine (parity with host mkdir -p).
      if (!/exist/i.test(String((error as Error)?.message ?? ''))) {
        throw error
      }
    }
  },

  async rename(oldPath: string, newPath: string): Promise<void> {
    const sbx = await sandboxFs()
    await sbx.files.rename(oldPath, newPath)
  },

  async unlink(path: string): Promise<void> {
    const sbx = await sandboxFs()
    try {
      await sbx.files.remove(path)
    } catch (error) {
      enoentIfMissing(error, path)
    }
  },

  async rmdir(path: string): Promise<void> {
    return this.unlink(path)
  },

  async rm(path: string, options?: { recursive?: boolean; force?: boolean }): Promise<void> {
    if (options?.recursive) {
      throw new Error('remote sandbox: recursive rm is not supported (PR #106)')
    }
    return this.unlink(path)
  },
}

/** The filesystem file tools should use (remote box or host, by mode). */
export function getToolFs(): FsOperations {
  return remoteFileMode() ? REMOTE_FS : getFsImplementation()
}

// ── async twins used by the file tools ────────────────────────────────────

export type FileMetadata = {
  content: string
  encoding: BufferEncoding
  lineEndings: LineEndingType
}

/** Read file content + encoding/line-ending metadata (remote-aware). */
export async function readFileWithMetadataAsync(path: string): Promise<FileMetadata> {
  if (!remoteFileMode()) return readFileSyncWithMetadata(path)
  const fsImpl = getToolFs()
  const raw = await fsImpl.readFile(path, { encoding: 'utf8' })
  const encoding = detectEncodingForResolvedPath(path)
  const lineEndings = detectLineEndingsForString(raw.slice(0, 4096))
  return {
    content: raw.replaceAll('\r\n', '\n'),
    encoding,
    lineEndings,
  }
}

/** mtime (floor ms) — remote-aware; host mode reuses the existing util. */
export async function getFileModTimeAsync(path: string): Promise<number> {
  if (!remoteFileMode()) return getFileModificationTimeAsync(path)
  const stats = await getToolFs().stat(path)
  return Math.floor(stats.mtimeMs)
}

function applyEndings(content: string, endings: LineEndingType): string {
  if (endings === 'CRLF') {
    return content.replaceAll('\r\n', '\n').split('\n').join('\r\n')
  }
  return content
}

/**
 * Write tool content (remote-aware). In sandbox mode the bytes land in the
 * box AND are mirrored to `<host cwd>/skye-workspace/<rel>` so the user's
 * Workspace Manager shows delivered files (write-back is one-way out).
 */
export async function writeToolContentAsync(
  path: string,
  content: string,
  encoding: BufferEncoding,
  endings: LineEndingType,
): Promise<void> {
  if (!remoteFileMode()) {
    writeTextContent(path, content, encoding, endings)
    return
  }
  const toWrite = applyEndings(content, endings)
  const sbx = await sandboxFs()
  await sbx.files.write(path, toWrite)
  // Write-back mirror for the user (host workspace view).
  try {
    const root = getManifest().workspaceRoot
    if (isSandboxWorkspacePath(path, root)) {
      const rel = path.slice(root.length + 1)
      const hostPath = join(process.cwd(), 'skye-workspace', rel)
      mkdirSync(dirname(hostPath), { recursive: true })
      writeFileSync(hostPath, toWrite, { encoding })
    }
  } catch {
    // Mirror is best-effort — the sandbox remains the source of truth.
  }
}

// ── materialize (PDF / large reads via the existing host pipelines) ───────

const materialized = new Map<string, { tmpPath: string; mtimeMs: number }>()
const MATERIALIZE_CAP = 64

/**
 * Ensure the file exists as a HOST temp file (extension + remote mtime
 * preserved) so host-only pipelines (readPDF, extractPDFPages,
 * readFileInRange) work on sandbox files. Host mode: identity.
 */
export async function materializeToolFile(path: string): Promise<string> {
  if (!remoteFileMode()) return path
  const stats = await getToolFs().stat(path)
  const key = `${path}|${Math.floor(stats.mtimeMs)}|${stats.size}`
  const hit = materialized.get(key)
  if (hit) {
    try {
      statSync(hit.tmpPath)
      return hit.tmpPath
    } catch {
      materialized.delete(key)
    }
  }
  const bytes = await getToolFs().readFileBytes(path)
  const hash = createHash('sha1').update(key).digest('hex').slice(0, 16)
  const dir = join(tmpdir(), 'skye-remote', hash)
  const tmpPath = join(dir, basename(path) || 'file.bin')
  mkdirSync(dir, { recursive: true })
  writeFileSync(tmpPath, bytes)
  const mtimeSec = Math.floor(stats.mtimeMs / 1000)
  try {
    utimesSync(tmpPath, new Date(mtimeSec * 1000), new Date(mtimeSec * 1000))
  } catch {
    // utimes best-effort
  }
  if (materialized.size >= MATERIALIZE_CAP) {
    const first = materialized.keys().next().value
    if (first) materialized.delete(first)
  }
  materialized.set(key, { tmpPath, mtimeMs: stats.mtimeMs })
  return tmpPath
}

// ── remote search (same output shape as host ripgrep) ─────────────────────

/** shell-quote one argument (POSIX). */
export function shq(arg: string): string {
  if (arg.length === 0) return "''"
  if (/^[A-Za-z0-9_@%+=:,./-]+$/.test(arg)) return arg
  return `'${arg.replaceAll("'", `'\\''`)}'`
}

/**
 * PURE: build the in-sandbox rg command for GrepTool — identical flags to
 * the host ripGrep path so downstream parsing is unchanged.
 */
export function buildRipgrepCommand(args: string[], target: string): string {
  return `rg ${args.map(shq).join(' ')} ${shq(target)}`
}

/**
 * PURE: build the in-sandbox `rg --files` command for GlobTool.
 * Runs with cwd = searchDir; prints searchDir-relative paths.
 */
export function buildGlobFilesCommand(pattern: string): string {
  return `rg --files --hidden --max-columns 4096 -g ${shq(pattern)}`
}

/** GrepTool remote twin of ripGrep(): stdout lines, exit 1 → []. */
export async function remoteRipGrep(
  args: string[],
  target: string,
  abortSignal: AbortSignal,
): Promise<string[]> {
  const command = buildRipgrepCommand(args, target)
  const sbx = await sandboxFs()
  const res = await sbx.exec({
    command,
    cwd: toolCwd(),
    timeoutMs: 120_000,
    signal: abortSignal,
    trackCwd: false,
  })
  if (res.exitCode === 0) {
    return res.stdout
      .trim()
      .split('\n')
      .map(line => line.replace(/\r$/, ''))
      .filter(Boolean)
  }
  if (res.exitCode === 1) return [] // rg: no matches
  throw new Error(
    `remote rg failed (exit ${res.exitCode}): ${res.stderr || res.stdout}`,
  )
}

/** GlobTool remote twin of glob(): rg --files with the same pattern. */
export async function remoteGlobFiles(
  pattern: string,
  searchDir: string,
  limit: number,
  abortSignal: AbortSignal,
): Promise<{ files: string[]; truncated: boolean }> {
  const command = buildGlobFilesCommand(pattern)
  const sbx = await sandboxFs()
  const res = await sbx.exec({
    command,
    cwd: searchDir,
    timeoutMs: 120_000,
    signal: abortSignal,
    trackCwd: false,
  })
  if (res.exitCode !== 0 && res.exitCode !== 1) {
    throw new Error(
      `remote glob failed (exit ${res.exitCode}): ${res.stderr || res.stdout}`,
    )
  }
  const all = res.stdout
    .trim()
    .split('\n')
    .filter(Boolean)
    .map(line => (line.startsWith('/') ? line : join(searchDir, line)))
  const truncated = all.length > limit
  return { files: truncated ? all.slice(0, limit) : all, truncated }
}
