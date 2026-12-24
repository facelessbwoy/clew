'use strict';

const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile, spawn } = require('child_process');
const { WebSocketServer } = require('ws');
const { createProxyHandler } = require('./proxy/router');
const { getProxyProvider, listProvidersSafe } = require('./proxy/providers');
const { probeProvider } = require('./proxy/openai-engine');
const { setRuntimeKey, clearRuntimeKey, getRuntimeKey, getKeyInfo } = require('./proxy/key-store');
const { createPluginsApi } = require('./plugins-api');
const { createUploadService } = require('./server-modules/uploads');
const { createSkillsService } = require('./server-modules/skills');
const { createBuddyService } = require('./server-modules/buddy/routes');
const { createModelsService } = require('./server-modules/models');
const { createSessionManager } = require('./server-modules/session/manager');

const PORT = Number(process.env.PORT || 3000);
const ACCESS_PASSWORD = String(process.env.CLEW_ACCESS_PASSWORD || '').trim();
const PROXY_TOKEN = crypto.randomBytes(32).toString('hex');
const handleProxyRequest = createProxyHandler({ proxyToken: PROXY_TOKEN });

// Hybrid automatic MCP OAuth callback origin (uses Render's injected RENDER_EXTERNAL_URL
// or explicit MCP_OAUTH_PUBLIC_URL; strictly https:// in production, loopback http:// for tests).
const PUBLIC_OAUTH_ORIGIN = (() => {
  const raw = String(process.env.MCP_OAUTH_PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '').trim().replace(/\/+$/, '');
  if (!raw) return '';
  try {
    const u = new URL(raw);
    if (
      u.protocol === 'https:'
      || (u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost'))
    ) {
      return u.origin;
    }
  } catch {}
  return '';
})();

// Active automatic OAuth callbacks: state -> { proc, ws, serverName, createdAt }
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const activeOAuthStates = new Map();
// Server-initiated control requests routed to waiting skye-backend child processes
const pendingServerOAuthReqs = new Map(); // reqId -> { proc, resolve, reject, timer }

function pruneExpiredOAuthStates() {
  const now = Date.now();
  for (const [st, entry] of activeOAuthStates.entries()) {
    if (!entry || now - entry.createdAt > OAUTH_STATE_TTL_MS) {
      activeOAuthStates.delete(st);
    }
  }
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderOAuthCallbackPage({ ok, title, message }) {
  const accent = ok ? '#4ade80' : '#f87171';
  const icon = ok ? '✓' : '!';
  const autoClose = ok
    ? '<script>setTimeout(function(){try{window.close();}catch(e){}},1200);</script>'
    : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)} — Clew</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#141413;color:#f5f4ef;font-family:Inter,system-ui,-apple-system,sans-serif;padding:24px;box-sizing:border-box}.card{max-width:400px;width:100%;background:#1e1e1c;border:1px solid #30302c;border-radius:16px;padding:28px 24px;text-align:center}.badge{width:44px;height:44px;border-radius:999px;margin:0 auto 14px;display:flex;align-items:center;justify-content:center;font-size:22px;font-weight:700;color:${accent};border:2px solid ${accent}}h1{margin:0 0 8px;font-size:18px;font-weight:600}p{margin:0;color:#b8b5ab;font-size:13.5px;line-height:1.5}</style></head><body><div class="card"><div class="badge">${icon}</div><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p></div>${autoClose}</body></html>`;
}

