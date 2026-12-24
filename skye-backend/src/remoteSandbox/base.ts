/**
 * Remote sandbox facade (PR #102).
 *
 * Shell.ts branches here before spawning anything: when the layer is
 * enabled, `remoteExec` runs the command inside the provider sandbox and
 * returns the SAME ShellCommand shape BashTool already consumes (result,
 * kill, status, taskOutput, progress). Nothing executes on the host.
 */

import { generateTaskId } from '../Task.js'
import { errorMessage } from '../utils/errors.js'
import { logForDebugging } from '../utils/debug.js'
import { toolCwd } from './fs.js'
import {
  createAbortedCommand,
  type ExecResult,
  type ShellCommand,
} from '../utils/ShellCommand.js'
import { TaskOutput } from '../utils/task/TaskOutput.js'
import { getRemoteSandboxProvider, isRemoteSandboxEnabled } from './provider.js'

export { isRemoteSandboxEnabled } from './provider.js'

export type RemoteExecArgs = {
  command: string
  abortSignal: AbortSignal
  timeoutMs: number
  onProgress?: (
    lastLines: string,
    allLines: string,
    totalLines: number,
    totalBytes: number,
    isIncomplete: boolean,
  ) => void
  preventCwdChanges?: boolean
  onStdout?: (data: string) => void
  /** Applied when the sandbox reports a changed $PWD (local-parity hook). */
  onCwdAfter?: (newCwd: string) => void
}

export async function remoteExec(args: RemoteExecArgs): Promise<ShellCommand> {
  if (args.abortSignal.aborted) return createAbortedCommand()

  // Blank box: commands start in the sandbox workspace, never the host repo.
  const cwd = toolCwd()
  const taskId = generateTaskId('remote_bash')
  const taskOutput = new TaskOutput(taskId, args.onProgress ?? null)

  // Own controller so kill() works even when the caller's signal never fires.
  const controller = new AbortController()
  const forwardAbort = () => controller.abort()
  args.abortSignal.addEventListener('abort', forwardAbort, { once: true })

  let status: ShellCommand['status'] = 'running'

  const result: Promise<ExecResult> = (async (): Promise<ExecResult> => {
    try {
      const provider = await getRemoteSandboxProvider()
      if (!provider.isConfigured()) {
        const msg =
          'Remote sandbox is enabled but E2B_API_KEY is not set in the ' +
          'backend process environment. Set E2B_API_KEY where the server ' +
          'runs (e.g. Render env vars — .env files are NOT loaded) or set ' +
          'SKYE_REMOTE_SANDBOX=off to execute on the host.'
        logForDebugging(`remoteSandbox: ${msg}`)
        // stdout carries the message too — BashTool reads ONLY result.stdout.
        return { stdout: msg, stderr: msg, code: 126, interrupted: false }
      }
      const handle = await provider.ensureSandbox()
      const res = await handle.exec({
        command: args.command,
        cwd,
        timeoutMs: args.timeoutMs,
        signal: controller.signal,
        trackCwd: !args.preventCwdChanges,
        onStdout: data => {
          taskOutput.writeStdout(data)
          args.onStdout?.(data)
        },
        onStderr: data => {
          taskOutput.writeStderr(data)
        },
      })
      if (res.cwdAfter && !args.preventCwdChanges) {
        try {
          args.onCwdAfter?.(res.cwdAfter)
        } catch {
          // Path only exists inside the sandbox — keep the host cwd.
        }
      }
      // CONTRACT: BashTool reads ONLY result.stdout (local exec merges the
      // stderr fd into stdout — "stderr is interleaved in stdout"). A remote
      // failure must surface its message in stdout or the tool card shows a
      // bare "Exit code 126" with no explanation.
      const merged =
        res.stdout && res.stderr
          ? `${res.stdout}\n${res.stderr}`
          : res.stdout || res.stderr
      return {
        stdout: merged,
        stderr: res.stderr,
        code: res.exitCode,
        interrupted: res.interrupted,
      }
    } catch (error) {
      const msg = errorMessage(error)
      logForDebugging(`remoteSandbox exec failed: ${msg}`)
      // Same merged-fd contract as above: the message must be visible.
      return { stdout: msg, stderr: msg, code: 126, interrupted: false }
    } finally {
      args.abortSignal.removeEventListener('abort', forwardAbort)
      status = 'completed'
    }
  })()

  return {
    background: () => false,
    result,
    kill: () => {
      controller.abort()
      status = 'killed'
    },
    get status() {
      return status
    },
    cleanup: () => undefined,
    taskOutput,
  }
}
