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
import { pwd } from '../utils/cwd.js'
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

  const cwd = pwd()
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
        return {
          stdout: '',
          stderr:
            'Remote sandbox is enabled but E2B_API_KEY is not set. ' +
            'Add the key or set SKYE_REMOTE_SANDBOX=off to execute on the host.',
          code: 126,
          interrupted: false,
        }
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
      return {
        stdout: res.stdout,
        stderr: res.stderr,
        code: res.exitCode,
        interrupted: res.interrupted,
      }
    } catch (error) {
      return {
        stdout: '',
        stderr: errorMessage(error),
        code: 126,
        interrupted: false,
      }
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