function sendProcControlRequest(proc, request, timeoutMs = 45000) {
  return new Promise((resolve, reject) => {
    if (!proc || proc.exitCode !== null || !proc.stdin || proc.stdin.destroyed) {
      return reject(new Error('Skye session is no longer running'));
    }
    const reqId = `oauthsrv-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const timer = setTimeout(() => {
      if (pendingServerOAuthReqs.has(reqId)) {
        pendingServerOAuthReqs.delete(reqId);
        reject(new Error('OAuth completion timed out'));
      }
    }, timeoutMs);
    pendingServerOAuthReqs.set(reqId, { proc, resolve, reject, timer });
    try {
      proc.stdin.write(JSON.stringify({
        type: 'control_request',
        request_id: reqId,
        request,
      }) + '\n');
    } catch (err) {
      clearTimeout(timer);
      pendingServerOAuthReqs.delete(reqId);
      reject(err);
    }
  });
}

function checkAccessAuth(req) {
  if (!ACCESS_PASSWORD) return true;
  const auth = req.headers.authorization;
  if (typeof auth !== 'string' || !/^Basic\s+/i.test(auth)) return false;
  let decoded = '';
  try {
    decoded = Buffer.from(auth.replace(/^Basic\s+/i, '').trim(), 'base64').toString('utf8');
  } catch {
    return false;
  }
  const sep = decoded.indexOf(':');
  const supplied = sep >= 0 ? decoded.slice(sep + 1) : decoded;
  const a = Buffer.from(supplied, 'utf8');
  const b = Buffer.from(ACCESS_PASSWORD, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
const HOST = '0.0.0.0';
const WORKSPACE_ROOT = path.resolve(__dirname, '..');
const SOURCE_ROOT = path.join(WORKSPACE_ROOT, 'skye-backend');
const DIST_ENTRY = path.join(SOURCE_ROOT, 'dist', 'main.js');
const PTY_BRIDGE = path.join(__dirname, 'pty_bridge.py');
const PUBLIC_DIR = path.join(__dirname, 'public');
const VENDOR_FILES = {
  '/vendor/xterm.js': path.join(__dirname, 'node_modules', '@xterm', 'xterm', 'lib', 'xterm.js'),
  '/vendor/xterm.css': path.join(__dirname, 'node_modules', '@xterm', 'xterm', 'css', 'xterm.css'),
  '/vendor/addon-fit.js': path.join(__dirname, 'node_modules', '@xterm', 'addon-fit', 'lib', 'addon-fit.js'),
  '/vendor/addon-web-links.js': path.join(__dirname, 'node_modules', '@xterm', 'addon-web-links', 'lib', 'addon-web-links.js'),
  '/vendor/fonts/inter-latin.woff2': path.join(__dirname, 'node_modules', '@fontsource-variable', 'inter', 'files', 'inter-latin-wght-normal.woff2'),
  '/vendor/fonts/newsreader-latin.woff2': path.join(__dirname, 'node_modules', '@fontsource-variable', 'newsreader', 'files', 'newsreader-latin-wght-normal.woff2'),
  '/vendor/fonts/jetbrains-mono-latin.woff2': path.join(__dirname, 'node_modules', '@fontsource-variable', 'jetbrains-mono', 'files', 'jetbrains-mono-latin-wght-normal.woff2'),
  '/vendor/pdfjs/pdf.min.mjs': path.join(__dirname, 'node_modules', 'pdfjs-dist', 'build', 'pdf.min.mjs'),
  '/vendor/pdfjs/pdf.worker.min.mjs': path.join(__dirname, 'node_modules', 'pdfjs-dist', 'build', 'pdf.worker.min.mjs'),
};

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

const IGNORE_DIRS = new Set([
  '.git',
  'node_modules',
  '.cache',
  '.next',
  'dist',
  'build',
]);

function safeResolve(relPath) {
  const cleaned = String(relPath || '').replace(/^\/+/, '');
  const resolved = path.resolve(WORKSPACE_ROOT, cleaned);
  if (resolved !== WORKSPACE_ROOT && !resolved.startsWith(WORKSPACE_ROOT + path.sep)) {
    throw new Error('Path escapes workspace root');
  }
  return resolved;
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body, 'utf8'),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req, limitBytes = 256 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > limitBytes) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function execCmd(bin, args, opts = {}) {
  return new Promise((resolve) => {
    execFile(
      bin,
      args,
      {
        cwd: opts.cwd || WORKSPACE_ROOT,
        timeout: opts.timeout || 10000,
        maxBuffer: opts.maxBuffer || 256 * 1024,
        env: { ...process.env, NO_COLOR: '1', GIT_PAGER: 'cat' },
      },
      (err, stdout, stderr) => {
        resolve({
          exitCode: err ? (typeof err.code === 'number' ? err.code : 1) : 0,
          stdout: String(stdout || ''),
          stderr: String(stderr || ''),
          timedOut: Boolean(err && err.killed),
        });
      }
    );
  });
}

let cachedFiles = null;
let cachedFilesAt = 0;

function collectFiles(dir, out, maxCount = 3000) {
  if (out.length >= maxCount) return;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (out.length >= maxCount) break;
    if (IGNORE_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    const rel = path.relative(WORKSPACE_ROOT, full);
    if (entry.isDirectory()) {
      collectFiles(full, out, maxCount);
    } else if (entry.isFile()) {
      out.push(rel);
    }
  }
}

function getWorkspaceFiles(force = false) {
  const now = Date.now();
  if (!force && cachedFiles && now - cachedFilesAt < 10000) {
    return cachedFiles;
  }
  const files = [];
  collectFiles(WORKSPACE_ROOT, files, 3000);
  cachedFiles = files;
  cachedFilesAt = now;
  return files;
}

function hasApiCredentials() {
  return Boolean(getRuntimeKey('anthropic') || process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

function hasRealEngine() {
  return fs.existsSync(DIST_ENTRY) && hasApiCredentials();
}

function getDiagnostics() {
  const hasZip = fs.existsSync(path.join(WORKSPACE_ROOT, 'claude-code-main.zip'));
  const hasUnzipped = fs.existsSync(SOURCE_ROOT);
  const hasPackageJson = fs.existsSync(path.join(SOURCE_ROOT, 'package.json'));
  const hasTsconfig = fs.existsSync(path.join(SOURCE_ROOT, 'tsconfig.json'));
  const hasBuildHarness = fs.existsSync(path.join(SOURCE_ROOT, 'build.mjs'));
  const hasDist = fs.existsSync(DIST_ENTRY);
  let distSizeBytes = 0;
  if (hasDist) {
    try {
      distSizeBytes = fs.statSync(DIST_ENTRY).size;
    } catch {
      distSizeBytes = 0;
    }
  }
  const hasClaudeMd = fs.existsSync(path.join(WORKSPACE_ROOT, 'SKYE.md')) || fs.existsSync(path.join(WORKSPACE_ROOT, 'CLAUDE.md'));
  const hasApiKey = hasApiCredentials();
  const hasBaseUrl = Boolean(process.env.ANTHROPIC_BASE_URL);
  const realCliReady = hasDist && hasApiKey;
  const engine = realCliReady ? 'skye-agent-dist' : 'local-simulator';

  let srcFileCount = 0;
  let bunBundleCount = 0;
  let macroCount = 0;
  const antPackages = new Set();

  if (hasUnzipped) {
    const srcDir = path.join(SOURCE_ROOT, 'src');
    const stack = [srcDir];
    while (stack.length > 0) {
      const cur = stack.pop();
      let entries = [];
      try {
        entries = fs.readdirSync(cur, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const e of entries) {
        const full = path.join(cur, e.name);
        if (e.isDirectory()) {
          stack.push(full);
        } else if (/\.(ts|tsx|js|jsx)$/.test(e.name)) {
          srcFileCount++;
          try {
            const text = fs.readFileSync(full, 'utf8');
            const bunMatches = text.match(/bun:bundle|bun:ffi/g);
            if (bunMatches) bunBundleCount += bunMatches.length;
            const macroMatches = text.match(/\bMACRO\.\w+/g);
            if (macroMatches) macroCount += macroMatches.length;
            const antMatches = text.match(/['"](@ant\/[\w-]+|[\w-]+-napi)(?:\/[^'"\s]*)?['"]/g);
            if (antMatches) {
              for (const m of antMatches) {
                const raw = m.slice(1, -1);
                const pkg = raw.startsWith('@') ? raw.split('/').slice(0, 2).join('/') : raw;
                antPackages.add(pkg);
              }
            }
          } catch {
            // ignore unreadable file
          }
        }
      }
    }
  }

  return {
    nodeVersion: process.version,
    platform: `${process.platform} ${process.arch}`,
    workspaceRoot: WORKSPACE_ROOT,
    hasZip,
    hasUnzipped,
    hasPackageJson,
    hasTsconfig,
    hasBuildHarness,
    hasDist,
    distSizeBytes,
    hasClaudeMd,
    hasApiKey,
    hasBaseUrl,
    realCliReady,
    engine,
    srcFileCount,
    bunBundleCount,
    macroCount,
    antPackages: Array.from(antPackages).sort(),
  };
}

let cachedDiag = null;
function getCachedDiagnostics(force = false) {
  if (!cachedDiag || force) {
    cachedDiag = getDiagnostics();
  }
  return cachedDiag;
}

function searchInFiles(query, subDir = 'skye-backend/src', maxHits = 30) {
  const startDir = safeResolve(subDir);
  if (!fs.existsSync(startDir)) return [];
  const lower = query.toLowerCase();
  const hits = [];
  const stack = [startDir];

  while (stack.length > 0 && hits.length < maxHits) {
    const cur = stack.pop();
    let entries = [];
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const e of entries) {
      if (hits.length >= maxHits) break;
      if (IGNORE_DIRS.has(e.name)) continue;
      const full = path.join(cur, e.name);
      if (e.isDirectory()) {
        stack.push(full);
      } else if (/\.(ts|tsx|js|jsx|md|json|css|html)$/.test(e.name)) {
        try {
          const stat = fs.statSync(full);
          if (stat.size > 1024 * 1024) continue;
          const content = fs.readFileSync(full, 'utf8');
          if (!content.toLowerCase().includes(lower)) continue;
          const lines = content.split(/\r?\n/);
          const rel = path.relative(WORKSPACE_ROOT, full);
          for (let i = 0; i < lines.length && hits.length < maxHits; i++) {
            if (lines[i].toLowerCase().includes(lower)) {
              hits.push({
                file: rel,
                line: i + 1,
                text: lines[i].trim().slice(0, 140),
              });
            }
          }
        } catch {
          // skip
        }
      }
    }
  }
  return hits;
}

function globFiles(pattern, maxHits = 60) {
  const files = getWorkspaceFiles();
  const normalized = String(pattern || '').trim();
  if (!normalized || normalized === '*') return files.slice(0, maxHits);
  const esc = normalized
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '__GLOBSTAR__')
    .replace(/\*/g, '[^/]*')
    .replace(/\?/g, '.')
    .replace(/__GLOBSTAR__/g, '.*');
  let regex;
  try {
    regex = new RegExp(esc, 'i');
  } catch {
    return files.filter((f) => f.toLowerCase().includes(normalized.toLowerCase())).slice(0, maxHits);
  }
  return files.filter((f) => regex.test(f)).slice(0, maxHits);
}

function generateRepoClaudeMd(diag) {
  const topDirs = [];
  const srcDir = path.join(SOURCE_ROOT, 'src');
  if (fs.existsSync(srcDir)) {
    for (const e of fs.readdirSync(srcDir, { withFileTypes: true })) {
      if (e.isDirectory()) topDirs.push(e.name + '/');
    }
    topDirs.sort();
  }
  return `# SKYE.md

This file provides guidance to Skye Agent when working with code in this repository.

## Repository Layout

- \`claude-code-main.zip\` — Archived Claude Code npm sourcemap leak snapshot (2,209 files)
- \`skye-backend/\` — Unzipped source tree (\`README.md\`, \`assets/\`, \`src/\` with ${diag.srcFileCount} JS/TS files)
- \`skye-frontend/\` — Zero-dependency interactive browser terminal mimicking the Skye Agent CLI

## Build Status Notes

Running the README's build commands directly inside \`skye-backend/\` fails because the archive is a sourcemap extraction without project metadata:

- \`npm install\` → \`ENOENT: Could not read package.json\`
- \`npm run build\` → \`ENOENT: Could not read package.json\`
- \`node dist/main.js\` → \`MODULE_NOT_FOUND\`
- Source relies on ${diag.bunBundleCount} \`bun:bundle\`/\`bun:ffi\` imports, ${diag.macroCount} \`MACRO.*\` compile-time defines, and private \`@ant/*\` / \`*-napi\` packages (${diag.antPackages.length} detected).

## Running the Interactive CLI Interface

\`\`\`bash
cd skye-frontend
node server.js
\`\`\`

## Key Source Directories (\`skye-backend/src/\`)

${topDirs.slice(0, 20).map((d) => `- \`src/${d}\``).join('\n')}
`;
}

async function planLocalAgentTurn(prompt, mode) {
  const q = String(prompt || '').trim();
  const lower = q.toLowerCase();
  const diag = getCachedDiagnostics();

  // Direct file read shortcut if prompt mentions a specific file path
  const fileMatch = q.match(/(?:skye-backend\/|skye-frontend\/|README\.md|SKYE\.md|CLAUDE\.md|src\/)[\w./-]+/);
  if (fileMatch) {
    let target = fileMatch[0].replace(/[.,:;!?)]+$/, '');
    if (target.startsWith('src/')) target = 'skye-backend/' + target;
    let abs;
    try {
      abs = safeResolve(target);
    } catch {
      abs = null;
    }
    if (abs && fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      const content = fs.readFileSync(abs, 'utf8');
      const lines = content.split(/\r?\n/);
      const preview = lines.slice(0, 28).join('\n');
      return {
        steps: [
          {
            type: 'tool',
            tool: 'Read',
            args: target,
            summary: `Read ${lines.length} lines`,
            detail: lines.slice(0, 45).map((l, i) => `${String(i + 1).padStart(4)}  ${l}`).join('\n'),
            status: 'ok',
          },
        ],
        response:
          `I inspected \`${target}\` (${lines.length} lines, ${content.length.toLocaleString()} chars).\n\n` +
          '```ts\n' +
          preview +
          (lines.length > 28 ? `\n// … ${lines.length - 28} more lines (press ctrl+o or click the Read block above to expand)` : '') +
          '\n```\n\n' +
          `Ask me to search for a symbol inside it or mention another file with \`@\`.`,
      };
    }
  }

  // Build / npm install / run CLI questions
  if (/(npm install|npm run build|dist\/main\.js|why.*(fail|build|run)|package\.json|bun:bundle|macro)/i.test(q)) {
    return {
      steps: [
        {
          type: 'tool',
          tool: 'Glob',
          args: 'skye-backend/*',
          summary: 'Found 3 entries (README.md, assets/, src/)',
          detail: 'skye-backend/README.md\nskye-backend/assets/\nskye-backend/src/  (no package.json, no tsconfig.json, no dist/)',
          status: 'ok',
        },
        {
          type: 'tool',
          tool: 'Grep',
          args: '"bun:bundle" in skye-backend/src',
          summary: `Found ${diag.bunBundleCount} bun:* references across ${diag.srcFileCount} source files`,
          detail: `MACRO.* defines: ${diag.macroCount}\nPrivate / native packages (${diag.antPackages.length}):\n` +
            diag.antPackages.map((p) => '  - ' + p).join('\n'),
          status: 'ok',
        },
      ],
      response:
        `The unzipped \`skye-backend/\` archive **cannot** be built directly with \`npm install && npm run build && node dist/main.js\`:\n\n` +
        `- **Missing project manifest:** No \`package.json\`, \`tsconfig.json\`, lockfile, or \`dist/\` directory exists in \`claude-code-main.zip\` (it only contains \`README.md\`, \`assets/\`, and \`src/\`).\n` +
        `- **Bun-only build primitives:** \`src/\` contains **${diag.bunBundleCount}** \`bun:bundle\` / \`bun:ffi\` references and **${diag.macroCount}** compile-time \`MACRO.*\` constants.\n` +
        `- **Private & native packages:** ${diag.antPackages.length} internal or native addons are imported (including ${diag.antPackages.slice(0, 5).map((p) => `\`${p}\``).join(', ')}).\n` +
        `- **No API credentials:** \`ANTHROPIC_API_KEY\` is not set in this sandbox.\n\n` +
        `This interactive interface runs locally on Node ${diag.nodeVersion} and mirrors Skye Agent's Ink terminal UI using real files, themes, sprites, commands, and spinner verbs from \`skye-backend/src/\`.`,
    };
  }

  // Buddy / Tamagotchi questions
  if (/(buddy|tamagotchi|companion|sprite|gacha|mulberry|species|pet|hatch)/i.test(q)) {
    const companionHits = searchInFiles('mulberry32', 'skye-backend/src/buddy', 5);
    return {
      steps: [
        {
          type: 'tool',
          tool: 'Glob',
          args: 'skye-backend/src/buddy/*',
          summary: 'Found 6 files',
          detail: 'CompanionSprite.tsx\ncompanion.ts\nprompt.ts\nsprites.ts\ntypes.ts\nuseBuddyNotification.tsx',
          status: 'ok',
        },
        {
          type: 'tool',
          tool: 'Read',
          args: 'skye-backend/src/buddy/companion.ts',
          summary: 'Read 134 lines',
          detail: companionHits.map((h) => `${h.file}:${h.line}  ${h.text}`).join('\n') || 'Deterministic Mulberry32 PRNG with salt friend-2026-401',
          status: 'ok',
        },
      ],
      response:
        `The **Buddy** companion system lives in \`skye-backend/src/buddy/\` and is **actually running live** inside this terminal!\n\n` +
        `- **PRNG:** FNV-1a hash + Mulberry32 PRNG seeded with \`userId + 'friend-2026-401'\` (\`companion.ts\`).\n` +
        `- **18 Species:** \`duck\`, \`goose\`, \`blob\`, \`cat\`, \`dragon\`, \`octopus\`, \`owl\`, \`penguin\`, \`turtle\`, \`snail\`, \`ghost\`, \`axolotl\`, \`capybara\`, \`cactus\`, \`robot\`, \`rabbit\`, \`mushroom\`, \`chonk\`.\n` +
        `- **Rarities:** Common (60%), Uncommon (25%), Rare (10%), Epic (4%), Legendary (1%), plus 1% shiny.\n` +
        `- **Eyes & Hats:** 6 eye glyphs (\`· ✦ × ◉ @ °\`) and 8 hats (\`none\`, \`crown\`, \`tophat\`, \`propeller\`, \`halo\`, \`wizard\`, \`beanie\`, \`tinyduck\`).\n` +
        `- **Stats:** \`DEBUGGING\`, \`PATIENCE\`, \`CHAOS\`, \`WISDOM\`, \`SNARK\` (one peak, one dump).\n\n` +
        `Try \`/buddy\`, \`/buddy pet\`, \`/buddy reroll\`, or \`/buddy seed <anything>\` to roll and animate real sprites from \`sprites.ts\`!`,
    };
  }

  // Dream / autoDream / memory questions
  if (/(dream|autodream|memory|memdir)/i.test(q)) {
    const files = globFiles('skye-backend/src/services/autoDream/**', 20);
    return {
      steps: [
        {
          type: 'tool',
          tool: 'Glob',
          args: 'skye-backend/src/services/autoDream/**',
          summary: `Found ${files.length} files`,
          detail: files.join('\n') || 'No files found',
          status: 'ok',
        },
        {
          type: 'tool',
          tool: 'Read',
          args: 'skye-backend/README.md',
          summary: 'Read 146 lines',
          detail: 'autoDream runs as a background subagent: 1. Orient (MEMORY.md), 2. Gather, 3. Consolidate, 4. Prune.',
          status: 'ok',
        },
      ],
      response:
        `The **autoDream** memory consolidation system lives in \`skye-backend/src/services/autoDream/\` (${files.length} files) alongside \`src/memdir/\`.\n\n` +
        `Its four-phase loop:\n` +
        `1. **Orient** — read \`MEMORY.md\`\n` +
        `2. **Gather** — find new signals from daily session logs\n` +
        `3. **Consolidate** — update durable memory entries\n` +
        `4. **Prune** — trim stale notes to keep context lean\n\n` +
        `Run \`/memory\` or \`@skye-backend/src/services/autoDream/\` to inspect the files.`,
    };
  }

  // Undercover / codenames / kairos / ultraplan
  if (/(undercover|kairos|ultraplan|tengu|capybara)/i.test(q)) {
    const hits = searchInFiles('undercover', 'skye-backend/src/utils', 12);
    return {
      steps: [
        {
          type: 'tool',
          tool: 'Grep',
          args: '"undercover" in skye-backend/src/utils',
          summary: `Found ${hits.length} matches`,
          detail: hits.map((h) => `${h.file}:${h.line}  ${h.text}`).join('\n'),
          status: 'ok',
        },
      ],
      response:
        `From \`skye-backend/README.md\` and \`src/utils/undercover.ts\`:\n\n` +
        `- **Undercover Mode** — strips internal model codenames and Cactus-internal clues when employees contribute to public repos.\n` +
        `- **KAIROS** — proactive assistant mode gated behind \`feature('KAIROS')\` (156 references in \`src/\`).\n` +
        `- **ULTRAPLAN** — offloads complex planning to a remote session (10 feature-flag references in \`src/\`).\n\n` +
        `Try \`@skye-backend/src/utils/undercover.ts\` or ask me to search any term!`,
    };
  }

  // Edit / write demo triggering real PermissionDialog
  if (/(edit|update|create|write|modify|add a comment|(?:skye|claude)\.md)/i.test(q) && !/how/i.test(lower)) {
    if (lower.includes('skye.md') || lower.includes('claude.md') || lower.includes('/init')) {
      const content = generateRepoClaudeMd(diag);
      return {
        steps: [
          {
            type: 'tool',
            tool: 'Glob',
            args: '*',
            summary: `Scanned ${getWorkspaceFiles().length} workspace files`,
            detail: 'README.md\nclaude-code-main.zip\nskye-backend/\nskye-frontend/',
            status: 'ok',
          },
          {
            type: 'permission',
            kind: 'write',
            title: 'Create file',
            filePath: 'SKYE.md',
            content,
            diff: content.split(/\r?\n/).map((line, i) => ({
              type: 'add',
              ln: i + 1,
              text: line,
            })),
          },
        ],
        response:
          mode === 'plan'
            ? `In **Plan Mode**, no files are modified. Here's the plan:\n\n1. Scan repository layout and \`skye-backend/src/\`\n2. Write \`SKYE.md\` with build notes and architecture summary\n\nPress \`shift+tab\` to leave plan mode and run \`/init\`.`
            : `Created \`SKYE.md\` with workspace layout, build-status findings, and key \`skye-backend/src/\` directories.`,
      };
    }

    return {
      steps: [
        {
          type: 'tool',
          tool: 'Read',
          args: 'README.md',
          summary: 'Read 1 line',
          detail: '   1  # clew',
          status: 'ok',
        },
        {
          type: 'permission',
          kind: 'bash',
          title: 'Bash command',
          command: 'git status -sb',
          description: 'Check repository working tree status before editing',
        },
      ],
      response:
        mode === 'plan'
          ? `I'm currently in **Plan Mode** (\`⏸ plan mode on\`), so I won't modify files yet.\n\nPress \`shift+tab\` to cycle modes, or run \`/init\` to generate a real \`SKYE.md\` with an interactive Write permission prompt.`
          : `I checked the workspace in local simulator mode (no live LLM API key is configured, so arbitrary code edits aren't synthesized by Skye). You can still:\n\n- Run **real** shell commands with \`!command\` (e.g. \`!ls -la\`, \`!git log -n 3\`)\n- Generate a real \`SKYE.md\` via \`/init\` (with interactive approval + colored diff)\n- Read and search any file in \`skye-backend/src/\` using \`@path\` or \`search <term>\``,
    };
  }

  // Search request
  const searchMatch = q.match(/^(?:search|grep|find)\s+(?:for\s+)?["']?([^"']+)["']?$/i);
  if (searchMatch) {
    const term = searchMatch[1].trim();
    const hits = searchInFiles(term, 'skye-backend/src', 25);
    return {
      steps: [
        {
          type: 'tool',
          tool: 'Grep',
          args: `"${term}" in skye-backend/src`,
          summary: hits.length > 0 ? `Found ${hits.length} match${hits.length === 1 ? '' : 'es'}` : 'No matches found',
          detail: hits.length > 0
            ? hits.map((h) => `${h.file}:${h.line}  ${h.text}`).join('\n')
            : `No occurrences of "${term}" in skye-backend/src`,
          status: 'ok',
        },
      ],
      response:
        hits.length > 0
          ? `Found **${hits.length}** match${hits.length === 1 ? '' : 'es'} for \`${term}\`:\n\n` +
            hits.slice(0, 10).map((h) => `- \`${h.file}:${h.line}\` — ${h.text.replace(/`/g, "'")}`).join('\n') +
            (hits.length > 10 ? `\n\n…and ${hits.length - 10} more (click the Grep row or press \`ctrl+o\` to expand).` : '')
          : `No matches found for \`${term}\` inside \`skye-backend/src/\`.`,
    };
  }

  // Tools / list commands / structure
  if (/(tools?|structure|architecture|overview|explore|what is this|help me understand|repo)/i.test(q)) {
    const toolDirs = [];
    const tdir = path.join(SOURCE_ROOT, 'src', 'tools');
    if (fs.existsSync(tdir)) {
      for (const e of fs.readdirSync(tdir)) toolDirs.push(e);
      toolDirs.sort();
    }
    return {
      steps: [
        {
          type: 'tool',
          tool: 'Glob',
          args: 'skye-backend/src/tools/*',
          summary: `Found ${toolDirs.length} tool entries`,
          detail: toolDirs.join('\n'),
          status: 'ok',
        },
      ],
      response:
        `This workspace (\`/home/user/clew\`) contains the unzipped \`skye-backend/\` source tree (**${diag.srcFileCount}** JS/TS files) and this interactive CLI mirror (\`skye-frontend/\`).\n\n` +
        `> Highlighted tools inside \`src/tools/\` (${toolDirs.length} total): ${toolDirs.slice(0, 12).map((t) => `\`${t}\``).join(', ')}…\n\n` +
        `Try these commands:\n` +
        `- \`/help\` — browse commands & shortcuts\n` +
        `- \`/buddy\` — hatch & pet your deterministic terminal companion\n` +
        `- \`/theme\` — switch between all 6 real Skye themes\n` +
        `- \`/context\` — view the colored context window grid\n` +
        `- \`/doctor\` — inspect why raw \`npm install\` failed\n` +
        `- \`search SPINNER_VERBS\` or \`!git status\` — real repo tools!`,
    };
  }

  // Default: do a smart keyword grep in skye-backend/src for the longest meaningful word!
  const words = q
    .replace(/[^a-zA-Z0-9_/-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !/^(what|this|that|with|from|have|does|will|about|into|your|just|like|show|tell|give|please|can|you|the|and|for|are|how|why)$/i.test(w));
  const keyword = words.sort((a, b) => b.length - a.length)[0];

  if (keyword) {
    const hits = searchInFiles(keyword, 'skye-backend/src', 12);
    return {
      steps: [
        {
          type: 'tool',
          tool: 'Grep',
          args: `"${keyword}" in skye-backend/src`,
          summary: hits.length > 0 ? `Found ${hits.length} matches` : '0 matches',
          detail: hits.map((h) => `${h.file}:${h.line}  ${h.text}`).join('\n') || `No matches for "${keyword}"`,
          status: 'ok',
        },
      ],
      response:
        hits.length > 0
          ? `Running in **local simulator mode** (no \`ANTHROPIC_API_KEY\` configured), so I ran a real grep for \`${keyword}\` across \`skye-backend/src/\`:\n\n` +
            hits.slice(0, 6).map((h) => `- \`${h.file}:${h.line}\` — ${h.text.replace(/`/g, "'")}`).join('\n') +
            `\n\nTry \`!ls\`, \`@skye-backend/src/buddy/companion.ts\`, \`search <term>\`, \`/init\`, or \`/help\`.`
          : `Running in **local simulator mode** (no \`ANTHROPIC_API_KEY\` configured). I searched \`skye-backend/src/\` for \`${keyword}\` and found 0 matches.\n\nTry:\n- \`explain the buddy system\`\n- \`why did npm install fail?\`\n- \`search SPINNER_VERBS\`\n- \`!git status\`\n- \`/help\`, \`/buddy\`, \`/theme\`, \`/model\`, \`/context\`, \`/init\``,
    };
  }

  return {
    steps: [],
    response:
      `Hello! You're using the **local interactive simulator** of Skye Agent v2.1.88 (no \`ANTHROPIC_API_KEY\` is configured in this sandbox).\n\n` +
      `Everything in this interface mimics the real CLI and connects to real files in \`/home/user/clew\`:\n` +
      `- \`/help\` — open the tabbed help dialog\n` +
      `- \`/buddy\` — meet your companion rolled from \`src/buddy/companion.ts\`\n` +
      `- \`/theme\` — live-switch all 6 palettes from \`src/utils/theme.ts\`\n` +
      `- \`/context\` — see the colored context usage grid\n` +
      `- \`!ls -la\` — run real bash commands inside the workspace\n` +
      `- \`shift+tab\` — cycle Default / Accept edits / Plan Mode / Bypass Permissions`,
  };
}

