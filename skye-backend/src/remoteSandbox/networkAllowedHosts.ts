/**
 * Outbound network policy for remote sandboxes (PR #102).
 *
 * Default posture is an ALLOWLIST of package registries, source hosts and
 * system-package mirrors — enough for real dev work (npm/pip/go/crates,
 * git clones, apt) without giving the sandbox open egress.
 *
 * Env overrides:
 *   SKYE_SANDBOX_NETWORK=open           → allow all egress (policy off)
 *   SKYE_SANDBOX_ALLOWED_HOSTS=a.b,*.c  → replace the default list
 */

export const DEFAULT_ALLOWED_HOSTS: readonly string[] = [
  // Package registries + their CDNs
  'registry.npmjs.org',
  'npmjs.org',
  'registry.npmjs.com',
  'pypi.org',
  'files.pythonhosted.org',
  'pypi.python.org',
  'proxy.golang.org',
  'golang.org',
  'sum.golang.org',
  'crates.io',
  'static.crates.io',
  'index.crates.io',
  // Source hosts
  'github.com',
  'api.github.com',
  'codeload.github.com',
  'raw.githubusercontent.com',
  'objects.githubusercontent.com',
  'gist.githubusercontent.com',
  // System package mirrors
  'deb.debian.org',
  'security.debian.org',
  'archive.ubuntu.com',
  'security.ubuntu.com',
  'api.snapcraft.io',
  // Common CDNs used by dev tooling
  'cdn.jsdelivr.net',
  'unpkg.com',
  'esm.sh',
  // Loopback — services started INSIDE the sandbox talk to each other.
  // (IPv4 only: the API's allowOut validator documents CIDR / bare IPv4 /
  //  domain entries; an IPv6 literal like ::1 risks a 400 on create.)
  '127.0.0.1',
]

export type NetworkPolicy =
  | { mode: 'open' }
  | { mode: 'allowlist'; hosts: readonly string[] }

export function resolveNetworkPolicy(
  env: NodeJS.ProcessEnv = process.env,
): NetworkPolicy {
  if (env.SKYE_SANDBOX_NETWORK?.trim().toLowerCase() === 'open') {
    return { mode: 'open' }
  }
  const raw = env.SKYE_SANDBOX_ALLOWED_HOSTS?.trim()
  const hosts = raw
    ? raw
        .split(',')
        .map(h => h.trim().toLowerCase())
        .filter(Boolean)
    : DEFAULT_ALLOWED_HOSTS
  return { mode: 'allowlist', hosts }
}

/**
 * Match a hostname against the policy list.
 * Entries may be exact ('registry.npmjs.org') or wildcard ('*.example.com'
 * matches the apex and every subdomain).
 */
export function isHostAllowed(
  host: string,
  hosts: readonly string[] = DEFAULT_ALLOWED_HOSTS,
): boolean {
  const h = host.trim().toLowerCase()
  if (!h) return false
  return hosts.some(entry => {
    const e = entry.trim().toLowerCase()
    if (e.startsWith('*.')) {
      const bare = e.slice(2)
      return h === bare || h.endsWith(`.${bare}`)
    }
    return h === e
  })
}

/**
 * Egress policy for `Sandbox.create({ network })`.
 *
 * Returns undefined for open egress (missing allowOut = allow everything).
 * In allowlist mode the API REQUIRES an explicit deny-all alongside
 * allowOut — it answers `400: When specifying allowed domains in allow out,
 * you must include 'ALL_TRAFFIC' in deny out to block all other traffic.`
 * The error names the sentinel 'ALL_TRAFFIC', but only the CIDR
 * `0.0.0.0/0` is actually accepted (literal 'ALL_TRAFFIC', `::/0` and
 * `0.0.0.0/8` are rejected — verified against the live API; the e2b SDK
 * exports the same value as `ALL_TRAFFIC`).
 */
export function buildEgressPolicy(
  env: NodeJS.ProcessEnv = process.env,
): { allowOut: string[]; denyOut: string[] } | undefined {
  const policy = resolveNetworkPolicy(env)
  if (policy.mode === 'open') return undefined
  return { allowOut: [...policy.hosts], denyOut: ['0.0.0.0/0'] }
}
