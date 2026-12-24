/**
 * PDF page tools inside the sandbox (PR #108).
 *
 * Host containers (Render) have no poppler, so the host `pdftoppm`/
 * `pdfinfo` pipeline fails with "pdftoppm is not installed". The
 * `skye-data` template ships poppler-utils — run the tools IN the box and
 * fetch the rendered JPEGs back to the host tool-results dir, returning
 * the exact shape the existing FileRead renderer consumes.
 */

import { randomUUID } from 'crypto'
import { mkdirSync, writeFileSync } from 'fs'
import { join } from 'path'
import { PDF_MAX_EXTRACT_SIZE } from '../constants/apiLimits.js'
import { errorMessage } from '../utils/errors.js'
import { formatFileSize } from '../utils/format.js'
import type { PDFExtractPagesResult, PDFResult } from '../utils/pdf.js'
import { getToolResultsDir } from '../utils/toolResultStorage.js'
import { getToolFs, shq } from './fs.js'
import { getRemoteSandboxProvider } from './provider.js'
import {
  buildPdfinfoCommand,
  buildPdftoppmCommand,
  parsePdfInfoPages,
} from './shellCmd.js'

async function sandboxHandle() {
  const provider = await getRemoteSandboxProvider()
  return provider.ensureSandbox()
}

/** Page count via sandbox `pdfinfo` — null on any failure (host parity). */
export async function getPDFPageCountViaSandbox(
  filePath: string,
): Promise<number | null> {
  try {
    const handle = await sandboxHandle()
    const res = await handle.exec({
      command: buildPdfinfoCommand(filePath),
      cwd: '/',
      timeoutMs: 15_000,
      trackCwd: false,
    })
    if (res.exitCode !== 0) return null
    return parsePdfInfoPages(res.stdout)
  } catch {
    return null
  }
}

/** Render PDF pages with sandbox `pdftoppm`; JPEGs land on the host. */
export async function extractPDFPagesViaSandbox(
  filePath: string,
  options?: { firstPage?: number; lastPage?: number },
): Promise<PDFResult<PDFExtractPagesResult>> {
  let remoteDir: string | undefined
  try {
    const fs = getToolFs()
    const stats = await fs.stat(filePath)
    const originalSize = stats.size
    if (originalSize === 0) {
      return {
        success: false,
        error: { reason: 'empty', message: `PDF file is empty: ${filePath}` },
      }
    }
    if (originalSize > PDF_MAX_EXTRACT_SIZE) {
      return {
        success: false,
        error: {
          reason: 'too_large',
          message: `PDF file exceeds maximum allowed size for text extraction (${formatFileSize(PDF_MAX_EXTRACT_SIZE)}).`,
        },
      }
    }

    const handle = await sandboxHandle()
    remoteDir = `/tmp/skye-pdf-${randomUUID()}`
    const prefix = `${remoteDir}/page`
    const command =
      `mkdir -p ${shq(remoteDir)} && ` +
      buildPdftoppmCommand(filePath, prefix, options)
    const res = await handle.exec({
      command,
      cwd: '/',
      timeoutMs: 120_000,
      trackCwd: false,
    })

    if (res.exitCode !== 0) {
      const stderr = res.stderr || res.stdout
      if (/password/i.test(stderr)) {
        return {
          success: false,
          error: {
            reason: 'password_protected',
            message:
              'PDF is password-protected. Please provide an unprotected version.',
          },
        }
      }
      if (/damaged|corrupt|invalid/i.test(stderr)) {
        return {
          success: false,
          error: { reason: 'corrupted', message: 'PDF file is corrupted or invalid.' },
        }
      }
      return {
        success: false,
        error: { reason: 'unknown', message: `pdftoppm failed: ${stderr}` },
      }
    }

    const entries = (await handle.files.list(remoteDir)) as {
      name: string
      type?: string
    }[]
    const imageNames = entries
      .filter(e => e.name.endsWith('.jpg') && (e.type ?? 'file') === 'file')
      .map(e => e.name)
      .sort()
    if (imageNames.length === 0) {
      return {
        success: false,
        error: {
          reason: 'corrupted',
          message: 'pdftoppm produced no output pages. The PDF may be invalid.',
        },
      }
    }

    const outputDir = join(getToolResultsDir(), `pdf-${randomUUID()}`)
    mkdirSync(outputDir, { recursive: true })
    for (const name of imageNames) {
      const bytes = await handle.files.read(`${remoteDir}/${name}`, {
        format: 'bytes',
      })
      writeFileSync(join(outputDir, name), Buffer.from(bytes))
    }
    void handle.files.remove(remoteDir).catch(() => undefined)

    return {
      success: true,
      data: {
        type: 'parts',
        file: {
          filePath,
          originalSize,
          outputDir,
          count: imageNames.length,
        },
      },
    }
  } catch (e) {
    return {
      success: false,
      error: { reason: 'unknown', message: errorMessage(e) },
    }
  }
}