// ---------------------------------------------------------------------------
// Bridge to real compiled skye-backend/dist/main.js via stream-json
// Active only when dist/main.js exists AND ANTHROPIC_API_KEY / ANTHROPIC_AUTH_TOKEN is set.
// ---------------------------------------------------------------------------
const MODEL_CLI_MAP = {
  default: null,
  'opus-4-6-1m': 'opus',
  'sonnet-4-6': 'sonnet',
  'sonnet-1m': 'sonnet',
  'haiku-4-5': 'haiku',
};

const MODE_CLI_MAP = {
  default: 'dontAsk',
  auto: 'acceptEdits',
  acceptEdits: 'acceptEdits',
  plan: 'plan',
  bypassPermissions: 'bypassPermissions',
};

const MAX_CLI_SESSIONS = 4;
const CLI_IDLE_TTL_MS = 10 * 60 * 1000;
const CLI_TURN_TIMEOUT_MS = 120 * 1000;
const cliSessions = new Map();

function sanitizeSessionId(raw) {
  const s = String(raw || '').trim();
  return /^[a-zA-Z0-9_-]{1,64}$/.test(s) ? s : 'default';
}

// Best-effort transcript lookup for --resume (isolated config dir, operator
// CLAUDE_CONFIG_DIR, or default ~/.claude). Missing file → no resume → the
// spawn behaves exactly like a fresh session (graceful degradation).
function sessionTranscriptExists(sessionId) {
  const slug = String(WORKSPACE_ROOT || process.cwd()).replace(/[^a-zA-Z0-9]+/g, '-');
  const file = `${sessionId}.jsonl`;
  const candidates = [];
  if (process.env.CLAUDE_CONFIG_DIR) {
    candidates.push(path.join(process.env.CLAUDE_CONFIG_DIR, 'projects', slug, file));
  }
  candidates.push(path.join(os.tmpdir(), 'skye-web-config', 'projects', slug, file));
  candidates.push(path.join(os.homedir(), '.claude', 'projects', slug, file));
  return candidates.some((p) => {
    try {
      return fs.existsSync(p);
    } catch {
      return false;
    }
  });
}

function resolveCliModel(raw) {
  const key = String(raw || 'default').trim();
  if (Object.prototype.hasOwnProperty.call(MODEL_CLI_MAP, key)) {
    return MODEL_CLI_MAP[key];
  }
  if (/^(opus|sonnet|haiku|claude-[a-zA-Z0-9._-]+)$/.test(key)) {
    return key;
  }
  return null;
}

function formatToolArgs(input) {
  if (!input || typeof input !== 'object') return '';
  if (typeof input.file_path === 'string') return input.file_path;
  if (typeof input.command === 'string') return input.command;
  if (typeof input.pattern === 'string') {
    return input.path ? `${input.pattern} in ${input.path}` : input.pattern;
  }
  if (typeof input.url === 'string') return input.url;
  if (typeof input.query === 'string') return input.query;
  try {
    const s = JSON.stringify(input);
    return s.length > 120 ? s.slice(0, 117) + '…' : s;
  } catch {
    return '';
  }
}

function formatToolResultText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === 'string' ? part : part && part.text ? String(part.text) : ''))
      .filter(Boolean)
      .join('\n');
  }
  if (content == null) return '';
  try {
    return JSON.stringify(content, null, 2);
  } catch {
    return String(content);
  }
}

function summarizeText(text, isError) {
  const clean = String(text || '').trim();
  if (!clean) return isError ? 'Tool error' : 'Done';
  const lines = clean.split(/\r?\n/);
  if (isError) return lines[0].slice(0, 120);
  return `${lines.length} line${lines.length === 1 ? '' : 's'}`;
}

class ClaudeCliWorker {
  constructor(sessionId, mode, model) {
    this.sessionId = sessionId;
    this.mode = mode;
    this.model = model;
    this.cliSessionId = null;
    this.tools = [];
    this.stdoutBuf = '';
    this.stderrTail = '';
    this.active = null;
    this.closed = false;
    this.lastUsedAt = Date.now();

    const permMode = MODE_CLI_MAP[mode] || 'dontAsk';
    const args = [
      DIST_ENTRY,
      '-p',
      '--verbose',
      '--no-session-persistence',
      '--input-format', 'stream-json',
      '--output-format', 'stream-json',
      '--permission-mode', permMode,
    ];
    if (model) {
      args.push('--model', model);
    }

    const env = {
      ...process.env,
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
      DISABLE_TELEMETRY: '1',
      DISABLE_AUTOUPDATER: '1',
      NO_COLOR: '1',
    };
    env.NODE_OPTIONS = `${env.NODE_OPTIONS ? `${env.NODE_OPTIONS} ` : ''}--max-old-space-size=192`;

    this.proc = spawn(process.execPath, args, {
      cwd: WORKSPACE_ROOT,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    this.proc.stdout.setEncoding('utf8');
    this.proc.stdout.on('data', (chunk) => this._onStdout(chunk));
    this.proc.stderr.setEncoding('utf8');
    this.proc.stderr.on('data', (chunk) => {
      this.stderrTail = (this.stderrTail + chunk).slice(-4096);
    });
    this.proc.on('error', (err) => this._onExit(err));
    this.proc.on('close', (code, signal) => {
      this._onExit(
        code === 0 ? null : new Error(`claude-code exited (${code ?? signal})${this.stderrTail.trim() ? `: ${this.stderrTail.trim().slice(0, 400)}` : ''}`)
      );
    });
  }

  _onStdout(chunk) {
    this.stdoutBuf += chunk;
    const lines = this.stdoutBuf.split('\n');
    this.stdoutBuf = lines.pop() || '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      let msg;
      try {
        msg = JSON.parse(trimmed);
      } catch {
        continue;
      }
      this._handleEvent(msg);
    }
  }

  _handleEvent(msg) {
    if (msg.type === 'system' && msg.subtype === 'init') {
      this.cliSessionId = msg.session_id || this.cliSessionId;
      if (Array.isArray(msg.tools)) this.tools = msg.tools;
      return;
    }
    const turn = this.active;
    if (!turn) return;

    if (msg.type === 'assistant' && msg.message && Array.isArray(msg.message.content)) {
      for (const block of msg.message.content) {
        if (block && block.type === 'tool_use') {
          turn.pendingTools.set(block.id, {
            tool: block.name || 'Tool',
            args: formatToolArgs(block.input),
            isBash: block.name === 'Bash',
          });
        } else if (block && block.type === 'text' && typeof block.text === 'string' && block.text.length > 0) {
          turn.assistantTexts.push(block.text);
        }
      }
      return;
    }

    if (msg.type === 'user' && msg.message && Array.isArray(msg.message.content)) {
      for (const block of msg.message.content) {
        if (block && block.type === 'tool_result') {
          const meta = turn.pendingTools.get(block.tool_use_id) || { tool: 'Tool', args: '', isBash: false };
          turn.pendingTools.delete(block.tool_use_id);
          const detail = formatToolResultText(block.content);
          const isErr = Boolean(block.is_error);
          turn.steps.push({
            type: 'tool',
            tool: meta.tool,
            args: meta.args,
            summary: summarizeText(detail, isErr),
            detail: detail.slice(0, 16000),
            status: isErr ? 'err' : 'ok',
            isBash: meta.isBash,
          });
        }
      }
      return;
    }

    if (msg.type === 'result') {
      // Flush any tool calls that never emitted a paired tool_result
      for (const meta of turn.pendingTools.values()) {
        turn.steps.push({
          type: 'tool',
          tool: meta.tool,
          args: meta.args,
          summary: 'Dispatched',
          detail: '',
          status: 'ok',
          isBash: meta.isBash,
        });
      }
      turn.pendingTools.clear();
      clearTimeout(turn.timer);
      const responseText =
        typeof msg.result === 'string' && msg.result.length > 0
          ? msg.result
          : turn.assistantTexts.join('\n\n');
      this.active = null;
      this.lastUsedAt = Date.now();
      turn.resolve({
        engine: 'skye-agent-dist',
        steps: turn.steps,
        response: responseText,
        sessionId: msg.session_id || this.cliSessionId || this.sessionId,
        tools: this.tools,
        isError: Boolean(msg.is_error),
        numTurns: typeof msg.num_turns === 'number' ? msg.num_turns : 1,
        durationMs: typeof msg.duration_ms === 'number' ? msg.duration_ms : 0,
        totalCostUsd: typeof msg.total_cost_usd === 'number' ? msg.total_cost_usd : 0,
        usage: msg.usage || null,
      });
    }
  }

  _onExit(err) {
    if (this.closed) return;
    this.closed = true;
    cliSessions.delete(this.sessionId);
    if (this.active) {
      const turn = this.active;
      this.active = null;
      clearTimeout(turn.timer);
      turn.reject(err || new Error('claude-code process exited before completing turn'));
    }
  }

  sendTurn(prompt, onCancel) {
    if (this.closed) {
      return Promise.reject(new Error('claude-code worker is closed'));
    }
    if (this.active) {
      return Promise.reject(new Error('A turn is already in progress for this session'));
    }
    this.lastUsedAt = Date.now();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.active) {
          this.kill();
          reject(new Error('Turn timed out after 120s'));
        }
      }, CLI_TURN_TIMEOUT_MS);
      this.active = {
        resolve,
        reject,
        timer,
        pendingTools: new Map(),
        steps: [],
        assistantTexts: [],
      };
      if (onCancel) {
        onCancel(() => {
          if (this.active) {
            this.kill();
          }
        });
      }
      const payload = JSON.stringify({
        type: 'user',
        message: { role: 'user', content: String(prompt || '') },
      });
      this.proc.stdin.write(payload + '\n', (writeErr) => {
        if (writeErr && this.active) {
          clearTimeout(timer);
          this.active = null;
          reject(writeErr);
        }
      });
    });
  }

  kill() {
    if (this.closed) return;
    this.closed = true;
    cliSessions.delete(this.sessionId);
    if (this.active) {
      const turn = this.active;
      this.active = null;
      clearTimeout(turn.timer);
      turn.reject(new Error('Turn aborted'));
    }
    try {
      this.proc.stdin.end();
    } catch {
      // ignore
    }
    try {
      this.proc.kill('SIGTERM');
    } catch {
      // ignore
    }
  }
}

