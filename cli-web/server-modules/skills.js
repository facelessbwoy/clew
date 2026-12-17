/**
 * Slash-skill catalog aggregator for GET /api/skills.
 * Combines:
 * 1. Installed & enabled plugin skills/commands on disk (from pluginsApi)
 * 2. Workspace `.claude/skills/<name>/SKILL.md` & `.claude/commands/*.md`
 * 3. Config-dir `~/.claude/skills/<name>/SKILL.md` & `commands/*.md`
 * 4. Built-in `clew-code` bundled slash skills (mirrored from clew-code/src/skills/bundled/)
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const BUNDLED_SKILLS = [
  {
    name: 'batch',
    label: 'Batch',
    description: 'Research and plan a large-scale change, then execute it in parallel across isolated worktree agents.',
    source: 'built-in',
    verified: true,
    kind: 'skill',
  },
  {
    name: 'claude-api',
    label: 'Claude API',
    description: 'Build apps with the Claude API or Anthropic SDK.',
    source: 'built-in',
    verified: true,
    kind: 'skill',
  },
  {
    name: 'claude-in-chrome',
    label: 'Claude in Chrome',
    description: 'Automate your Chrome browser to interact with web pages, fill forms, and capture screenshots.',
    source: 'built-in',
    verified: true,
    kind: 'skill',
  },
  {
    name: 'debug',
    label: 'Debug',
    description: 'Diagnose and fix failing behavior, logs, or test errors systematically.',
    source: 'built-in',
    verified: true,
    kind: 'skill',
  },
  {
    name: 'keybindings-help',
    label: 'Keybindings help',
    description: 'Customize keyboard shortcuts, rebind keys, add chord bindings, or modify ~/.claude/keybindings.json.',
    source: 'built-in',
    verified: true,
    kind: 'skill',
  },
  {
    name: 'loop',
    label: 'Loop',
    description: 'Run a prompt or slash command on a recurring interval (e.g. /loop 5m /foo, defaults to 10m).',
    source: 'built-in',
    verified: true,
    kind: 'skill',
  },
  {
    name: 'remember',
    label: 'Remember',
    description: 'Review auto-memory entries and propose promotions to CLAUDE.md or shared memory.',
    source: 'built-in',
    verified: true,
    kind: 'skill',
  },
  {
    name: 'schedule',
    label: 'Schedule',
    description: 'Create, update, list, or run scheduled remote agents on a cron schedule.',
    source: 'built-in',
    verified: true,
    kind: 'skill',
  },
  {
    name: 'simplify',
    label: 'Simplify',
    description: 'Review changed code for reuse, quality, and efficiency, then fix any issues found.',
    source: 'built-in',
    verified: true,
    kind: 'skill',
  },
  {
    name: 'skillify',
    label: 'Skillify',
    description: 'Capture this session workflow as a reusable skill.',
    source: 'built-in',
    verified: true,
    kind: 'skill',
  },
  {
    name: 'update-config',
    label: 'Update config',
    description: 'Configure the Claude Code harness via settings.json and automated behaviors.',
    source: 'built-in',
    verified: true,
    kind: 'skill',
  },
  {
    name: 'verify',
    label: 'Verify',
    description: 'Verify changes end-to-end with tests, checks, and live inspection.',
    source: 'built-in',
    verified: true,
    kind: 'skill',
  },
];

function prettyLabel(slug) {
  const clean = String(slug || '').replace(/[:_/-]+/g, ' ').trim();
  if (!clean) return 'Skill';
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

function parseFrontmatter(mdText) {
  const s = String(mdText || '');
  const m = s.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const out = {};
  if (m) {
    for (const line of m[1].split(/\r?\n/)) {
      const kv = line.match(/^([A-Za-z0-9_-]+):\s*(.+)$/);
      if (!kv) continue;
      out[kv[1].toLowerCase()] = kv[2].trim().replace(/^["']|["']$/g, '');
    }
  }
  if (!out.description) {
    const body = m ? s.slice(m[0].length) : s;
    const firstPara = body.split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l && !l.startsWith('#') && !l.startsWith('```'));
    if (firstPara) out.description = firstPara.slice(0, 180);
  }
  return out;
}

function scanSkillsDir(skillsDir, sourceLabel, verified) {
  const list = [];
  if (!skillsDir || !fs.existsSync(skillsDir)) return list;
  let entries;
  try {
    entries = fs.readdirSync(skillsDir, { withFileTypes: true });
  } catch {
    return list;
  }
  for (const ent of entries) {
    if (!ent.isDirectory() || ent.name.startsWith('.')) continue;
    const mdPath = path.join(skillsDir, ent.name, 'SKILL.md');
    if (!fs.existsSync(mdPath)) continue;
    try {
      const fm = parseFrontmatter(fs.readFileSync(mdPath, 'utf8'));
      const name = String(fm.name || ent.name).trim();
      if (!name) continue;
      list.push({
        name,
        label: prettyLabel(name),
        description: fm.description || '',
        source: sourceLabel,
        verified: Boolean(verified),
        kind: 'skill',
      });
    } catch {
      // skip unreadable skill
    }
  }
  return list;
}

function scanCommandsDir(cmdDir, sourceLabel, verified) {
  const list = [];
  if (!cmdDir || !fs.existsSync(cmdDir)) return list;
  let entries;
  try {
    entries = fs.readdirSync(cmdDir, { withFileTypes: true });
  } catch {
    return list;
  }
  for (const ent of entries) {
    if (!ent.isFile() || !ent.name.toLowerCase().endsWith('.md')) continue;
    const slug = ent.name.slice(0, -3).trim();
    if (!slug) continue;
    try {
      const fm = parseFrontmatter(fs.readFileSync(path.join(cmdDir, ent.name), 'utf8'));
      const name = String(fm.name || slug).trim();
      list.push({
        name,
        label: prettyLabel(name),
        description: fm.description || '',
        source: sourceLabel,
        verified: Boolean(verified),
        kind: 'command',
      });
    } catch {
      // skip unreadable command
    }
  }
  return list;
}

function createSkillsService({ workspaceRoot, resolveConfigDir, pluginsApi, sendJson }) {
  function listAllSkills() {
    const byKey = new Map();
    const add = (entry) => {
      if (!entry || !entry.name) return;
      const key = String(entry.name).toLowerCase();
      if (byKey.has(key)) return;
      byKey.set(key, entry);
    };

    // 1. Workspace custom skills & commands (highest priority)
    for (const s of scanSkillsDir(path.join(workspaceRoot, '.claude', 'skills'), 'workspace', false)) add(s);
    for (const c of scanCommandsDir(path.join(workspaceRoot, '.claude', 'commands'), 'workspace', false)) add(c);

    // 2. Installed & enabled plugin skills/commands
    if (pluginsApi && typeof pluginsApi.getInstalledSkillEntries === 'function') {
      try {
        for (const p of pluginsApi.getInstalledSkillEntries()) {
          const isOfficial = /claude-plugins-official|knowledge-work-plugins/i.test(String(p.pluginId || ''));
          if (p.installPath) {
            for (const s of scanSkillsDir(path.join(p.installPath, 'skills'), p.pluginName || 'plugin', isOfficial)) {
              add(s);
            }
            for (const c of scanCommandsDir(path.join(p.installPath, 'commands'), p.pluginName || 'plugin', isOfficial)) {
              add(c);
            }
          }
          // Ensure plugins without SKILL.md subdirectories remain selectable if installed
          if (p.pluginName && !byKey.has(String(p.pluginName).toLowerCase())) {
            add({
              name: p.pluginName,
              label: prettyLabel(p.pluginName),
              description: p.description || `Installed plugin (${p.pluginId || p.pluginName})`,
              source: 'plugin',
              verified: isOfficial,
              kind: 'plugin',
            });
          }
        }
      } catch {
        // non-fatal
      }
    }

    // 3. Config-dir & user home skills
    const cfgDir = typeof resolveConfigDir === 'function' ? resolveConfigDir() : '';
    const dirs = [cfgDir, path.join(os.homedir(), '.claude')].filter(Boolean);
    for (const d of dirs) {
      for (const s of scanSkillsDir(path.join(d, 'skills'), 'user', false)) add(s);
      for (const c of scanCommandsDir(path.join(d, 'commands'), 'user', false)) add(c);
    }

    // 4. Built-in bundled clew-code slash skills
    for (const b of BUNDLED_SKILLS) add(b);

    return Array.from(byKey.values()).sort((a, b) => {
      const rank = (x) => (x.source === 'workspace' ? 0 : x.source !== 'built-in' ? 1 : 2);
      const d = rank(a) - rank(b);
      if (d !== 0) return d;
      return a.name.localeCompare(b.name);
    });
  }

  function handleRequest(req, res, pathname) {
    if (pathname === '/api/skills' && req.method === 'GET') {
      sendJson(res, 200, { ok: true, skills: listAllSkills() });
      return true;
    }
    return false;
  }

  return { listAllSkills, handleRequest };
}

module.exports = { createSkillsService, parseFrontmatter };
