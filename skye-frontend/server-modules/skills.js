/**
 * Slash-skill catalog aggregator for GET /api/skills.
 * Combines:
 * 1. Installed & enabled plugin skills/commands on disk (from pluginsApi, with brand iconUrls)
 * 2. Workspace `.claude/skills/<name>/SKILL.md` & `.claude/commands/*.md`
 * 3. Config-dir `~/.claude/skills/<name>/SKILL.md` & `commands/*.md`
 * 4. Built-in `skye-backend` bundled slash skills (mirrored from skye-backend/src/skills/bundled/)
 *
 * Also assigns a distinct semantic `iconKey` per skill (since Anthropic's SKILL.md
 * frontmatter schema does not define a built-in `icon` field) while honoring an
 * optional `icon` field if a custom skill or plugin manifest supplies one.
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
    iconKey: 'layers',
  },
  {
    name: 'claude-api',
    label: 'Claude API',
    description: 'Build apps with the Claude API or Anthropic SDK.',
    source: 'built-in',
    verified: true,
    kind: 'skill',
    iconKey: 'code',
  },
  {
    name: 'claude-in-chrome',
    label: 'Skye in Chrome',
    description: 'Automate your Chrome browser to interact with web pages, fill forms, and capture screenshots.',
    source: 'built-in',
    verified: true,
    kind: 'skill',
    iconKey: 'globe',
  },
  {
    name: 'debug',
    label: 'Debug',
    description: 'Diagnose and fix failing behavior, logs, or test errors systematically.',
    source: 'built-in',
    verified: true,
    kind: 'skill',
    iconKey: 'bug',
  },
  {
    name: 'keybindings-help',
    label: 'Keybindings help',
    description: 'Customize keyboard shortcuts, rebind keys, add chord bindings, or modify ~/.claude/keybindings.json.',
    source: 'built-in',
    verified: true,
    kind: 'skill',
    iconKey: 'keyboard',
  },
  {
    name: 'loop',
    label: 'Loop',
    description: 'Run a prompt or slash command on a recurring interval (e.g. /loop 5m /foo, defaults to 10m).',
    source: 'built-in',
    verified: true,
    kind: 'skill',
    iconKey: 'repeat',
  },
  {
    name: 'remember',
    label: 'Remember',
    description: 'Review auto-memory entries and propose promotions to SKYE.md or shared memory.',
    source: 'built-in',
    verified: true,
    kind: 'skill',
    iconKey: 'bookmark',
  },
  {
    name: 'schedule',
    label: 'Schedule',
    description: 'Create, update, list, or run scheduled remote agents on a cron schedule.',
    source: 'built-in',
    verified: true,
    kind: 'skill',
    iconKey: 'clock',
  },
  {
    name: 'simplify',
    label: 'Simplify',
    description: 'Review changed code for reuse, quality, and efficiency, then fix any issues found.',
    source: 'built-in',
    verified: true,
    kind: 'skill',
    iconKey: 'sparkles',
  },
  {
    name: 'skillify',
    label: 'Skillify',
    description: 'Capture this session workflow as a reusable skill.',
    source: 'built-in',
    verified: true,
    kind: 'skill',
    iconKey: 'puzzle',
  },
  {
    name: 'update-config',
    label: 'Update config',
    description: 'Configure the Skye Agent harness via settings.json and automated behaviors.',
    source: 'built-in',
    verified: true,
    kind: 'skill',
    iconKey: 'sliders',
  },
  {
    name: 'verify',
    label: 'Verify',
    description: 'Verify changes end-to-end with tests, checks, and live inspection.',
    source: 'built-in',
    verified: true,
    kind: 'skill',
    iconKey: 'check',
  },
];

function inferIconKey({ name, description = '', kind = 'skill', explicitIcon = '' }) {
  const exp = String(explicitIcon || '').trim().toLowerCase();
  const known = new Set([
    'layers', 'code', 'globe', 'bug', 'keyboard', 'repeat', 'bookmark', 'clock',
    'sparkles', 'puzzle', 'sliders', 'check', 'palette', 'server', 'database',
    'terminal', 'doc', 'table', 'slides', 'git', 'lock', 'cloud', 'zap',
  ]);
  if (known.has(exp)) return exp;

  const pick = (text) => {
    if (/\b(pptx|ppt|slide|slides|presentation|deck|keynote)\b/.test(text)) return 'slides';
    if (/\b(xlsx|xls|csv|spreadsheet|excel|sheet|table)\b/.test(text)) return 'table';
    if (/\b(pdf|docx|word|doc|document|report|epub|markdown|readme)\b/.test(text)) return 'doc';
    if (/\b(postgres|postgresql|mysql|sqlite|database|redis|key-value|sql|db|storage|disk|disks)\b/.test(text)) return 'database';
    if (/\b(cron|schedule|timer|periodic|interval)\b/.test(text)) return 'clock';
    if (/\b(debug|log|logs|error|crash|troubleshoot|diagnose)\b/.test(text)) return 'bug';
    if (/\b(design|frontend|ui|ux|css|theme|canvas|brand|color|typography|style|art)\b/.test(text)) return 'palette';
    if (/\b(docker|container|kubernetes|deploy|server|worker|blueprint|service|host|cloud|render)\b/.test(text)) return 'server';
    if (/\b(git|branch|commit|pull request|pr|merge|diff|review)\b/.test(text)) return 'git';
    if (/\b(auth|oauth|security|secret|token|key|password|env-var)\b/.test(text)) return 'lock';
    if (/\b(chrome|browser|web|http|url|fetch|scrape|api|sdk)\b/.test(text)) return 'globe';
    if (/\b(cli|terminal|bash|shell|script|command|ssh)\b/.test(text)) return 'terminal';
    if (/\b(test|verify|check|status|monitor|lint|audit)\b/.test(text)) return 'check';
    if (/\b(loop|repeat|sync|retry|watch)\b/.test(text)) return 'repeat';
    if (/\b(config|setting|settings|preference|flag|option)\b/.test(text)) return 'sliders';
    if (/\b(memory|remember|note|notes|bookmark)\b/.test(text)) return 'bookmark';
    if (/\b(batch|parallel|multi|workflow|pipeline)\b/.test(text)) return 'layers';
    if (/\b(simplify|refactor|polish|clean|optimize|enhance)\b/.test(text)) return 'sparkles';
    return '';
  };
  return pick(String(name || '').toLowerCase())
    || pick(String(description || '').toLowerCase())
    || (kind === 'command' ? 'terminal' : kind === 'plugin' ? 'puzzle' : 'zap');
}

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

function buildIconFields(fm, fallback = {}) {
  const iconUrls = [];
  if (fm.icon && /^https:\/\//i.test(fm.icon)) iconUrls.push(fm.icon);
  if (Array.isArray(fallback.iconUrls)) {
    for (const u of fallback.iconUrls) {
      if (u && !iconUrls.includes(u)) iconUrls.push(u);
    }
  }
  const iconKey = inferIconKey({
    name: fallback.name || fm.name,
    description: fallback.description || fm.description,
    kind: fallback.kind || 'skill',
    explicitIcon: (fm.icon && !/^https:\/\//i.test(fm.icon) ? fm.icon : '') || fallback.iconKey || '',
  });
  return { iconKey, iconUrls };
}

function scanSkillsDir(skillsDir, sourceLabel, verified, pluginMeta = null) {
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
      const { iconKey, iconUrls } = buildIconFields(fm, {
        name,
        description: fm.description || '',
        kind: 'skill',
        iconUrls: pluginMeta?.iconUrls || [],
        iconKey: pluginMeta?.iconKey || '',
      });
      list.push({
        name,
        label: prettyLabel(name),
        description: fm.description || '',
        source: sourceLabel,
        verified: Boolean(verified),
        kind: 'skill',
        iconKey,
        iconUrls,
      });
    } catch {
      // skip unreadable skill
    }
  }
  return list;
}

function scanCommandsDir(cmdDir, sourceLabel, verified, pluginMeta = null) {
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
      const { iconKey, iconUrls } = buildIconFields(fm, {
        name,
        description: fm.description || '',
        kind: 'command',
        iconUrls: pluginMeta?.iconUrls || [],
        iconKey: pluginMeta?.iconKey || '',
      });
      list.push({
        name,
        label: prettyLabel(name),
        description: fm.description || '',
        source: sourceLabel,
        verified: Boolean(verified),
        kind: 'command',
        iconKey,
        iconUrls,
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
            for (const s of scanSkillsDir(path.join(p.installPath, 'skills'), p.pluginName || 'plugin', isOfficial, p)) {
              add(s);
            }
            for (const c of scanCommandsDir(path.join(p.installPath, 'commands'), p.pluginName || 'plugin', isOfficial, p)) {
              add(c);
            }
          }
          if (p.pluginName && !byKey.has(String(p.pluginName).toLowerCase())) {
            add({
              name: p.pluginName,
              label: prettyLabel(p.pluginName),
              description: p.description || `Installed plugin (${p.pluginId || p.pluginName})`,
              source: 'plugin',
              verified: isOfficial,
              kind: 'plugin',
              iconKey: inferIconKey({ name: p.pluginName, description: p.description, kind: 'plugin', explicitIcon: p.iconKey }),
              iconUrls: Array.isArray(p.iconUrls) ? p.iconUrls : [],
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

    // 4. Built-in bundled skye-backend slash skills
    for (const b of BUNDLED_SKILLS) add({ ...b, iconUrls: [] });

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

module.exports = { createSkillsService, parseFrontmatter, inferIconKey };