function evictIdleCliSessions() {
  const now = Date.now();
  for (const [id, worker] of cliSessions.entries()) {
    if (!worker.active && now - worker.lastUsedAt > CLI_IDLE_TTL_MS) {
      worker.kill();
    }
  }
  while (cliSessions.size >= MAX_CLI_SESSIONS) {
    const oldest = [...cliSessions.values()]
      .filter((w) => !w.active)
      .sort((a, b) => a.lastUsedAt - b.lastUsedAt)[0];
    if (!oldest) break;
    oldest.kill();
  }
}

function resetCliSession(rawSessionId) {
  const sessionId = sanitizeSessionId(rawSessionId);
  const existing = cliSessions.get(sessionId);
  if (existing) {
    existing.kill();
    return true;
  }
  return false;
}

async function runRealClaudeTurn({ prompt, mode, model, sessionId }, onCancel) {
  const id = sanitizeSessionId(sessionId);
  const normMode = Object.prototype.hasOwnProperty.call(MODE_CLI_MAP, mode) ? mode : 'default';
  const normModel = resolveCliModel(model);
  let worker = cliSessions.get(id);
  if (worker && (worker.closed || worker.mode !== normMode || worker.model !== normModel)) {
    worker.kill();
    worker = null;
  }
  if (!worker) {
    evictIdleCliSessions();
    worker = new ClaudeCliWorker(id, normMode, normModel);
    cliSessions.set(id, worker);
  }
  return worker.sendTurn(prompt, onCancel);
}

const activeLiveProcs = new Set();
const MAX_LIVE_PROCS = 4;
// Always-on stdio sessions: the CLI process + event stream live here,
// independent of any single WebSocket (reload/disconnect never kills them).
const sessionManager = createSessionManager();
sessionManager.startSweep();

function ensureIsolatedClaudeConfig(apiKeyOverride) {
  if (process.env.CLAUDE_WEB_USE_DEFAULT_CONFIG === '1' || process.env.CLAUDE_CONFIG_DIR) {
    return process.env.CLAUDE_CONFIG_DIR || null;
  }
  const dir = path.join(os.tmpdir(), 'skye-web-config');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const cfgPath = path.join(dir, '.claude.json');
  let cfg = {};
  if (fs.existsSync(cfgPath)) {
    try {
      cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    } catch {
      cfg = {};
    }
  }
  cfg.hasCompletedOnboarding = true;
  if (!cfg.theme) cfg.theme = 'dark';
  if (!cfg.companion) {
    cfg.companion = {
      name: 'Pip',
      personality: 'Curious, loyal, quietly judging your semicolons.',
      hatchedAt: Date.now(),
    };
  }
  cfg.projects = cfg.projects && typeof cfg.projects === 'object' ? cfg.projects : {};
  cfg.projects[WORKSPACE_ROOT] = {
    ...(cfg.projects[WORKSPACE_ROOT] || {}),
    hasTrustDialogAccepted: true,
  };
  const keyToApprove = apiKeyOverride || process.env.ANTHROPIC_API_KEY;
  if (keyToApprove) {
    const tail = String(keyToApprove).slice(-20);
    const existing =
      cfg.customApiKeyResponses && Array.isArray(cfg.customApiKeyResponses.approved)
        ? cfg.customApiKeyResponses.approved
        : [];
    cfg.customApiKeyResponses = {
      approved: existing.includes(tail) ? existing : [...existing, tail],
      rejected:
        cfg.customApiKeyResponses && Array.isArray(cfg.customApiKeyResponses.rejected)
          ? cfg.customApiKeyResponses.rejected
          : [],
    };
  }
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2), { mode: 0o600 });
  // Ensure WebFetch skips Anthropic's hardcoded api.anthropic.com/api/web/domain_info
  // preflight check in isolated Clew sessions so direct URL fetches work on Render
  // and with non-Anthropic providers (respecting any explicit user override).
  const settingsPath = path.join(dir, 'settings.json');
  let settings = {};
  if (fs.existsSync(settingsPath)) {
    try {
      settings = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    } catch {
      settings = {};
    }
  }
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) settings = {};
  if (settings.skipWebFetchPreflight === undefined) {
    settings.skipWebFetchPreflight = true;
    fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2), { mode: 0o600 });
  }
  return dir;
}

const pluginsApi = createPluginsApi({
  distEntry: DIST_ENTRY,
  workspaceRoot: WORKSPACE_ROOT,
  resolveConfigDir: () => ensureIsolatedClaudeConfig(null),
  sendJson,
  readJsonBody,
});

const uploadsService = createUploadService({ sendJson });
const modelsService = createModelsService();

const skillsService = createSkillsService({
  workspaceRoot: WORKSPACE_ROOT,
  resolveConfigDir: () => ensureIsolatedClaudeConfig(null),
  pluginsApi,
  sendJson,
});
const buddyService = createBuddyService({
  ensureIsolatedClaudeConfig,
  sendJson,
  readJsonBody,
});

function validateBaseUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  try {
    const parsed = new URL(s);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

function validateModelArg(raw) {
  const s = String(raw || '').trim();
  if (!s || s === 'default') return null;
  return /^[a-zA-Z0-9._:/-]{1,100}$/.test(s) ? s : null;
}

function buildCliEnv(opts = {}) {
  const env = {
    ...process.env,
    TERM: 'xterm-256color',
    COLORTERM: 'truecolor',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    DISABLE_TELEMETRY: '1',
    DISABLE_AUTOUPDATER: '1',
  };
  // Option 1 (PR #111): bound each CLI child's JS heap so a single session
  // can't balloon the container (node baseline + the 27MB bundle live
  // outside this cap; this bounds the runtime working heap).
  env.NODE_OPTIONS = `${env.NODE_OPTIONS ? `${env.NODE_OPTIONS} ` : ''}--max-old-space-size=192`;
  if (PUBLIC_OAUTH_ORIGIN) {
    env.MCP_OAUTH_PUBLIC_CALLBACK_URL = `${PUBLIC_OAUTH_ORIGIN}/oauth/callback`;
    // SEP-991 CIMD strictly requires an HTTPS URL with a non-root pathname
    if (PUBLIC_OAUTH_ORIGIN.startsWith('https://')) {
      env.MCP_OAUTH_CLIENT_METADATA_URL = `${PUBLIC_OAUTH_ORIGIN}/oauth/client-metadata.json`;
    }
  }
  const safeBaseUrl = validateBaseUrl(opts.baseUrl);
  const proxyProv = !safeBaseUrl ? getProxyProvider(opts.providerId) : null;
  const runtimeAnthropicKey = !proxyProv ? getRuntimeKey('anthropic') : '';

  if (opts.useDefaultConfig) {
    delete env.CLAUDE_CONFIG_DIR;
  } else {
    const cfgDir = ensureIsolatedClaudeConfig(runtimeAnthropicKey || null);
    if (cfgDir) env.CLAUDE_CONFIG_DIR = cfgDir;
  }

  if (proxyProv) {
    const effort = typeof proxyProv.normalizeEffort === 'function'
      ? proxyProv.normalizeEffort(opts.reasoningEffort)
      : 'high';
    const modelAlias = opts.customModel || proxyProv.defaultModel;
    env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${PORT}/proxy/${proxyProv.id}/effort/${effort}`;
    env.ANTHROPIC_AUTH_TOKEN = PROXY_TOKEN;
    delete env.ANTHROPIC_API_KEY;
    env.API_TIMEOUT_MS = env.API_TIMEOUT_MS || '600000';
    if (modelAlias) {
      env.ANTHROPIC_CUSTOM_MODEL_OPTION = modelAlias;
      env.ANTHROPIC_DEFAULT_HAIKU_MODEL = modelAlias;
      env.ANTHROPIC_DEFAULT_OPUS_MODEL = modelAlias;
      env.ANTHROPIC_DEFAULT_SONNET_MODEL = modelAlias;
      env.ANTHROPIC_SMALL_FAST_MODEL = modelAlias;
      env.CLAUDE_CODE_SUBAGENT_MODEL = modelAlias;
    }
    if (effort === 'none') {
      env.CLAUDE_CODE_DISABLE_THINKING = '1';
      env.CLAUDE_CODE_DISABLE_ADAPTIVE_THINKING = '1';
    }
    return env;
  }

  if (runtimeAnthropicKey) {
    env.ANTHROPIC_API_KEY = runtimeAnthropicKey;
    delete env.ANTHROPIC_AUTH_TOKEN;
  }

  if (safeBaseUrl) {
    env.ANTHROPIC_BASE_URL = safeBaseUrl;
    if (opts.customModel) {
      env.ANTHROPIC_CUSTOM_MODEL_OPTION = opts.customModel;
      env.ANTHROPIC_DEFAULT_HAIKU_MODEL = opts.customModel;
      env.ANTHROPIC_DEFAULT_OPUS_MODEL = opts.customModel;
      env.ANTHROPIC_DEFAULT_SONNET_MODEL = opts.customModel;
      env.ANTHROPIC_SMALL_FAST_MODEL = opts.customModel;
      env.CLAUDE_CODE_SUBAGENT_MODEL = opts.customModel;
    }
  }
  return env;
}

function wsSendJson(ws, obj) {
  if (ws.readyState === ws.OPEN) {
    try {
      ws.send(JSON.stringify(obj));
    } catch {
      // ignore
    }
  }
}

function clampInt(raw, min, max, fallback) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    for (const worker of [...cliSessions.values()]) {
      worker.kill();
    }
    for (const proc of [...activeLiveProcs]) {
      try {
        proc.kill('SIGTERM');
      } catch {
        // ignore
      }
    }
    process.exit(0);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;

  try {
    if (pathname === '/healthz' && (req.method === 'GET' || req.method === 'HEAD')) {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      if (req.method === 'HEAD') return res.end();
      return res.end(JSON.stringify({ ok: true }));
    }

    // Public OAuth Client ID Metadata Document (SEP-991) for CIMD-supporting MCP servers
    if (pathname === '/oauth/client-metadata.json' && req.method === 'GET') {
      const origin = PUBLIC_OAUTH_ORIGIN || `${(req.headers['x-forwarded-proto'] || 'https').toString().split(',')[0].trim()}://${req.headers.host || 'localhost'}`;
      let safeOrigin = '';
      try {
        const u = new URL(origin);
        if (u.protocol === 'https:' || u.hostname === '127.0.0.1' || u.hostname === 'localhost') {
          safeOrigin = u.origin;
        }
      } catch {}
      if (!safeOrigin) return sendJson(res, 404, { error: 'Public OAuth origin not configured' });
      return sendJson(res, 200, {
        client_id: `${safeOrigin}/oauth/client-metadata.json`,
        client_name: 'Clew Code',
        client_uri: safeOrigin,
        redirect_uris: [`${safeOrigin}/oauth/callback`],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
      });
    }

    // Public OAuth callback endpoint (CSRF-protected strictly by 256-bit single-use `state`).
    // Never logs authorization codes or state values.
    if (pathname === '/oauth/callback' && req.method === 'GET') {
      pruneExpiredOAuthStates();
      const state = String(url.searchParams.get('state') || '');
      const code = String(url.searchParams.get('code') || '');
      const oauthErr = String(url.searchParams.get('error') || '');
      const oauthErrDesc = String(url.searchParams.get('error_description') || '');
      const sendHtml = (status, opts) => {
        res.writeHead(status, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer',
          'X-Content-Type-Options': 'nosniff',
        });
        res.end(renderOAuthCallbackPage(opts));
      };
      const entry = state ? activeOAuthStates.get(state) : null;
      if (!entry) {
        return sendHtml(400, {
          ok: false,
          title: 'Sign-in link expired',
          message: 'This OAuth callback is unknown, already used, or expired. Start sign-in again from Plugins in Clew.',
        });
      }
      // Single-use: consume immediately before async token exchange
      activeOAuthStates.delete(state);
      const { proc: targetProc, session: targetSession, serverName } = entry;
      // Session-scoped notify: the socket that started the OAuth flow may have
      // detached (reload / network drop) — deliver to whatever is attached now.
      const notifyBrowser = (env) => {
        for (const sock of (targetSession && targetSession.sockets) || []) {
          wsSendJson(sock, env);
        }
      };
      const displaySrv = serverName.includes(':') ? serverName.split(':').slice(2).join(':') || serverName : serverName;
      if (oauthErr) {
        const msg = oauthErrDesc ? `${oauthErr}: ${oauthErrDesc}` : oauthErr;
        notifyBrowser({ type: 'oauth_complete', serverName, ok: false, error: msg });
        return sendHtml(400, { ok: false, title: 'Sign-in canceled', message: msg });
      }
      if (!code) {
        return sendHtml(400, {
          ok: false,
          title: 'Missing authorization code',
          message: 'The provider did not include an authorization code. Please try signing in again.',
        });
      }
      try {
        const origin = PUBLIC_OAUTH_ORIGIN || `${(req.headers['x-forwarded-proto'] || 'https').toString().split(',')[0].trim()}://${req.headers.host || 'localhost'}`;
        const fullCbUrl = `${origin}/oauth/callback${url.search}`;
        await sendProcControlRequest(targetProc, {
          subtype: 'mcp_oauth_callback_url',
          serverName,
          callbackUrl: fullCbUrl,
        }, 45000);
        let reconnectError = '';
        let toolCount = 0;
        try {
          const recResp = await sendProcControlRequest(targetProc, {
            subtype: 'mcp_reconnect',
            serverName,
          }, 25000);
          if (recResp && Number.isFinite(Number(recResp.toolCount))) {
            toolCount = Number(recResp.toolCount);
          }
        } catch (recErr) {
          reconnectError = recErr && recErr.message ? recErr.message : 'Reconnect failed';
        }
        notifyBrowser({
          type: 'oauth_complete',
          serverName,
          ok: true,
          connected: !reconnectError,
          toolCount,
          ...(reconnectError ? { reconnectError } : {}),
        });
        if (reconnectError) {
          return sendHtml(200, {
            ok: true,
            title: `Signed in to ${displaySrv}`,
            message: `Token saved, but live reconnect failed (${reconnectError}). Return to Clew and tap Reconnect.`,
          });
        }
        return sendHtml(200, {
          ok: true,
          title: `Signed in to ${displaySrv}`,
          message: toolCount > 0
            ? `Connected with ${toolCount} tool${toolCount === 1 ? '' : 's'}. You can close this tab and return to Clew.`
            : 'You can close this tab and return to Clew.',
        });
      } catch (err) {
        const msg = err && err.message ? err.message : 'Token exchange failed';
        notifyBrowser({ type: 'oauth_complete', serverName, ok: false, error: msg });
        return sendHtml(500, {
          ok: false,
          title: 'Sign-in failed',
          message: msg,
        });
      }
    }

    if (pathname.startsWith('/proxy/')) {
      await handleProxyRequest(req, res, pathname);
      return;
    }

    if (!checkAccessAuth(req)) {
      if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH') {
        req.resume();
      }
      res.writeHead(401, {
        'WWW-Authenticate': 'Basic realm="Clew Code", charset="UTF-8"',
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      return res.end('Authentication required');
    }

    if (pathname.startsWith('/api/models')) {
      const handled = await modelsService.handleRequest(req, res, pathname);
      if (handled) return;
    }

    if (pathname === '/api/providers' && req.method === 'GET') {
      return sendJson(res, 200, { providers: listProvidersSafe() });
    }

    if (pathname.startsWith('/api/plugins')) {
      const handled = await pluginsApi.handleRequest(req, res, pathname, url);
      if (handled) return;
    }

    if (pathname === '/api/skills') {
      if (skillsService.handleRequest(req, res, pathname)) return;
    }

    if (pathname === '/api/sessions' && req.method === 'GET') {
      return sendJson(res, 200, { ok: true, sessions: sessionManager.list() });
    }

    if (pathname.startsWith('/api/uploads')) {
      const handled = await uploadsService.handleRequest(req, res, pathname, url);
      if (handled) return;
    }

    if (pathname.startsWith('/api/buddy')) {
      const handled = await buddyService.handleRequest(req, res, pathname);
      if (handled) return;
    }

    if ((pathname === '/gui' || pathname === '/gui/') && (req.method === 'GET' || req.method === 'HEAD')) {
      const guiIndex = path.join(PUBLIC_DIR, 'gui', 'index.html');
      if (fs.existsSync(guiIndex)) {
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
        });
        if (req.method === 'HEAD') return res.end();
        fs.createReadStream(guiIndex).pipe(res);
        return;
      }
    }

    if (pathname === '/api/providers/key' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const id = String(body.provider || '').trim().toLowerCase();
      if (id !== 'anthropic' && !getProxyProvider(id)) {
        return sendJson(res, 404, { ok: false, error: `Unknown provider: ${id || '(empty)'}` });
      }
      const saved = setRuntimeKey(id, body.apiKey);
      if (!saved.ok) {
        return sendJson(res, 400, saved);
      }
      console.log(`[keys] updated in-memory key for provider=${id} (${saved.keyHint})`);
      return sendJson(res, 200, saved);
    }

    if (pathname === '/api/providers/key' && req.method === 'DELETE') {
      const id = String(url.searchParams.get('provider') || '').trim().toLowerCase();
      if (id !== 'anthropic' && !getProxyProvider(id)) {
        return sendJson(res, 404, { ok: false, error: `Unknown provider: ${id || '(empty)'}` });
      }
      clearRuntimeKey(id);
      const prov = getProxyProvider(id);
      const envName = prov ? prov.apiKeyEnv : 'ANTHROPIC_API_KEY';
      const info = getKeyInfo(id, envName);
      console.log(`[keys] cleared in-memory key for provider=${id} fallbackEnv=${info.keyConfigured}`);
      return sendJson(res, 200, { ok: true, provider: id, ...info });
    }

    if (pathname === '/api/providers/test' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const id = String(body.provider || 'anthropic').trim().toLowerCase();
      if (id === 'anthropic') {
        const info = getKeyInfo('anthropic', 'ANTHROPIC_API_KEY');
        const keyConfigured = info.keyConfigured || hasApiCredentials();
        return sendJson(res, 200, {
          ok: keyConfigured,
          provider: 'anthropic',
          keyConfigured,
          keySource: info.keyConfigured ? info.keySource : (keyConfigured ? 'env' : 'none'),
          latencyMs: 0,
          error: keyConfigured ? null : 'ANTHROPIC_API_KEY is not set.',
        });
      }
      const prov = getProxyProvider(id);
      if (!prov) {
        return sendJson(res, 404, { ok: false, error: `Unknown provider: ${id}` });
      }
      const probe = await probeProvider(prov, 8000);
      return sendJson(res, 200, probe);
    }

    if (pathname === '/api/info' && req.method === 'GET') {
      const diag = getCachedDiagnostics(url.searchParams.get('refresh') === '1');
      const branchRes = await execCmd('git', ['rev-parse', '--abbrev-ref', 'HEAD']);
      const logRes = await execCmd('git', ['log', '-n', '5', '--pretty=format:%h\t%ar\t%s']);
      const recentActivity = logRes.exitCode === 0 && logRes.stdout.trim()
        ? logRes.stdout.trim().split('\n').map((line) => {
            const [hash, timestamp, text] = line.split('\t');
            return { hash, timestamp, text };
          })
        : [];
      const files = getWorkspaceFiles();
      return sendJson(res, 200, {
        ...diag,
        gitBranch: branchRes.exitCode === 0 ? branchRes.stdout.trim() : 'unknown',
        recentActivity,
        totalFiles: files.length,
      });
    }

    if (pathname === '/api/files' && req.method === 'GET') {
      const q = (url.searchParams.get('q') || '').toLowerCase();
      const files = getWorkspaceFiles();
      const matched = q
        ? files.filter((f) => f.toLowerCase().includes(q))
        : files;
      return sendJson(res, 200, { files: matched.slice(0, 40), total: matched.length });
    }

    if (pathname === '/api/git' && req.method === 'GET') {
      const [statusRes, diffRes, logRes] = await Promise.all([
        execCmd('git', ['status', '-sb']),
        execCmd('git', ['diff', '--stat', '--patch', '--', ':!claude-code-main.zip']),
        execCmd('git', ['log', '-n', '8', '--oneline']),
      ]);
      return sendJson(res, 200, {
        status: statusRes.stdout || statusRes.stderr,
        diff: diffRes.stdout || '',
        log: logRes.stdout || '',
      });
    }

    if (pathname === '/api/workspace/list' && req.method === 'GET') {
      const rootReal = fs.realpathSync(WORKSPACE_ROOT);
      const rawDir = String(url.searchParams.get('dir') || '').replace(/^\/+/, '');
      const q = String(url.searchParams.get('q') || '').trim().toLowerCase();
      const targetAbs = rawDir ? path.resolve(WORKSPACE_ROOT, rawDir) : WORKSPACE_ROOT;
      if (targetAbs !== WORKSPACE_ROOT && !targetAbs.startsWith(WORKSPACE_ROOT + path.sep)) {
        return sendJson(res, 403, { error: 'Path escapes workspace root' });
      }
      const relCheck = path.relative(WORKSPACE_ROOT, targetAbs).split(path.sep).join('/');
      if (relCheck === '.git' || relCheck.startsWith('.git/')) {
        return sendJson(res, 403, { error: 'Access to .git is forbidden' });
      }
      if (!fs.existsSync(targetAbs)) return sendJson(res, 200, { dir: rawDir, entries: [] });
      const targetReal = fs.realpathSync(targetAbs);
      if (targetReal !== rootReal && !targetReal.startsWith(rootReal + path.sep)) {
        return sendJson(res, 403, { error: 'Path escapes workspace root' });
      }

      if (q) {
        const matches = [];
        const walk = (absDir, depth) => {
          if (depth > 6 || matches.length >= 60) return;
          let items;
          try { items = fs.readdirSync(absDir, { withFileTypes: true }); } catch { return; }
          for (const d of items) {
            if (matches.length >= 60) return;
            if (d.name === '.git' || d.name === 'node_modules') continue;
            const childAbs = path.join(absDir, d.name);
            const rel = path.relative(rootReal, childAbs).split(path.sep).join('/');
            if (rel.toLowerCase().includes(q)) {
              let size = 0;
              let mtimeMs = 0;
              try {
                const st = fs.statSync(childAbs);
                size = st.size;
                mtimeMs = st.mtimeMs;
              } catch {}
              matches.push({ name: d.name, path: rel, type: d.isDirectory() ? 'dir' : 'file', size, mtimeMs });
            }
            if (d.isDirectory()) walk(childAbs, depth + 1);
          }
        };
        walk(rootReal, 0);
        matches.sort((a, b) => (a.type === b.type ? a.path.localeCompare(b.path) : (a.type === 'dir' ? -1 : 1)));
        return sendJson(res, 200, { dir: rawDir, query: q, entries: matches });
      }

      let dirents;
      try { dirents = fs.readdirSync(targetReal, { withFileTypes: true }); } catch (err) {
        return sendJson(res, 500, { error: err.message });
      }
      const entries = [];
      for (const d of dirents) {
        if (d.name === '.git') continue;
        const childAbs = path.join(targetReal, d.name);
        const rel = path.relative(rootReal, childAbs).split(path.sep).join('/');
        let size = 0;
        let mtimeMs = 0;
        try {
          const st = fs.statSync(childAbs);
          size = st.size;
          mtimeMs = st.mtimeMs;
        } catch {}
        entries.push({ name: d.name, path: rel, type: d.isDirectory() ? 'dir' : 'file', size, mtimeMs });
      }
      entries.sort((a, b) => {
        if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
        return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
      });
      return sendJson(res, 200, { dir: path.relative(rootReal, targetReal).split(path.sep).join('/'), entries });
    }

    if (pathname === '/api/workspace/save' && req.method === 'POST') {
      const body = await readJsonBody(req, 1024 * 1024);
      const rawPath = String(body.path || '').trim();
      if (!rawPath) return sendJson(res, 400, { error: 'Missing path' });
      const rootReal = fs.realpathSync(WORKSPACE_ROOT);
      const abs = path.isAbsolute(rawPath) ? path.resolve(rawPath) : path.resolve(WORKSPACE_ROOT, rawPath);
      if (abs === WORKSPACE_ROOT || !abs.startsWith(WORKSPACE_ROOT + path.sep)) {
        return sendJson(res, 403, { error: 'Path escapes workspace root' });
      }
      const rel = path.relative(WORKSPACE_ROOT, abs).split(path.sep).join('/');
      if (rel === '.git' || rel.startsWith('.git/')) {
        return sendJson(res, 403, { error: 'Refusing to write inside .git' });
      }
      const parent = path.dirname(abs);
      fs.mkdirSync(parent, { recursive: true });
      const parentReal = fs.realpathSync(parent);
      if (parentReal !== rootReal && !parentReal.startsWith(rootReal + path.sep)) {
        return sendJson(res, 403, { error: 'Parent escapes workspace root' });
      }
      const content = String(body.content ?? '');
      const finalPath = path.join(parentReal, path.basename(abs));
      if (fs.existsSync(finalPath)) {
        const finalReal = fs.realpathSync(finalPath);
        if (finalReal === rootReal || !finalReal.startsWith(rootReal + path.sep)) {
          return sendJson(res, 403, { error: 'Target escapes workspace root' });
        }
        const relReal = path.relative(rootReal, finalReal).split(path.sep).join('/');
        if (relReal === '.git' || relReal.startsWith('.git/')) {
          return sendJson(res, 403, { error: 'Refusing to write inside .git' });
        }
      } else {
        try {
          if (fs.lstatSync(finalPath).isSymbolicLink()) {
            return sendJson(res, 403, { error: 'Refusing to write through dangling symlink' });
          }
        } catch {}
      }
      fs.writeFileSync(finalPath, content, 'utf8');
      getWorkspaceFiles(true);
      return sendJson(res, 200, { path: rel, bytes: Buffer.byteLength(content, 'utf8') });
    }

    if (pathname === '/api/workspace/read' && req.method === 'GET') {
      const rawPath = String(url.searchParams.get('path') || '').trim();
      if (!rawPath) return sendJson(res, 400, { error: 'Missing path' });
      const rootReal = fs.realpathSync(WORKSPACE_ROOT);
      const abs = path.isAbsolute(rawPath) ? path.resolve(rawPath) : path.resolve(WORKSPACE_ROOT, rawPath);
      if (abs === WORKSPACE_ROOT || !abs.startsWith(WORKSPACE_ROOT + path.sep)) {
        return sendJson(res, 403, { error: 'Path escapes workspace root' });
      }
      const rel = path.relative(WORKSPACE_ROOT, abs).split(path.sep).join('/');
      if (rel === '.git' || rel.startsWith('.git/')) {
        return sendJson(res, 403, { error: 'Access to .git is forbidden' });
      }
      if (!fs.existsSync(abs)) return sendJson(res, 200, { path: rel, content: '', missing: true });
      const real = fs.realpathSync(abs);
      if (real !== rootReal && !real.startsWith(rootReal + path.sep)) {
        return sendJson(res, 403, { error: 'Path escapes workspace root' });
      }
      const st = fs.statSync(real);
      if (!st.isFile()) return sendJson(res, 400, { error: 'Not a file' });
      if (st.size > 1024 * 1024) return sendJson(res, 413, { error: 'File too large (1 MB max)' });
      return sendJson(res, 200, { path: rel, content: fs.readFileSync(real, 'utf8'), missing: false });
    }

    if (pathname === '/api/workspace/delete' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const rawPath = String(body.path || '').trim();
      if (!rawPath) return sendJson(res, 400, { error: 'Missing path' });
      const rootReal = fs.realpathSync(WORKSPACE_ROOT);
      const abs = path.isAbsolute(rawPath) ? path.resolve(rawPath) : path.resolve(WORKSPACE_ROOT, rawPath);
      if (abs === WORKSPACE_ROOT || !abs.startsWith(WORKSPACE_ROOT + path.sep)) {
        return sendJson(res, 403, { error: 'Path escapes workspace root' });
      }
      const rel = path.relative(WORKSPACE_ROOT, abs).split(path.sep).join('/');
      if (rel === '.git' || rel.startsWith('.git/')) {
        return sendJson(res, 403, { error: 'Refusing to delete inside .git' });
      }
      if (!fs.existsSync(abs)) return sendJson(res, 404, { error: 'Not found' });
      const real = fs.realpathSync(abs);
      if (real === rootReal || !real.startsWith(rootReal + path.sep)) {
        return sendJson(res, 403, { error: 'Path escapes workspace root' });
      }
      const st = fs.statSync(real);
      if (!st.isFile()) return sendJson(res, 400, { error: 'Only files can be deleted from the viewer' });
      fs.unlinkSync(real);
      getWorkspaceFiles(true);
      return sendJson(res, 200, { deleted: rel });
    }

    if (pathname === '/api/workspace/download' && req.method === 'GET') {
      const rawPath = String(url.searchParams.get('path') || '').trim();
      const asDl = url.searchParams.get('dl') === '1';
      if (!rawPath) return sendJson(res, 400, { error: 'Missing path' });
      const rootReal = fs.realpathSync(WORKSPACE_ROOT);
      const abs = path.isAbsolute(rawPath) ? path.resolve(rawPath) : path.resolve(WORKSPACE_ROOT, rawPath);
      if (abs === WORKSPACE_ROOT || !abs.startsWith(WORKSPACE_ROOT + path.sep)) {
        return sendJson(res, 403, { error: 'Path escapes workspace root' });
      }
      const relCheck = path.relative(WORKSPACE_ROOT, abs).split(path.sep).join('/');
      if (relCheck === '.git' || relCheck.startsWith('.git/')) {
        return sendJson(res, 403, { error: 'Access to .git is forbidden' });
      }
      if (!fs.existsSync(abs)) return sendJson(res, 404, { error: 'Not found' });
      const real = fs.realpathSync(abs);
      if (real !== rootReal && !real.startsWith(rootReal + path.sep)) {
        return sendJson(res, 403, { error: 'Path escapes workspace root' });
      }
      const relReal = path.relative(rootReal, real).split(path.sep).join('/');
      if (relReal === '.git' || relReal.startsWith('.git/')) {
        return sendJson(res, 403, { error: 'Access to .git is forbidden' });
      }
      const st = fs.statSync(real);
      if (!st.isFile() || st.size > 5 * 1024 * 1024) {
        return sendJson(res, 400, { error: 'Unsupported or oversized file (>5MB)' });
      }
      const ext = path.extname(real).toLowerCase();
      const mimeMap = {
        '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
        '.svg': 'image/svg+xml', '.json': 'application/json; charset=utf-8', '.css': 'text/css; charset=utf-8',
        '.js': 'text/javascript; charset=utf-8', '.md': 'text/markdown; charset=utf-8',
      };
      const safeType = (!asDl && (ext === '.html' || ext === '.htm' || ext === '.svg'))
        ? 'text/plain; charset=utf-8'
        : (mimeMap[ext] || 'text/plain; charset=utf-8');
      const headers = {
        'Content-Type': asDl ? 'application/octet-stream' : safeType,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
      };
      if (asDl) {
        headers['Content-Disposition'] = `attachment; filename="${path.basename(real).replace(/"/g, '')}"`;
      }
      res.writeHead(200, headers);
      return fs.createReadStream(real).pipe(res);
    }

    if (pathname === '/api/workspace/ports' && req.method === 'GET') {
      const seen = new Set();
      for (const procFile of ['/proc/net/tcp', '/proc/net/tcp6']) {
        let raw = '';
        try { raw = fs.readFileSync(procFile, 'utf8'); } catch { continue; }
        const lines = raw.split('\n').slice(1);
        for (const line of lines) {
          const cols = line.trim().split(/\s+/);
          if (cols.length < 4 || cols[3] !== '0A') continue; // 0A = TCP_LISTEN
          const parts = (cols[1] || '').split(':');
          if (parts.length < 2) continue;
          const p = parseInt(parts[1], 16);
          if (!Number.isInteger(p) || p < 1024 || p > 65535 || p === PORT) continue;
          seen.add(p);
        }
      }
      const ports = [...seen].sort((a, b) => a - b).map((p) => ({
        port: p,
        label: `localhost:${p}`,
        url: `/api/preview/port/${p}/`,
      }));
      return sendJson(res, 200, { ports, selfPort: PORT });
    }

    const rawReqPath = String(req.url || '').split('?')[0];
    if (rawReqPath.startsWith('/api/preview/file/') && /(?:^|\/)(?:\.\.|%2e%2e)(?:\/|%2f|$)/i.test(rawReqPath)) {
      return sendJson(res, 403, { error: 'Path escapes workspace root' });
    }
    if (pathname.startsWith('/api/preview/file/') && (req.method === 'GET' || req.method === 'HEAD')) {
      let decodedRel = '';
      try {
        decodedRel = decodeURIComponent(pathname.slice('/api/preview/file/'.length));
      } catch {
        return sendJson(res, 400, { error: 'Invalid path encoding' });
      }
      const cleanRel = decodedRel.replace(/^\/+/, '');
      const rootReal = fs.realpathSync(WORKSPACE_ROOT);
      const abs = cleanRel ? path.resolve(WORKSPACE_ROOT, cleanRel) : WORKSPACE_ROOT;
      if (abs !== WORKSPACE_ROOT && !abs.startsWith(WORKSPACE_ROOT + path.sep)) {
        return sendJson(res, 403, { error: 'Path escapes workspace root' });
      }
      const relCheck = path.relative(WORKSPACE_ROOT, abs).split(path.sep).join('/');
      if (relCheck === '.git' || relCheck.startsWith('.git/')) {
        return sendJson(res, 403, { error: 'Access to .git is forbidden' });
      }
      if (!fs.existsSync(abs)) {
        return sendJson(res, 404, { error: 'Preview file not found' });
      }
      let real = fs.realpathSync(abs);
      if (real !== rootReal && !real.startsWith(rootReal + path.sep)) {
        return sendJson(res, 403, { error: 'Path escapes workspace root' });
      }
      const relReal = path.relative(rootReal, real).split(path.sep).join('/');
      if (relReal === '.git' || relReal.startsWith('.git/')) {
        return sendJson(res, 403, { error: 'Access to .git is forbidden' });
      }
      let st = fs.statSync(real);
      if (st.isDirectory()) {
        if (!pathname.endsWith('/')) {
          res.writeHead(302, { Location: `${pathname}/${url.search}` });
          return res.end();
        }
        const indexAbs = path.join(real, 'index.html');
        if (!fs.existsSync(indexAbs)) {
          return sendJson(res, 404, { error: 'No index.html in directory' });
        }
        const indexReal = fs.realpathSync(indexAbs);
        if (!indexReal.startsWith(rootReal + path.sep)) {
          return sendJson(res, 403, { error: 'Path escapes workspace root' });
        }
        real = indexReal;
        st = fs.statSync(real);
      }
      if (!st.isFile() || st.size > 10 * 1024 * 1024) {
        return sendJson(res, 400, { error: 'Unsupported or oversized preview file (>10MB)' });
      }
      const ext = path.extname(real).toLowerCase();
      const mimeMap = {
        '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
        '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
        '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
        '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
        '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml',
        '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff',
        '.ttf': 'font/ttf', '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
        '.wasm': 'application/wasm',
      };
      const headers = {
        'Content-Type': mimeMap[ext] || 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
      };
      if (ext === '.html' || ext === '.htm' || ext === '.svg') {
        headers['Content-Security-Policy'] = "sandbox allow-scripts allow-forms allow-modals allow-popups; frame-ancestors 'self'";
      }
      res.writeHead(200, headers);
      if (req.method === 'HEAD') return res.end();
      return fs.createReadStream(real).pipe(res);
    }

    const previewPortMatch = pathname.match(/^\/api\/preview\/port\/(\d{2,5})(\/.*)?$/);
    if (previewPortMatch) {
      const targetPort = Number(previewPortMatch[1]);
      if (!Number.isInteger(targetPort) || targetPort < 1024 || targetPort > 65535 || targetPort === PORT) {
        return sendJson(res, 403, { error: 'Preview port must be between 1024 and 65535 and differ from host server port' });
      }
      if (!previewPortMatch[2]) {
        res.writeHead(302, { Location: `/api/preview/port/${targetPort}/${url.search}` });
        return res.end();
      }
      const upstreamPath = `${previewPortMatch[2]}${url.search}`;
      const fwdHeaders = {};
      for (const [k, v] of Object.entries(req.headers)) {
        const lk = k.toLowerCase();
        if (lk === 'host' || lk === 'authorization' || lk === 'cookie' || lk === 'connection' || lk === 'keep-alive') continue;
        fwdHeaders[k] = v;
      }
      fwdHeaders.host = `127.0.0.1:${targetPort}`;
      const proxyReq = http.request({
        hostname: '127.0.0.1',
        port: targetPort,
        path: upstreamPath,
        method: req.method,
        headers: fwdHeaders,
        timeout: 15000,
      }, (proxyRes) => {
        const outHeaders = {};
        for (const [k, v] of Object.entries(proxyRes.headers)) {
          const lk = k.toLowerCase();
          if (lk === 'x-frame-options' || lk === 'transfer-encoding') continue;
          if (lk === 'content-security-policy' && typeof v === 'string') {
            outHeaders[k] = v.replace(/frame-ancestors\s+[^;]+;?/gi, '');
            continue;
          }
          if (lk === 'location' && typeof v === 'string') {
            const locRe = new RegExp(`^https?://(?:127\\.0\\.0\\.1|localhost):${targetPort}(/.*)?$`, 'i');
            const m = v.match(locRe);
            if (m) {
              outHeaders[k] = `/api/preview/port/${targetPort}${m[1] || '/'}`;
            } else if (v.startsWith('/') && !v.startsWith(`//`)) {
              outHeaders[k] = `/api/preview/port/${targetPort}${v}`;
            } else {
              outHeaders[k] = v;
            }
            continue;
          }
          outHeaders[k] = v;
        }
        outHeaders['X-Content-Type-Options'] = outHeaders['x-content-type-options'] || 'nosniff';
        outHeaders['Cache-Control'] = 'no-store';
        res.writeHead(proxyRes.statusCode || 502, outHeaders);
        proxyRes.pipe(res);
      });
      proxyReq.on('timeout', () => {
        proxyReq.destroy(new Error('Upstream timeout'));
      });
      proxyReq.on('error', (err) => {
        if (res.headersSent) return res.end();
        const msg = err && err.code === 'ECONNREFUSED'
          ? `No server listening on 127.0.0.1:${targetPort}`
          : `Preview proxy error: ${err.message}`;
        res.writeHead(502, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(`<!doctype html><html><body style="font-family:system-ui,sans-serif;background:#141413;color:#faf9f5;padding:32px;line-height:1.5"><h3 style="margin:0 0 8px">Server unavailable (port ${targetPort})</h3><p style="color:#b0aea5;margin:0">${msg.replace(/[<>&]/g, '')}</p></body></html>`);
      });
      req.pipe(proxyReq);
      return;
    }

    if (pathname === '/api/tool/file-raw' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const rawPath = String(body.path || '').trim();
      if (!rawPath) return sendJson(res, 400, { error: 'Missing path' });
      const rootReal = fs.realpathSync(WORKSPACE_ROOT);
      const abs = path.isAbsolute(rawPath)
        ? path.resolve(rawPath)
        : path.resolve(WORKSPACE_ROOT, rawPath);
      if (abs !== WORKSPACE_ROOT && !abs.startsWith(WORKSPACE_ROOT + path.sep)) {
        return sendJson(res, 403, { error: 'Path escapes workspace root' });
      }
      if (!fs.existsSync(abs)) {
        return sendJson(res, 200, { exists: false, path: path.relative(WORKSPACE_ROOT, abs), content: '' });
      }
      const real = fs.realpathSync(abs);
      if (real !== rootReal && !real.startsWith(rootReal + path.sep)) {
        return sendJson(res, 403, { error: 'Path escapes workspace root' });
      }
      const stat = fs.statSync(real);
      if (!stat.isFile()) return sendJson(res, 400, { error: 'Not a file' });
      if (stat.size > 200 * 1024) {
        return sendJson(res, 200, { exists: true, truncated: true, path: path.relative(WORKSPACE_ROOT, abs), content: '' });
      }
      return sendJson(res, 200, {
        exists: true,
        path: path.relative(WORKSPACE_ROOT, abs),
        content: fs.readFileSync(real, 'utf8'),
      });
    }

    if (pathname === '/api/tool/read' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const abs = safeResolve(body.path);
      if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
        return sendJson(res, 404, { error: 'File not found' });
      }
      const raw = fs.readFileSync(abs, 'utf8');
      const lines = raw.split(/\r?\n/);
      const offset = Math.max(0, Number(body.offset || 0));
      const limit = Math.min(200, Math.max(1, Number(body.limit || 80)));
      const slice = lines.slice(offset, offset + limit);
      return sendJson(res, 200, {
        path: path.relative(WORKSPACE_ROOT, abs),
        totalLines: lines.length,
        content: slice.map((l, i) => `${String(offset + i + 1).padStart(4)}  ${l}`).join('\n'),
      });
    }

    if (pathname === '/api/tool/grep' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const query = String(body.query || '').trim();
      if (!query) return sendJson(res, 400, { error: 'Missing query' });
      const hits = searchInFiles(query, body.subDir || 'skye-backend/src', 40);
      return sendJson(res, 200, { query, hits });
    }

    if (pathname === '/api/tool/glob' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const files = globFiles(body.pattern || '*', 80);
      return sendJson(res, 200, { pattern: body.pattern || '*', files });
    }

    if (pathname === '/api/tool/bash' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const command = String(body.command || '').trim();
      if (!command) return sendJson(res, 400, { error: 'Empty command' });
      const result = await execCmd('bash', ['-lc', command], {
        cwd: WORKSPACE_ROOT,
        timeout: 10000,
        maxBuffer: 64 * 1024,
      });
      return sendJson(res, 200, {
        command,
        exitCode: result.exitCode,
        stdout: result.stdout.slice(0, 16000),
        stderr: result.stderr.slice(0, 8000),
        timedOut: result.timedOut,
      });
    }

    if (pathname === '/api/tool/write' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const rel = String(body.path || '').trim();
      if (rel !== 'SKYE.md' && rel !== 'CLAUDE.md') {
        return sendJson(res, 403, { error: 'Direct writes in the simulator are scoped to SKYE.md via /init.' });
      }
      const abs = safeResolve(rel);
      const content = String(body.content || '');
      fs.writeFileSync(abs, content, 'utf8');
      getCachedDiagnostics(true);
      getWorkspaceFiles(true);
      return sendJson(res, 200, { path: rel, bytes: Buffer.byteLength(content, 'utf8') });
    }

    if (pathname === '/api/init' && req.method === 'GET') {
      const diag = getCachedDiagnostics(true);
      const content = generateRepoClaudeMd(diag);
      const exists = fs.existsSync(path.join(WORKSPACE_ROOT, 'SKYE.md')) || fs.existsSync(path.join(WORKSPACE_ROOT, 'CLAUDE.md'));
      return sendJson(res, 200, {
        path: 'SKYE.md',
        exists,
        content,
      });
    }

    if (pathname === '/api/chat/reset' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const reset = resetCliSession(body.sessionId);
      return sendJson(res, 200, { reset });
    }

    if (pathname === '/api/chat' && req.method === 'POST') {
      const body = await readJsonBody(req);
      if (hasRealEngine()) {
        let cancelFn = null;
        let finished = false;
        res.on('close', () => {
          if (!finished && cancelFn) cancelFn();
        });
        try {
          const result = await runRealClaudeTurn(
            {
              prompt: body.prompt,
              mode: body.mode,
              model: body.model,
              sessionId: body.sessionId,
            },
            (fn) => {
              cancelFn = fn;
            }
          );
          finished = true;
          return sendJson(res, 200, result);
        } catch (err) {
          finished = true;
          if (res.writableEnded || res.destroyed) return;
          return sendJson(res, 500, {
            engine: 'skye-agent-dist',
            error: err && err.message ? err.message : 'Failed to run claude-code dist/main.js',
          });
        }
      }
      const plan = await planLocalAgentTurn(body.prompt, body.mode);
      return sendJson(res, 200, { engine: 'local-simulator', ...plan });
    }

    // Vendor assets served locally from node_modules (zero CDN dependencies)
    if ((req.method === 'GET' || req.method === 'HEAD') && Object.prototype.hasOwnProperty.call(VENDOR_FILES, pathname)) {
      const fullPath = VENDOR_FILES[pathname];
      if (!fs.existsSync(fullPath)) {
        res.writeHead(404);
        res.end('Vendor file not found');
        return;
      }
      const ext = path.extname(fullPath);
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': 'public, max-age=3600',
      });
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(fullPath).pipe(res);
      return;
    }

    // Static files
    if (req.method === 'GET' || req.method === 'HEAD') {
      let filePath = pathname === '/' ? '/index.html' : pathname;
      filePath = path.normalize(filePath).replace(/^(\.\.[/\\])+/, '');
      const fullPath = path.join(PUBLIC_DIR, filePath);
      if (!fullPath.startsWith(PUBLIC_DIR)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
        const ext = path.extname(fullPath);
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
          Pragma: 'no-cache',
          Expires: '0',
        });
        if (req.method === 'HEAD') return res.end();
        fs.createReadStream(fullPath).pipe(res);
        return;
      }
      // Unknown /api/* routes must never fall through to SPA index.html
      if (pathname.startsWith('/api/')) {
        return sendJson(res, 404, { error: 'Not found' });
      }
      // Fallback to index.html for SPA routes
      const indexHtml = path.join(PUBLIC_DIR, 'index.html');
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
        Pragma: 'no-cache',
        Expires: '0',
      });
      fs.createReadStream(indexHtml).pipe(res);
      return;
    }

    sendJson(res, 404, { error: 'Not found' });
  } catch (err) {
    sendJson(res, 500, { error: err && err.message ? err.message : 'Internal server error' });
  }
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });

