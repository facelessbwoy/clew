/**
 * Template auto-provisioning (PR #106).
 *
 * Uses the EXISTING E2B_API_KEY (no new env var): if the manifest template
 * is missing from the account, it is built once from the embedded Dockerfile
 * (first chat pays a one-time multi-minute build; every later chat is
 * instant). Failures are stage-tagged for the tool card.
 */

import { Template } from 'e2b'
import { errorMessage } from '../utils/errors.js'
import { logForDebugging } from '../utils/debug.js'
import { getManifest } from './manifest.js'
import { DATA_TEMPLATE_DOCKERFILE } from './templateSpec.js'

let building: Promise<string> | null = null

/**
 * Ensure the manifest template exists in the account.
 * @returns the template name to pass to Sandbox.create.
 */
export async function ensureSandboxTemplate(): Promise<string> {
  const name = getManifest().template
  if (await Template.exists(name).catch(() => false)) return name

  if (!building) {
    building = (async () => {
      logForDebugging(
        `remoteSandbox: template "${name}" not found — building from embedded ` +
          'Dockerfile (one-time, takes a few minutes)…',
      )
      try {
        const info = await Template.build(
          Template().fromDockerfile(DATA_TEMPLATE_DOCKERFILE),
          name,
        )
        logForDebugging(
          `remoteSandbox: template "${name}" built (templateId=${info.templateId})`,
        )
        return info.name || name
      } catch (error) {
        building = null // allow retry on next chat
        throw new Error(`[remoteSandbox:template] ${errorMessage(error)}`)
      }
    })()
  }
  return building
}
