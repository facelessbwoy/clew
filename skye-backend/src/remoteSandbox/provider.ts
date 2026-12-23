/**
 * Remote sandbox registry (PR #102).
 *
 * The layer is enabled when an E2B API key is present, unless explicitly
 * toggled:
 *
 *   SKYE_REMOTE_SANDBOX=off   → always host execution (even with a key)
 *   SKYE_REMOTE_SANDBOX=on    → force remote (fails at create without key)
 *
 * The concrete provider is loaded lazily via dynamic import so this module
 * stays free of runtime dependencies (unit-testable without the SDK).
 */

import type { RemoteSandboxProvider } from './providers/base.js'

export function isRemoteSandboxEnabled(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const flag = env.SKYE_REMOTE_SANDBOX?.trim().toLowerCase()
  if (flag === 'off' || flag === '0' || flag === 'false') return false
  if (flag === 'on' || flag === '1' || flag === 'true') return true
  return Boolean(env.E2B_API_KEY?.trim())
}

let providerPromise: Promise<RemoteSandboxProvider> | null = null

export async function getRemoteSandboxProvider(): Promise<RemoteSandboxProvider> {
  if (!providerPromise) {
    providerPromise = import('./providers/e2b/e2bSandbox.js').then(
      mod => new mod.E2BSandboxProvider() as RemoteSandboxProvider,
    )
  }
  return providerPromise
}

/** Test hook — drops the cached provider. */
export function resetRemoteSandboxProviderForTests(): void {
  providerPromise = null
}