function attachPtySession(ws, url) {
  const cols = clampInt(url.searchParams.get('cols'), 20, 300, 100);
  const rows = clampInt(url.searchParams.get('rows'), 10, 120, 32);
  const rawPerm = url.searchParams.get('permissionMode') || 'default';
  const allowedPerms = new Set(['default', 'auto', 'acceptEdits', 'plan', 'bypassPermissions', 'dontAsk']);
  const permissionMode = allowedPerms.has(rawPerm) ? rawPerm : 'default';
  const cliPermissionMode = permissionMode === 'auto' ? 'acceptEdits' : permissionMode;
  const model = validateModelArg(url.searchParams.get('model'));
  const baseUrl = validateBaseUrl(url.searchParams.get('baseUrl'));
  const rawProvider = String(url.searchParams.get('provider') || 'anthropic').trim().toLowerCase();
  const proxyProv = getProxyProvider(rawProvider);
  const providerId = proxyProv ? proxyProv.id : 'anthropic';
  const rawEffort = String(url.searchParams.get('reasoningEffort') || 'high').trim().toLowerCase();
  const reasoningEffort = proxyProv && typeof proxyProv.normalizeEffort === 'function'
    ? proxyProv.normalizeEffort(rawEffort)
    : 'high';
  const useDefaultConfig = url.searchParams.get('useDefaultConfig') === '1';

  if (!fs.existsSync(DIST_ENTRY)) {
    wsSendJson(ws, {
      type: 'error',
      message: 'skye-backend/dist/main.js not found. Run npm install && npm run build in skye-backend/.',
    });
    ws.close(1011, 'dist/main.js missing');
    return;
  }
  if (activeLiveProcs.size >= MAX_LIVE_PROCS) {
    wsSendJson(ws, {
      type: 'error',
      message: `Maximum concurrent live CLI sessions (${MAX_LIVE_PROCS}) reached. Close another tab and retry.`,
    });
    ws.close(1013, 'too many sessions');
    return;
  }

  const effectiveModel = model || (proxyProv && !baseUrl ? proxyProv.defaultModel : null);
  const cliArgs = [PTY_BRIDGE, String(cols), String(rows), WORKSPACE_ROOT, process.execPath, DIST_ENTRY];
  if (cliPermissionMode !== 'default') {
    cliArgs.push('--permission-mode', cliPermissionMode);
  }
  if (effectiveModel) {
    cliArgs.push('--model', effectiveModel);
  }

  const env = buildCliEnv({
    useDefaultConfig,
    baseUrl,
    customModel: effectiveModel,
    providerId,
    reasoningEffort,
  });
  const proc = spawn('python3', cliArgs, {
    cwd: WORKSPACE_ROOT,
    env,
    stdio: ['pipe', 'pipe', 'pipe', 'pipe'],
  });
  activeLiveProcs.add(proc);

  const ctrlStream = proc.stdio[3];
  let closed = false;
  let bytesIn = 0;
  let bytesOut = 0;
  let lastCols = cols;
  let lastRows = rows;
  let outChunks = [];
  let outBytes = 0;
  let outFlushTimer = null;

  if (ws._socket && typeof ws._socket.setNoDelay === 'function') {
    try {
      ws._socket.setNoDelay(true);
    } catch {
      // ignore
    }
  }

  const flushOutput = () => {
    if (outFlushTimer) {
      clearTimeout(outFlushTimer);
      outFlushTimer = null;
    }
    if (outChunks.length === 0) return;
    const payload = outChunks.length === 1 ? outChunks[0] : Buffer.concat(outChunks, outBytes);
    outChunks = [];
    outBytes = 0;
    if (ws.readyState === ws.OPEN) {
      ws.send(payload, { binary: true });
    }
  };

  console.log(`[ws/pty] open pid=${proc.pid} size=${cols}x${rows} provider=${providerId} effort=${reasoningEffort} mode=${permissionMode} model=${effectiveModel || 'default'} customBase=${Boolean(baseUrl)} active=${activeLiveProcs.size}`);

  wsSendJson(ws, {
    type: 'meta',
    mode: 'pty',
    pid: proc.pid,
    cols,
    rows,
    cwd: WORKSPACE_ROOT,
    provider: providerId,
    reasoningEffort,
    permissionMode,
    model: effectiveModel || 'default',
    hasApiKey: proxyProv ? Boolean(proxyProv.getApiKey()) : hasApiCredentials(),
    hasBaseUrl: Boolean(baseUrl || proxyProv || process.env.ANTHROPIC_BASE_URL),
    entry: 'skye-backend/dist/main.js',
  });

  const pingTimer = setInterval(() => {
    if (ws.readyState === ws.OPEN) {
      try {
        ws.ping();
      } catch {
        // ignore
      }
    }
  }, 25000);

  const cleanup = () => {
    if (closed) return;
    closed = true;
    clearInterval(pingTimer);
    flushOutput();
    activeLiveProcs.delete(proc);
    try {
      proc.stdin.end();
    } catch {
      // ignore
    }
    try {
      if (ctrlStream && !ctrlStream.destroyed) ctrlStream.end();
    } catch {
      // ignore
    }
    try {
      if (proc.exitCode === null) proc.kill('SIGTERM');
    } catch {
      // ignore
    }
  };

  proc.stdout.on('data', (chunk) => {
    bytesOut += chunk.length;
    if (ws.readyState !== ws.OPEN) return;
    outChunks.push(chunk);
    outBytes += chunk.length;
    if (outBytes >= 16384) {
      flushOutput();
    } else if (!outFlushTimer) {
      outFlushTimer = setTimeout(flushOutput, 8);
    }
  });

  proc.stderr.on('data', (chunk) => {
    const text = chunk.toString('utf8');
    if (text.trim()) {
      wsSendJson(ws, { type: 'stderr', data: text });
    }
  });

  proc.on('error', (err) => {
    flushOutput();
    wsSendJson(ws, { type: 'error', message: `PTY bridge error: ${err.message}` });
    cleanup();
    try {
      ws.close(1011, 'pty error');
    } catch {
      // ignore
    }
  });

  proc.on('close', (code, signal) => {
    flushOutput();
    console.log(`[ws/pty] close pid=${proc.pid} code=${code} signal=${signal || 'none'} tx=${bytesIn} rx=${bytesOut}`);
    wsSendJson(ws, { type: 'exit', code: code ?? null, signal: signal ?? null, bytesIn, bytesOut });
    cleanup();
    try {
      ws.close(1000, 'process exited');
    } catch {
      // ignore
    }
  });

  ws.on('message', (data, isBinary) => {
    if (closed) return;
    if (isBinary) {
      const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
      bytesIn += buf.length;
      if (!proc.stdin.destroyed) proc.stdin.write(buf);
      return;
    }
    const text = Buffer.isBuffer(data) ? data.toString('utf8') : String(data);
    let msg = null;
    if (text.startsWith('{')) {
      try {
        msg = JSON.parse(text);
      } catch {
        msg = null;
      }
    }
    if (msg && msg.type === 'resize') {
      const nextCols = clampInt(msg.cols, 20, 300, lastCols);
      const nextRows = clampInt(msg.rows, 10, 120, lastRows);
      if (nextCols === lastCols && nextRows === lastRows) return;
      lastCols = nextCols;
      lastRows = nextRows;
      if (ctrlStream && !ctrlStream.destroyed) {
        ctrlStream.write(JSON.stringify({ type: 'resize', cols: nextCols, rows: nextRows }) + '\n');
      }
      return;
    }
    if (msg && msg.type === 'signal') {
      if (ctrlStream && !ctrlStream.destroyed) {
        ctrlStream.write(JSON.stringify({ type: 'signal', signal: String(msg.signal || '') }) + '\n');
      }
      return;
    }
    const payload = msg && msg.type === 'input' ? String(msg.data ?? '') : text;
    if (payload.length > 0 && !proc.stdin.destroyed) {
      const buf = Buffer.from(payload, 'utf8');
      bytesIn += buf.length;
      proc.stdin.write(buf);
    }
  });

  ws.on('close', cleanup);
  ws.on('error', cleanup);
}

