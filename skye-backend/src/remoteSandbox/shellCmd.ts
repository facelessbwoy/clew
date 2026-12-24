/**
 * Pure shell-command builders for sandbox-side tools (PR #108).
 * No imports — unit-testable without the SDK or fs chain.
 */

/** shell-quote one argument (POSIX). */
export function shq(arg: string): string {
  if (arg.length === 0) return "''"
  if (/^[A-Za-z0-9_@%+=:,./-]+$/.test(arg)) return arg
  return `'${arg.replaceAll("'", `'\\''`)}'`
}

/** `pdfinfo` for a sandbox PDF (page count). */
export function buildPdfinfoCommand(filePath: string): string {
  return `pdfinfo ${shq(filePath)}`
}

/** `pdftoppm` JPEG page render — same flags as the host pipeline. */
export function buildPdftoppmCommand(
  filePath: string,
  prefix: string,
  options?: { firstPage?: number; lastPage?: number },
): string {
  const args = ['-jpeg', '-r', '100']
  if (options?.firstPage) args.push('-f', String(options.firstPage))
  if (options?.lastPage && options.lastPage !== Infinity) {
    args.push('-l', String(options.lastPage))
  }
  args.push(filePath, prefix)
  return `pdftoppm ${args.map(shq).join(' ')}`
}

/** Parse `Pages: N` from pdfinfo stdout (null when unknown). */
export function parsePdfInfoPages(stdout: string): number | null {
  const match = /^Pages:\s+(\d+)/m.exec(stdout)
  if (!match) return null
  const count = parseInt(match[1]!, 10)
  return isNaN(count) ? null : count
}
