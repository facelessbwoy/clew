/**
 * Template auto-provisioning (PRs #106, #107).
 *
 * Uses the EXISTING E2B_API_KEY (no new env var): if the manifest template
 * is missing OR unusable, it is built from the embedded Dockerfile (first
 * chat pays a one-time multi-minute build; every later chat is instant).
 * Failures are stage-tagged for the tool card.
 *
 * PR #107 — poisoned-state recovery: a FAILED build still registers the
 * template name/alias but leaves NO usable `default` tag, so the old
 * `Template.exists()` gate skipped rebuilding forever and every create
 * failed with `404: tag 'default' does not exist`. The gate now checks
 * `Template.getInfo().defaultBuild` (absent until a default-tagged build
 * is ready), deletes a broken record, and rebuilds — self-healing the
 * account with no manual cleanup.
 */

import { Template } from 'e2b'
import { errorMessage } from '../utils/errors.js'
import { logForDebugging } from '../utils/debug.js'
import { getManifest } from './manifest.js'
import { DATA_TEMPLATE_DOCKERFILE } from './templateSpec.js'

let building: Promise<string> | null = null

type TemplateState =
  /** usable: a default-tagged build is ready */
  | 'ready'
  /** name exists but has no usable default build (failed/partial build) */
  | 'broken'
  /** no template at this name (or the check itself failed) */
  | 'missing'

async function templateState(name: string): Promise<TemplateState> {
  try {
    const info = await Template.getInfo(name)
    return info.defaultBuild ? 'ready' : 'broken'
  } catch {
    // TemplateNotFoundError, or a transient API error — attempt a build;
    // if the API is truly down the build throws the real error, tagged.
    return 'missing'
  }
}

async function deleteQuiet(name: string): Promise<void> {
  try {
    await Template.delete(name)
  } catch (error) {
    logForDebugging(
      `remoteSandbox: template delete before rebuild failed (continuing): ${errorMessage(error)}`,
    )
  }
}

async function buildTemplate(name: string): Promise<string> {
  logForDebugging(
    `remoteSandbox: building template "${name}" from embedded Dockerfile ` +
      '(one-time, takes a few minutes)…',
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
    throw new Error(`[remoteSandbox:template] ${errorMessage(error)}`)
  }
}

function lockedBuild(run: () => Promise<string>): Promise<string> {
  if (!building) {
    building = run().catch(error => {
      building = null // allow retry on next chat
      throw error
    })
  }
  return building
}

/**
 * Ensure the manifest template exists AND has a ready default build.
 * @returns the template name to pass to Sandbox.create.
 */
export async function ensureSandboxTemplate(): Promise<string> {
  const name = getManifest().template
  if ((await templateState(name)) === 'ready') return name
  return lockedBuild(async () => {
    // Re-check under the lock — another chat may have just finished.
    const state = await templateState(name)
    if (state === 'ready') return name
    if (state === 'broken') {
      logForDebugging(
        `remoteSandbox: template "${name}" exists without a usable default ` +
          'build (failed build residue) — cleaning up and rebuilding',
      )
      await deleteQuiet(name)
    }
    return buildTemplate(name)
  })
}

/**
 * Force a delete + rebuild. Used as the recovery path when
 * Sandbox.create reports the default tag is missing despite the gate.
 */
export async function rebuildSandboxTemplate(): Promise<string> {
  const name = getManifest().template
  return lockedBuild(async () => {
    logForDebugging(`remoteSandbox: forcing rebuild of template "${name}"`)
    await deleteQuiet(name)
    return buildTemplate(name)
  })
}