function parseStdioParams(url) {
  const rawMode = url.searchParams.get('permissionMode') || 'default';
  const allowedModes = new Set(['dontAsk', 'acceptEdits', 'plan', 'bypassPermissions', 'default', 'auto']);
  const permMode = allowedModes.has(rawMode) ? rawMode : 'default';
  const cliPermMode = permMode === 'auto' ? 'acceptEdits' : permMode;
  const model = validateModelArg(url.searchParams.get('model'));
  const baseUrl = validateBaseUrl(url.searchParams.get('baseUrl'));
  const rawProvider = String(url.searchParams.get('provider') || 'anthropic').trim().toLowerCase();
  const proxyProv = getProxyProvider(rawProvider);
  const providerId = proxyProv ? proxyProv.id : 'anthropic';
  const rawEffort = String(url.searchParams.get('reasoningEffort') || 'high').trim().toLowerCase();
  const reasoningEffort = proxyProv && typeof proxyProv.normalizeEffort === 'function'
    ? proxyProv.normalizeEffort(rawEffort)
    : 'high';
  const useDefaultConfig = url.searchParams.get('useDefaultConfig') === '1';
  const effectiveModel = model || (proxyProv && !baseUrl ? proxyProv.defaultModel : null);
  const resumeRaw = String(url.searchParams.get('resume') || '').trim();
  const resumeId = /^[a-zA-Z0-9_-]{1,64}$/.test(resumeRaw) ? resumeRaw : '';
  const sessionRaw = String(url.searchParams.get('sessionId') || '').trim();
  const sessionId = /^[a-zA-Z0-9_-]{1,64}$/.test(sessionRaw) ? sessionRaw : '';
  const lastSeqRaw = Number(url.searchParams.get('lastSeq'));
  const lastSeq = Number.isFinite(lastSeqRaw) && lastSeqRaw >= 0 ? Math.floor(lastSeqRaw) : null;
  return {
    permMode,
    cliPermMode,
    baseUrl,
    proxyProv,
    providerId,
    reasoningEffort,
    useDefaultConfig,
    effectiveModel,
    resumeId,
    sessionId,
    lastSeq,
  };
}

function buildStdioMeta(params, session) {
  return {
    type: 'meta',
    mode: 'stdio',
    pid: session?.proc?.pid ?? null,
    provider: params.providerId,
    reasoningEffort: params.reasoningEffort,
    permissionMode: params.permMode,
    model: params.effectiveModel || 'default',
    cwd: WORKSPACE_ROOT,
    hasApiKey: params.proxyProv ? Boolean(params.proxyProv.getApiKey()) : hasApiCredentials(),
    hasBaseUrl: Boolean(params.baseUrl || params.proxyProv || process.env.ANTHROPIC_BASE_URL),
    entry: 'skye-backend/dist/main.js',
    // Always-on session info: a reconnecting client uses these to restore
    // turn state and to replay exactly the events it missed.
    sessionId: session?.id || params.sessionId || '',
    turnActive: session?.turnActive ?? false,
    lastSeq: session?.seq ?? 0,
  };
}

