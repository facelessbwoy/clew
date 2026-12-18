/**
 * OpenAI Codex plugin compatibility.
 *
 * Codex (v0.117+, March 2026) and Claude Code share the same plugin
 * design: identical component layout (skills/, commands/, agents/,
 * hooks/, .mcp.json), identical './'-prefixed relative paths, and a
 * marketplace.json entry schema that Codex reads from Claude repos
 * natively. This module bridges the only remaining differences:
 *
 * | Claude Code                  | OpenAI Codex                      |
 * |------------------------------|-----------------------------------|
 * | .claude-plugin/plugin.json   | .codex-plugin/plugin.json         |
 * | .claude-plugin/marketplace.json | .agents/plugins/marketplace.json |
 * | entry source "./path"        | entry source {source:"local",path}|
 *   (normalized in PluginSourceSchema)
 *
 * Discovery always prefers the Claude-native path first, so existing
 * plugins behave exactly as before; Codex paths are pure fallbacks.
 */
import { join } from 'path'
import { pathExists } from '../file.js'

/** Codex per-plugin manifest directory (sibling of .claude-plugin). */
export const CODEX_MANIFEST_DIR = '.codex-plugin'

/** Codex marketplace manifest, relative to the marketplace root. */
export const CODEX_MARKETPLACE_REL = join('.agents', 'plugins', 'marketplace.json')

const PLUGIN_MANIFEST_RELS = [
  join('.claude-plugin', 'plugin.json'),
  join('.codex-plugin', 'plugin.json'),
]

const MARKETPLACE_MANIFEST_RELS = [
  join('.claude-plugin', 'marketplace.json'),
  CODEX_MARKETPLACE_REL,
]

/**
 * First existing plugin manifest inside a plugin root.
 * Order: .claude-plugin/plugin.json → .codex-plugin/plugin.json.
 * Returns null when neither exists (callers keep their legacy
 * fallback-to-default behavior).
 */
export async function findPluginManifestPath(
  pluginRoot: string,
): Promise<string | null> {
  for (const rel of PLUGIN_MANIFEST_RELS) {
    const candidate = join(pluginRoot, rel)
    if (await pathExists(candidate)) return candidate
  }
  return null
}

/**
 * First existing marketplace manifest inside a marketplace root.
 * Order: .claude-plugin/marketplace.json → .agents/plugins/marketplace.json.
 */
export async function findMarketplaceManifestPath(
  marketplaceRoot: string,
): Promise<string | null> {
  for (const rel of MARKETPLACE_MANIFEST_RELS) {
    const candidate = join(marketplaceRoot, rel)
    if (await pathExists(candidate)) return candidate
  }
  return null
}

/** Whether a directory name is a plugin-manifest container (Claude or Codex). */
export function isPluginManifestDirName(dirName: string): boolean {
  return dirName === '.claude-plugin' || dirName === CODEX_MANIFEST_DIR
}
