/**
 * Pre-installed package policy for remote sandboxes (PR #102).
 *
 * The template ships a base toolset; anything else the agent needs is
 * declared as a spec and installed on first use inside the sandbox (never
 * on the host). Specs come from env:
 *
 *   SKYE_SANDBOX_PACKAGES="pip:numpy, npm:typescript, apt:jq"
 *
 * manager defaults to `pip` when omitted.
 */

export type PackageManager = 'pip' | 'npm' | 'apt'
export type SandboxPackageSpec = { manager: PackageManager; name: string }

/** Tools expected to already exist in the 'base' template. */
export const BASE_EXPECTED_TOOLS = [
  'bash',
  'git',
  'curl',
  'python3',
  'node',
  'npm',
] as const

const MANAGERS: readonly PackageManager[] = ['pip', 'npm', 'apt']

export function parsePackageSpecs(raw: string | undefined): SandboxPackageSpec[] {
  if (!raw?.trim()) return []
  const specs: SandboxPackageSpec[] = []
  for (const chunk of raw.split(',')) {
    const entry = chunk.trim()
    if (!entry) continue
    const colon = entry.indexOf(':')
    if (colon === -1) {
      specs.push({ manager: 'pip', name: entry })
      continue
    }
    const manager = entry.slice(0, colon).trim().toLowerCase() as PackageManager
    const name = entry.slice(colon + 1).trim()
    if (!name) continue
    if ((MANAGERS as readonly string[]).includes(manager)) {
      specs.push({ manager, name })
    } else {
      // Unknown manager prefix — treat the whole entry as a pip package name
      // (e.g. a Windows-style path or accidental colon).
      specs.push({ manager: 'pip', name: entry })
    }
  }
  return specs
}

/** Shell snippet that installs the package only when it is missing. */
export function buildInstallCommand(spec: SandboxPackageSpec): string {
  const name = spec.name.replace(/[^A-Za-z0-9._+-]/g, '')
  switch (spec.manager) {
    case 'npm':
      return `npm ls -g --depth=0 ${name} >/dev/null 2>&1 || npm install -g ${name}`
    case 'apt':
      return `command -v ${name} >/dev/null 2>&1 || (apt-get update -qq && apt-get install -y -qq ${name})`
    case 'pip':
    default:
      return `python3 -m pip show ${name} >/dev/null 2>&1 || python3 -m pip install ${name}`
  }
}

export function packagesFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): SandboxPackageSpec[] {
  return parsePackageSpecs(env.SKYE_SANDBOX_PACKAGES)
}

/**
 * Minimal structural view of a sandbox — keeps this module free of e2b
 * imports so it stays independently testable.
 */
export type CommandRunner = {
  commands: {
    run: (cmd: string, opts?: Record<string, unknown>) => Promise<unknown>
  }
}

/** Install every declared package inside the sandbox (idempotent). */
export async function ensurePreinstalledPackages(
  sandbox: CommandRunner,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  const specs = packagesFromEnv(env)
  for (const spec of specs) {
    await sandbox.commands.run(buildInstallCommand(spec), { timeoutMs: 120_000 })
  }
}