function attachStdioSession(ws, url) {
  const params = parseStdioParams(url);

  // Reattach to a live session instead of spawning: page reloads and network
  // drops must never kill or duplicate a running agent.
  const existing = params.sessionId ? sessionManager.get(params.sessionId) : null;
  if (existing && existing.proc && existing.proc.exitCode === null) {
    bindStdioSocket(ws, existing, params, { attach: true });
    return;
  }

  if (!fs.existsSync(DIST_ENTRY)) {
    wsSendJson(ws, {
      type: 'error',
      message: 'skye-backend/dist/main.js not found.',
    });
    ws.close(1011, 'dist/main.js missing');
    return;
  }
  // Defer the CLI spawn until the first user message (PR #111, option 1):
  // a page view costs zero memory instead of holding a full node process
  // (27MB bundle) until the 15-minute idle GC reaps it. The pending socket
  // still speaks the protocol — meta on connect, pong on keepalive — and
  // the real meta is re-sent when the session materializes.
  wsSendJson(ws, buildStdioMeta(params, null));
  let materialized = false;
  const onPendingMessage = (data) => {
    const text = Buffer.isBuffer(data) ? data.toString('utf8') : String(data);
    let msg = null;
    if (text.startsWith('{')) {
      try {
        msg = JSON.parse(text);
      } catch {
        msg = null;
      }
    }
    if (msg && msg.type === 'ping') {
      wsSendJson(ws, { type: 'pong', ts: Date.now() });
      return;
    }
    // Only user-bearing frames materialize a session; eof/signal/control
    // frames are meaningless without one.
    const bearsPrompt = msg
      ? msg.type === 'user' || msg.type === 'stdin'
      : text.trim().length > 0;
    if (!bearsPrompt || materialized) return;
    materialized = true;
    ws.off('message', onPendingMessage);
    // Another tab may have materialized this chat while this socket waited.
    const raced = params.sessionId ? sessionManager.get(params.sessionId) : null;
    if (raced && raced.proc && raced.proc.exitCode === null) {
      bindStdioSocket(ws, raced, params, { attach: true });
      handleStdioSocketMessage(raced, params, ws, data);
      return;
    }
    const session = spawnStdioSession(params, ws);
    if (!session) return;
    bindStdioSocket(ws, session, params, { attach: false });
    handleStdioSocketMessage(session, params, ws, data);
  };
  ws.on('message', onPendingMessage);
}

/**
 * Spawn the CLI process for a stdio session (first message / explicit
 * materialization). Returns the registered session, or null after reporting
 * the reason on the socket.
 */
function spawnStdioSession(params, ws) {
  if (activeLiveProcs.size >= MAX_LIVE_PROCS) {
    wsSendJson(ws, {
      type: 'error',
      message: `Maximum concurrent live CLI sessions (${MAX_LIVE_PROCS}) reached.`,
    });
    ws.close(1013, 'too many sessions');
    return null;
  }

  const args = [
    DIST_ENTRY,
    '-p',
    '--verbose',
    '--input-format',
    'stream-json',
    '--output-format',
    'stream-json',
    '--include-partial-messages',
    '--permission-prompt-tool',
    'stdio',
    '--permission-mode',
    params.cliPermMode,
  ];
  if (params.effectiveModel) args.push('--model', params.effectiveModel);
  // WS sessions persist their transcript so a mid-chat model/effort change
  // can --resume the same conversation under the new spawn settings.
  if (params.resumeId && sessionTranscriptExists(params.resumeId)) {
    args.push('--resume', params.resumeId);
  }

  const env = buildCliEnv({
    useDefaultConfig: params.useDefaultConfig,
    baseUrl: params.baseUrl,
    customModel: params.effectiveModel,
    providerId: params.providerId,
    reasoningEffort: params.reasoningEffort,
  });
  env.NO_COLOR = '1';

  if (ws._socket && typeof ws._socket.setNoDelay === 'function') {
    try { ws._socket.setNoDelay(true); } catch {}
  }

  const proc = spawn(process.execPath, args, {
    cwd: WORKSPACE_ROOT,
    env,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  activeLiveProcs.add(proc);

  const session = sessionManager.create({
    proc,
    requestedId: params.sessionId || params.resumeId,
    meta: {
      provider: params.providerId,
      model: params.effectiveModel || 'default',
      permissionMode: params.permMode,
      reasoningEffort: params.reasoningEffort,
    },
  });
  if (!session) {
    try {
      if (proc.exitCode === null) proc.kill('SIGTERM');
    } catch {
      // ignore
    }
    activeLiveProcs.delete(proc);
    wsSendJson(ws, { type: 'error', message: 'Too many Skye sessions.' });
    ws.close(1013, 'too many sessions');
    return null;
  }

  console.log(`[ws/stdio] open pid=${proc.pid} provider=${params.providerId} effort=${params.reasoningEffort} mode=${params.permMode} model=${params.effectiveModel || 'default'} customBase=${Boolean(params.baseUrl)} active=${activeLiveProcs.size}`);

  wireStdioProc(session);
  return session;
}

/**
 * Session-scoped process wiring: stdout/stderr are parsed for session state
 * (init -> CLI session id, result -> turn end) and fanned out to EVERY
 * attached socket with a monotonic seq. The process outlives its sockets.
 */
function wireStdioProc(session) {
  const proc = session.proc;

  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', (chunk) => {
    session.bytesOut += Buffer.byteLength(chunk, 'utf8');
    session.lineBuf += chunk;
    const lines = session.lineBuf.split('\n');
    session.lineBuf = lines.pop() || '';
    for (const line of lines) {
      if (!line.trim()) continue;
      let outLine = line;
      let msg = null;
      try {
        msg = JSON.parse(line);
      } catch {
        msg = null;
      }
      if (msg && msg.type === 'control_response') {
        const resp = msg.response || null;
        if (resp && resp.request_id) {
          const srvReq = pendingServerOAuthReqs.get(resp.request_id);
          if (srvReq) {
            clearTimeout(srvReq.timer);
            pendingServerOAuthReqs.delete(resp.request_id);
            if (resp.subtype === 'error') {
              srvReq.reject(new Error(resp.error || 'OAuth request failed'));
            } else {
              srvReq.resolve(resp.response || {});
            }
            continue; // swallow server-internal response
          }
          if (resp.subtype === 'success' && resp.response && resp.response.oauthState) {
            const srvName = session.pendingAuthNames.get(resp.request_id) || '';
            session.pendingAuthNames.delete(resp.request_id);
            if (srvName && resp.response.redirectMode === 'automatic') {
              pruneExpiredOAuthStates();
              activeOAuthStates.set(String(resp.response.oauthState), {
                proc,
                session,
                serverName: srvName,
                createdAt: Date.now(),
              });
            }
            // Never send raw server-tracked oauthState to browser
            delete resp.response.oauthState;
            outLine = JSON.stringify(msg);
          } else if (session.pendingAuthNames.has(resp.request_id)) {
            session.pendingAuthNames.delete(resp.request_id);
          }
        }
      } else if (msg && msg.type === 'system' && msg.subtype === 'init') {
        sessionManager.registerCliId(session, msg.session_id);
      } else if (msg && msg.type === 'result') {
        // Turn finished — a detached session becomes eligible for idle GC.
        sessionManager.setTurnActive(session, false);
      }
      sessionManager.broadcast(session, { type: 'stdout', data: outLine });
    }
  });

  proc.stderr.setEncoding('utf8');
  proc.stderr.on('data', (chunk) => {
    session.bytesOut += Buffer.byteLength(chunk, 'utf8');
    const text = chunk.toString('utf8');
    if (text.trim()) {
      sessionManager.broadcast(session, { type: 'stderr', data: text });
    }
  });

  proc.on('error', (err) => {
    sessionManager.broadcast(session, { type: 'error', message: `stdio spawn error: ${err.message}` });
    sessionManager.end(session, null);
    try {
      if (proc.exitCode === null) proc.kill('SIGTERM');
    } catch {
      // ignore
    }
    activeLiveProcs.delete(proc);
  });

  proc.on('close', (code, signal) => {
    console.log(`[ws/stdio] close pid=${proc.pid} code=${code ?? 'null'} signal=${signal ?? 'null'} bytesIn=${session.bytesIn} bytesOut=${session.bytesOut}`);
    if (session.lineBuf.trim()) {
      sessionManager.broadcast(session, { type: 'stdout', data: session.lineBuf.trim() });
    }
    for (const [st, entry] of activeOAuthStates.entries()) {
      if (entry && entry.proc === proc) activeOAuthStates.delete(st);
    }
    for (const [id, entry] of pendingServerOAuthReqs.entries()) {
      if (entry && entry.proc === proc) {
        clearTimeout(entry.timer);
        pendingServerOAuthReqs.delete(id);
        entry.reject(new Error('Skye session closed'));
      }
    }
    activeLiveProcs.delete(proc);
    sessionManager.end(session, {
      type: 'exit',
      code: code ?? null,
      signal: signal ?? null,
      bytesIn: session.bytesIn,
      bytesOut: session.bytesOut,
    });
  });
}

/**
 * Bind one WebSocket to a session: send meta (sessionId/turnActive/lastSeq),
 * replay anything the client missed, then live-stream. Closing this socket
 * only DETACHES — the session keeps running (always-on).
 */
function bindStdioSocket(ws, session, params, { attach }) {
  if (ws._socket && typeof ws._socket.setNoDelay === 'function') {
    try { ws._socket.setNoDelay(true); } catch {}
  }

  wsSendJson(ws, buildStdioMeta(params, session));

  if (attach && params.lastSeq !== null) {
    for (const env of session.buffer.since(params.lastSeq)) {
      wsSendJson(ws, env);
    }
  }

  sessionManager.attach(session, ws);

  const pingTimer = setInterval(() => {
    if (ws.readyState === ws.OPEN) {
      try {
        ws.ping();
      } catch {
        // ignore
      }
      // Application-level JSON heartbeat keeps reverse proxies & mobile tabs alive
      wsSendJson(ws, { type: 'heartbeat', ts: Date.now() });
    }
  }, 15000);

  ws.on('message', (data) => handleStdioSocketMessage(session, params, ws, data));
  const onDetach = () => {
    clearInterval(pingTimer);
    sessionManager.detach(session, ws);
  };
  ws.on('close', onDetach);
  ws.on('error', onDetach);
}

function handleStdioSocketMessage(session, params, ws, data) {
  const text = Buffer.isBuffer(data) ? data.toString('utf8') : String(data);
  let msg = null;
  if (text.startsWith('{')) {
    try {
      msg = JSON.parse(text);
    } catch {
      msg = null;
    }
  }
  if (msg && msg.type === 'ping') {
    wsSendJson(ws, { type: 'pong', ts: Date.now() });
    return;
  }
  if (session.removed || !session.proc || session.proc.stdin.destroyed) {
    // Never swallow a user message silently (PR #111): a dead session must
    // surface an actionable error so the client retries on a fresh spawn
    // instead of leaving the chat with no reply and no explanation.
    wsSendJson(ws, {
      type: 'error',
      message: 'Skye session ended before the message was delivered — resend to continue.',
    });
    return;
  }
  const proc = session.proc;
  if (msg && msg.type === 'eof') {
    // One socket going away must never end the shared session stdin —
    // always-on sessions ignore eof (no GUI client sends it).
    return;
  }
  if (msg && msg.type === 'signal' && msg.signal === 'SIGINT') {
    // Never send OS SIGINT to stream-json skye-backend: print.ts's sigintHandler calls
    // gracefulShutdown(0) and exits the session. Translate legacy SIGINT signals into
    // skye-backend's native control_request interrupt so the turn aborts cleanly and the
    // session stays alive for continuation.
    const interruptReq = `${JSON.stringify({
      type: 'control_request',
      request_id: `sigint-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      request: { subtype: 'interrupt' },
    })}\n`;
    session.bytesIn += Buffer.byteLength(interruptReq, 'utf8');
    proc.stdin.write(interruptReq);
    sessionManager.noteActivity(session);
    return;
  }
  if (
    msg && msg.type === 'control_request'
    && msg.request_id && msg.request
    && msg.request.subtype === 'mcp_authenticate'
    && msg.request.serverName
  ) {
    session.pendingAuthNames.set(String(msg.request_id), String(msg.request.serverName));
  }
  const rawLine = msg && msg.type === 'stdin' ? String(msg.data ?? '') : text;
  if (!rawLine) return;
  const enrichedLine = uploadsService.buildUserMessageLine(rawLine, { providerId: params.providerId });
  if (!enrichedLine) return;
  const outLine = enrichedLine.endsWith('\n') ? enrichedLine : enrichedLine + '\n';
  session.bytesIn += Buffer.byteLength(outLine, 'utf8');
  proc.stdin.write(outLine);
  if (msg && msg.type === 'user') {
    // A user prompt starts a turn: keeps the session out of idle GC until the
    // CLI emits its result line.
    sessionManager.setTurnActive(session, true);
  } else {
    sessionManager.noteActivity(session);
  }
}

server.on('upgrade', (req, socket, head) => {
  if (!checkAccessAuth(req)) {
    socket.write('HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: Basic realm="Clew Code"\r\n\r\n');
    socket.destroy();
    return;
  }
  let url;
  try {
    url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  } catch {
    socket.destroy();
    return;
  }
  if (url.pathname === '/ws/pty') {
    wss.handleUpgrade(req, socket, head, (ws) => attachPtySession(ws, url));
    return;
  }
  if (url.pathname === '/ws/stdio') {
    wss.handleUpgrade(req, socket, head, (ws) => attachStdioSession(ws, url));
    return;
  }
  socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
  socket.destroy();
});

// Keep upstream HTTP connections alive longer than Render/ALB proxy idle timeouts (~60s)
// so POST /api/uploads requests are not reset when reusing idle connections after a pause.
server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;
server.requestTimeout = 300000;

server.listen(PORT, HOST, () => {
  const diag = getCachedDiagnostics();
  console.log(`Skye web interface listening on http://${HOST}:${PORT}`);
  console.log(`Workspace: ${WORKSPACE_ROOT} (${diag.srcFileCount} source files indexed)`);
  console.log(`Engine: ${diag.engine} (dist/main.js=${diag.hasDist ? `${(diag.distSizeBytes / 1048576).toFixed(1)}MB` : 'missing'}, apiKey=${diag.hasApiKey}, baseUrl=${diag.hasBaseUrl})`);
  console.log(`Live WebSocket streams: /ws/pty (interactive TUI), /ws/stdio (stream-json NDJSON)`);
  const proxyList = listProvidersSafe()
    .filter((p) => p.type !== 'native')
    .map((p) => `${p.id}->${p.defaultModel} (key=${p.keyConfigured})`)
    .join(', ');
  console.log(`In-process proxy providers (loopback-only /proxy/*): ${proxyList || 'none'}`);
});

