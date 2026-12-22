/**
 * Real Plugins, Marketplaces & MCP Connectors API for skye-frontend.
 *
 * Mirrors skye-backend's exact on-disk schemas (known_marketplaces.json,
 * installed_plugins.json V2, settings.json enabledPlugins, .claude.json mcpServers)
 * and uses the real `skye-backend/dist/main.js plugin|mcp ...` CLI commands under the
 * exact same CLAUDE_CONFIG_DIR used by live `/ws/stdio` sessions.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const https = require('https');
const tls = require('tls');
const { spawn } = require('child_process');

// Merge system CA bundle with Node's default roots (portable, keeps full TLS verification).
const EXTRA_CA = (() => {
  try {
    const p = process.env.SSL_CERT_FILE || '/etc/ssl/certs/ca-certificates.crt';
    if (fs.existsSync(p)) {
      return [...tls.rootCertificates, fs.readFileSync(p)];
    }
  } catch {}
  return undefined;
})();

const OFFICIAL_MARKETPLACES = [
  {
    name: 'claude-plugins-official',
    repo: 'anthropics/claude-plugins-official',
    label: 'Skye Plugins',
    description: 'Curated skills, hooks, agents, LSPs, and verified partner connectors for Skye.',
  },
  {
    name: 'knowledge-work-plugins',
    repo: 'anthropics/knowledge-work-plugins',
    label: 'Skye Plugins · Workflows',
    description: 'Role-specific workflow plugins (design, marketing, finance, legal, productivity, small business) for Skye.',
  },
];

const ALLOWED_OFFICIAL_NAMES = new Set([
  'claude-code-marketplace',
  'claude-code-plugins',
  'claude-plugins-official',
  'anthropic-marketplace',
  'anthropic-plugins',
  'agent-skills',
  'life-sciences',
  'knowledge-work-plugins',
]);

// Claude-ecosystem plugins hidden from the Skye Plugins catalog (PR #73).
// Installed copies remain manageable; only browse/listing is filtered.
const HIDDEN_PLUGINS = new Set([
  'agent-sdk-dev', 'b12-claude-plugin', 'champion-kit', 'claude-code-setup',
  'claude-for-financial-advisors', 'claude-md-management', 'claude-security',
  'cwc-makers', 'informatica-for-claude-platform', 'plugin-dev', 'receipts',
  'remember', 'session-report', 'unreal-engine-skills-for-claude-code',
]);

const CATALOG_CACHE_VERSION = 2;
const CATALOG_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const DETAIL_TTL_MS = 60 * 60 * 1000; // 1 hour
const LOCAL_MKT_NAME = 'clew-local';

function extractHostname(rawUrl) {
  try {
    const u = new URL(String(rawUrl || '').trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    return u.hostname.toLowerCase();
  } catch {
    return '';
  }
}

function stripSubdomainPrefixes(host) {
  return String(host || '').toLowerCase().replace(/^(?:mcp|api|www|app|docs|help)\./i, '');
}

function extractFirstUrl(text) {
  const m = String(text || '').match(/https?:\/\/[^\s)"'<>]+/i);
  return m ? m[0] : '';
}

function resolveBrandIcons(entry, sourceInfo, authorUrl, mcpUrl) {
  // Purely dynamic derivation from manifest fields — zero hardcoded brand names.
  const isCodeHost = (h) => /^(?:www\.)?(?:github|gitlab|bitbucket)\.com$/i.test(h);
  const candidates = [];
  const pushFavicon = (rawUrl) => {
    const rawHost = extractHostname(rawUrl);
    if (!rawHost || isCodeHost(rawHost)) return;
    const rootHost = stripSubdomainPrefixes(rawHost);
    candidates.push(`https://www.google.com/s2/favicons?domain=${encodeURIComponent(rootHost)}&sz=128`);
    candidates.push(`https://icons.duckduckgo.com/ip3/${encodeURIComponent(rootHost)}.ico`);
  };

  // 1. Official company domain from homepage (non-GitHub/GitLab)
  pushFavicon(entry.homepage);
  // 2. Real MCP endpoint domain (works for linear.app, gitlab.com, custom connectors, etc.)
  if (mcpUrl) {
    const mcpHost = extractHostname(mcpUrl);
    if (mcpHost) {
      const rootHost = stripSubdomainPrefixes(mcpHost);
      candidates.push(`https://www.google.com/s2/favicons?domain=${encodeURIComponent(rootHost)}&sz=128`);
      candidates.push(`https://icons.duckduckgo.com/ip3/${encodeURIComponent(rootHost)}.ico`);
    }
  }
  // 3. GitHub org/owner avatar (official org logo for Slack, Notion, Figma, Atlassian, Adobe, etc.)
  const repoOwner = sourceInfo && sourceInfo.repo ? String(sourceInfo.repo).split('/')[0] : '';
  if (repoOwner && repoOwner.toLowerCase() !== 'anthropics') {
    candidates.push(`https://github.com/${encodeURIComponent(repoOwner)}.png?size=96`);
  }
  // 4. Author URL domain
  pushFavicon(authorUrl);
  // 5. Fallback: URL embedded in description (e.g. Asana's mcp.asana.com)
  const descUrl = extractFirstUrl(entry.description);
  if (descUrl) pushFavicon(descUrl);
  // 6. Last-resort dynamic GitHub org avatar derived from author name or plugin slug
  // (never for Anthropic's own internal ./plugins/* skills, which use the spark tile).
  const isAnthropicLocal = sourceInfo && sourceInfo.sourceType === 'local'
    && !String(sourceInfo.subPath || '').toLowerCase().startsWith('external_plugins/')
    && String(sourceInfo.repo || '').toLowerCase().startsWith('anthropics/');
  if (!isAnthropicLocal) {
    const authorSlug = entry.author && entry.author.name
      ? String(entry.author.name).toLowerCase().replace(/[^a-z0-9-]+/g, '').trim()
      : '';
    if (authorSlug && !/^anthropic/.test(authorSlug)) {
      candidates.push(`https://github.com/${encodeURIComponent(authorSlug)}.png?size=96`);
    }
  }

  return [...new Set(candidates.filter(Boolean))];
}

function safeReadJson(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function safeWriteJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, filePath);
}

function githubAuthHeaders() {
  const token = String(process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '').trim();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function encodeRepoPath(filePath) {
  return String(filePath || '')
    .replace(/^\/+/, '')
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

function summarizeFetchError(err) {
  const msg = String((err && err.message) || err || 'unknown error');
  const rl = msg.match(/HTTP (403|429)\b[^\n]*rate limit/i);
  if (rl) return `GitHub API HTTP ${rl[1]} rate limit`;
  const http = msg.match(/HTTP (\d{3})\b/);
  if (http) return `HTTP ${http[1]}`;
  if (/timeout/i.test(msg)) return 'request timed out';
  if (/ENOTFOUND|EAI_AGAIN/i.test(msg)) return 'DNS lookup failed';
  if (/ECONNRESET|ECONNREFUSED|ETIMEDOUT/i.test(msg)) return 'network error';
  return msg.slice(0, 80);
}

async function mapWithConcurrency(items, limit, fn) {
  const out = new Array(items.length);
  let idx = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (idx < items.length) {
      const i = idx++;
      try {
        out[i] = { status: 'fulfilled', value: await fn(items[i], i) };
      } catch (reason) {
        out[i] = { status: 'rejected', reason };
      }
    }
  });
  await Promise.all(workers);
  return out;
}

function httpsGetText(url, headers = {}, timeoutMs = 15000, redirectsLeft = 5) {
  return new Promise((resolve, reject) => {
    let parsedUrl;
    try {
      parsedUrl = new URL(url);
      if (parsedUrl.protocol !== 'https:') {
        return reject(new Error(`Refusing non-HTTPS URL: ${parsedUrl.protocol}`));
      }
    } catch {
      return reject(new Error(`Invalid URL: ${url}`));
    }
    const opts = {
      headers: {
        'User-Agent': 'skye-backend-web/1.0',
        ...headers,
      },
      timeout: timeoutMs,
    };
    if (EXTRA_CA) opts.ca = EXTRA_CA;
    const req = https.get(parsedUrl, opts, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        if (redirectsLeft <= 0) return reject(new Error(`Too many redirects fetching ${url}`));
        let nextUrl;
        try {
          nextUrl = new URL(res.headers.location, parsedUrl);
        } catch {
          return reject(new Error(`Invalid redirect URL from ${url}`));
        }
        const nextHeaders = { ...headers };
        if (nextUrl.origin !== parsedUrl.origin) {
          for (const k of Object.keys(nextHeaders)) {
            if (k.toLowerCase() === 'authorization') delete nextHeaders[k];
          }
        }
        httpsGetText(nextUrl.toString(), nextHeaders, timeoutMs, redirectsLeft - 1).then(resolve, reject);
        return;
      }
      const chunks = [];
      let total = 0;
      res.on('data', (c) => {
        total += c.length;
        if (total > 12 * 1024 * 1024) {
          req.destroy(new Error('Response too large'));
          return;
        }
        chunks.push(c);
      });
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        if (res.statusCode < 200 || res.statusCode >= 300) {
          const isRl = (res.statusCode === 403 || res.statusCode === 429)
            && (res.headers['x-ratelimit-remaining'] === '0' || /rate limit/i.test(text));
          const detail = isRl ? 'rate limit exceeded' : text.slice(0, 160);
          return reject(new Error(`HTTP ${res.statusCode} from ${parsedUrl.hostname}: ${detail}`));
        }
        resolve(text);
      });
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error(`Timeout fetching ${parsedUrl.hostname}`)));
  });
}

async function httpsGetJson(url, headers = {}, timeoutMs = 15000) {
  const text = await httpsGetText(url, headers, timeoutMs);
  return JSON.parse(text);
}

// Primary: raw.githubusercontent.com (avoids api.github.com's 60 req/hr unauthenticated
// limit on shared hosting egress IPs like Render).
// Fallback: api.github.com/repos/.../contents/... (uses GITHUB_TOKEN/GH_TOKEN if set,
// and works in restricted networks that allow api.github.com).
async function fetchGitHubFileText(repo, filePath, ref) {
  const encodedPath = encodeRepoPath(filePath);
  const rawRef = ref ? encodeURIComponent(ref) : 'HEAD';
  const rawUrl = `https://raw.githubusercontent.com/${repo}/${rawRef}/${encodedPath}`;
  let rawErr = null;
  try {
    return await httpsGetText(rawUrl, { Accept: 'text/plain, application/json' }, 12000);
  } catch (err) {
    rawErr = err;
  }
  const qs = ref ? `?ref=${encodeURIComponent(ref)}` : '';
  const apiUrl = `https://api.github.com/repos/${repo}/contents/${encodedPath}${qs}`;
  try {
    return await httpsGetText(apiUrl, {
      Accept: 'application/vnd.github.raw+json',
      ...githubAuthHeaders(),
    }, 15000);
  } catch (apiErr) {
    // Prefer API error when it gives a clear status (e.g. 403 rate limit), else raw error
    const apiMsg = String((apiErr && apiErr.message) || apiErr);
    if (/HTTP \d{3}/.test(apiMsg)) throw apiErr;
    throw rawErr || apiErr;
  }
}

async function fetchGitHubFileJson(repo, filePath, ref) {
  const text = await fetchGitHubFileText(repo, filePath, ref);
  try {
    return JSON.parse(text);
  } catch {
    // Retry once directly via api.github.com in case a proxy altered raw text
    const encodedPath = encodeRepoPath(filePath);
    const qs = ref ? `?ref=${encodeURIComponent(ref)}` : '';
    const apiUrl = `https://api.github.com/repos/${repo}/contents/${encodedPath}${qs}`;
    const apiText = await httpsGetText(apiUrl, {
      Accept: 'application/vnd.github.raw+json',
      ...githubAuthHeaders(),
    }, 15000);
    return JSON.parse(apiText);
  }
}

async function fetchGitHubDirNames(repo, dirPath, ref) {
  const encodedPath = encodeRepoPath(dirPath);
  const qs = ref ? `?ref=${encodeURIComponent(ref)}` : '';
  const apiUrl = `https://api.github.com/repos/${repo}/contents/${encodedPath}${qs}`;
  const resp = await httpsGetJson(apiUrl, {
    Accept: 'application/vnd.github+json',
    ...githubAuthHeaders(),
  });
  if (!Array.isArray(resp)) return [];
  return resp.map((item) => ({ name: item.name, type: item.type }));
}

function parseGitHubOwnerRepo(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim().replace(/\.git$/i, '').replace(/\/+$/, '');
  const m1 = trimmed.match(/^https?:\/\/github\.com\/([^/\s]+\/[^/\s]+)$/i);
  if (m1) return m1[1];
  const m2 = trimmed.match(/^git@github\.com:([^/\s]+\/[^/\s]+)$/i);
  if (m2) return m2[1];
  const m3 = trimmed.match(/^([a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+)$/);
  if (m3) return m3[1];
  return null;
}

function extractSourceInfo(source, marketplaceRepo) {
  if (typeof source === 'string') {
    return {
      sourceType: 'local',
      repo: marketplaceRepo || null,
      subPath: source.replace(/^\.\//, ''),
      ref: null,
      sourceLabel: marketplaceRepo || source,
    };
  }
  if (!source || typeof source !== 'object') {
    return { sourceType: 'unknown', repo: null, subPath: null, ref: null, sourceLabel: marketplaceRepo || '' };
  }
  if (source.source === 'github') {
    return {
      sourceType: 'github',
      repo: source.repo || null,
      subPath: '',
      ref: source.ref || null,
      sourceLabel: source.repo || '',
    };
  }
  if (source.source === 'url') {
    const repo = parseGitHubOwnerRepo(source.url);
    return {
      sourceType: 'url',
      repo,
      subPath: '',
      ref: source.ref || null,
      sourceLabel: repo || source.url || '',
    };
  }
  if (source.source === 'git-subdir') {
    const repo = parseGitHubOwnerRepo(source.url);
    return {
      sourceType: 'git-subdir',
      repo,
      subPath: String(source.path || '').replace(/^\/+|\/+$/g, ''),
      ref: source.ref || null,
      sourceLabel: repo ? `${repo}` : (source.url || ''),
    };
  }
  if (source.source === 'npm') {
    return { sourceType: 'npm', repo: null, subPath: null, ref: null, sourceLabel: `npm · ${source.package || ''}` };
  }
  if (source.source === 'pip') {
    return { sourceType: 'pip', repo: null, subPath: null, ref: null, sourceLabel: `pip · ${source.package || ''}` };
  }
  if (source.source === 'command') {
    return { sourceType: 'command', repo: null, subPath: null, ref: null, sourceLabel: source.command || 'Local command' };
  }
  return { sourceType: String(source.source || 'unknown'), repo: null, subPath: null, ref: null, sourceLabel: marketplaceRepo || '' };
}

function prettyName(slug) {
  return String(slug || '')
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => {
      const lower = w.toLowerCase();
      if (['api', 'ai', 'ci', 'cd', 'cli', 'db', 'gcp', 'aws', 'lsp', 'mcp', 'pr', 'sdk', 'seo', 'sql', 'ui', 'ux', 'ml'].includes(lower)) {
        return lower.toUpperCase();
      }
      return w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join(' ');
}

function inferKindAndComponents(entry, sourceInfo, hasRealMcp = false) {
  const name = String(entry.name || '').toLowerCase();
  const desc = String(entry.description || '').toLowerCase();
  const srcLabel = String(sourceInfo.sourceLabel || '').toLowerCase();
  const tags = Array.isArray(entry.tags) ? entry.tags.map((t) => String(t).toLowerCase()) : [];
  const keywords = Array.isArray(entry.keywords) ? entry.keywords.map((t) => String(t).toLowerCase()) : [];
  const allTags = new Set([...tags, ...keywords]);
  const subPath = String(sourceInfo.subPath || '').toLowerCase();
  const cat = String(entry.category || '').toLowerCase();

  const components = [];
  const isExternalPlugin = subPath.startsWith('external_plugins/');
  const repoLooksMcp = /\bmcp\b|mcp[-_]server|mcp[-_]plugin/.test(`${name} ${srcLabel}`);
  const descLooksConnector = /\bmcp\b|\bconnector\b|workspace integration|issue tracker|project management|collaboration tools|connect to\b|connects claude/.test(desc);
  const hasMcp = Boolean(hasRealMcp || entry.mcpServers || isExternalPlugin || repoLooksMcp || allTags.has('mcp') || allTags.has('connector') || descLooksConnector);
  const hasSkill = Boolean(entry.skills)
    || name.includes('skill')
    || allTags.has('skill')
    || allTags.has('skills')
    || /\bskills?\b|playbook|checklist|style guide|tdd|brainstorming/.test(desc);
  const hasHook = Boolean(entry.hooks) || allTags.has('hook') || allTags.has('hooks') || /\bhooks?\b/.test(desc);
  const hasLsp = Boolean(entry.lspServers) || name.endsWith('-lsp') || allTags.has('lsp');
  const hasAgent = Boolean(entry.agents) || allTags.has('agent') || allTags.has('agents');
  const hasCmd = Boolean(entry.commands) || allTags.has('command') || allTags.has('commands');

  if (hasHook) components.push('Hook');
  if (hasSkill) components.push('Skill');
  if (hasAgent) components.push('Agent');
  if (hasCmd) components.push('Command');
  if (hasMcp) components.push('Connector');
  if (hasLsp) components.push('LSP');
  if (!components.length) {
    components.push(cat === 'location' || cat === 'database' || cat === 'monitoring' ? 'Connector' : 'Plugin');
  }

  let kind = 'plugin';
  if (isExternalPlugin || repoLooksMcp || (hasMcp && !Boolean(entry.skills) && !/\bteach(?:es)? claude|\bskill library|\bskills?\b/.test(desc))) {
    kind = 'connector';
  } else if (hasSkill || hasHook || hasCmd || hasAgent) {
    kind = 'skill';
  } else if (hasLsp) {
    kind = 'plugin';
  } else if (hasMcp) {
    kind = 'connector';
  }

  return { kind, components };
}

function normalizeEntry(entry, marketplaceName, marketplaceRepo, isOfficialMkt, installsMap, enrichedMeta = null) {
  const name = String(entry.name || '').trim();
  if (!name) return null;
  const pluginId = `${name}@${marketplaceName}`;
  const sourceInfo = extractSourceInfo(entry.source, marketplaceRepo);
  const mergedAuthor = (entry.author && typeof entry.author === 'object' && entry.author.name)
    ? entry.author
    : (enrichedMeta && enrichedMeta.author ? enrichedMeta.author : null);
  const enrichedEntry = {
    ...entry,
    author: mergedAuthor || entry.author,
    homepage: entry.homepage || (enrichedMeta && enrichedMeta.homepage) || '',
  };
  const mcpUrl = (enrichedMeta && enrichedMeta.mcpUrl) || '';
  const { kind, components } = inferKindAndComponents(enrichedEntry, sourceInfo, Boolean(mcpUrl));
  const authorName = mergedAuthor && mergedAuthor.name ? String(mergedAuthor.name).trim() : '';
  const authorUrl = mergedAuthor && mergedAuthor.url ? String(mergedAuthor.url) : '';
  const isExternalPath = String(sourceInfo.subPath || '').toLowerCase().startsWith('external_plugins/');
  const isAnthropicAuthor = /^anthropic/i.test(authorName)
    || (!authorName && isOfficialMkt && sourceInfo.sourceType === 'local' && !isExternalPath);
  const isVerified = Boolean(
    isOfficialMkt && (
      isAnthropicAuthor
      || sourceInfo.sourceType === 'local'
      || sourceInfo.sourceLabel.startsWith('anthropics/')
      || installsMap.get(pluginId) >= 50000
    ),
  );
  const installs = installsMap.get(pluginId) || 0;
  const iconUrls = isAnthropicAuthor
    ? []
    : resolveBrandIcons(enrichedEntry, sourceInfo, authorUrl, mcpUrl);

  return {
    pluginId,
    name,
    displayName: entry.displayName || prettyName(name),
    description: String(entry.description || '').trim(),
    authorName: authorName || (sourceInfo.repo && sourceInfo.repo.split('/')[0] !== 'anthropics' ? sourceInfo.repo.split('/')[0] : (isAnthropicAuthor ? 'Anthropic' : marketplaceName)),
    authorEmail: mergedAuthor && mergedAuthor.email ? String(mergedAuthor.email) : '',
    authorUrl,
    category: entry.category ? String(entry.category).toLowerCase() : 'general',
    tags: Array.isArray(entry.tags) ? entry.tags.slice(0, 12) : [],
    keywords: Array.isArray(entry.keywords) ? entry.keywords.slice(0, 12) : [],
    version: entry.version ? String(entry.version) : '',
    license: entry.license ? String(entry.license) : '',
    homepage: enrichedEntry.homepage ? String(enrichedEntry.homepage) : '',
    repository: entry.repository ? String(entry.repository) : (sourceInfo.repo ? `https://github.com/${sourceInfo.repo}` : ''),
    marketplaceName,
    marketplaceOfficial: isOfficialMkt,
    verified: isVerified,
    officialAuthor: isAnthropicAuthor,
    kind,
    components,
    sourceType: sourceInfo.sourceType,
    sourceRepo: sourceInfo.repo,
    sourceSubPath: sourceInfo.subPath,
    sourceRef: sourceInfo.ref,
    sourceLabel: sourceInfo.sourceLabel,
    installSupported: sourceInfo.sourceType !== 'command',
    unsupportedReason: sourceInfo.sourceType === 'command'
      ? 'Requires a local host command (not available in this environment)'
      : '',
    installs,
    iconUrls,
  };
}

const FORBIDDEN_ENV_KEYS = new Set([
  'PATH', 'HOME', 'USER', 'SHELL', 'PWD', 'TMPDIR', 'NODE_OPTIONS', 'NODE_PATH',
  'LD_PRELOAD', 'LD_LIBRARY_PATH', 'DYLD_INSERT_LIBRARIES', 'CLAUDE_CONFIG_DIR',
  'ANTHROPIC_API_KEY', 'ANTHROPIC_BASE_URL',
]);

function computeMcpServerKey(serverName, cfg) {
  const configJson = JSON.stringify({
    type: cfg.type || (cfg.url ? 'http' : 'stdio'),
    url: cfg.url,
    headers: cfg.headers || {},
  });
  const hash = crypto.createHash('sha256').update(configJson).digest('hex').slice(0, 16);
  return `${serverName}|${hash}`;
}

function summarizeMcpAuth(scopedName, rawCfg, masked, authSnap) {
  const creds = (authSnap && authSnap.mcpOAuth) || {};
  const envKeys = (authSnap && authSnap.envKeys) || new Set();
  const configuredEnvVars = [];
  const missingEnvVars = [];
  for (const k of masked.envVarsNeeded || []) {
    if (envKeys.has(k)) configuredEnvVars.push(k);
    else missingEnvVars.push(k);
  }
  let authenticated = false;
  let authExpired = false;
  let hasRefreshToken = false;
  if (masked.authMode === 'oauth' && rawCfg && rawCfg.url) {
    const key = computeMcpServerKey(scopedName, rawCfg);
    const entry = creds[key];
    if (entry && typeof entry === 'object') {
      hasRefreshToken = Boolean(entry.refreshToken);
      const expired = Boolean(entry.expiresAt && Number(entry.expiresAt) <= Date.now());
      if (entry.accessToken && !expired) {
        authenticated = true;
      } else if ((entry.accessToken || entry.refreshToken) && expired) {
        authExpired = true;
      }
    }
  } else if (masked.authMode === 'env') {
    authenticated = missingEnvVars.length === 0 && configuredEnvVars.length > 0;
  } else if (masked.authMode === 'header' || masked.authMode === 'none' || masked.authMode === 'stdio') {
    authenticated = true;
  }
  return {
    scopedName,
    authenticated,
    authExpired,
    hasRefreshToken,
    configuredEnvVars,
    missingEnvVars,
  };
}

function maskMcpConfig(cfg) {
  if (!cfg || typeof cfg !== 'object') return {};
  const type = cfg.type || (cfg.url ? 'http' : 'stdio');
  const out = { type };
  if (cfg.url) out.url = String(cfg.url);
  if (cfg.command) out.command = String(cfg.command);
  if (Array.isArray(cfg.args)) out.args = cfg.args.map(String);
  const envVarsNeeded = new Set();
  const extractVars = (str) => {
    const s = String(str || '');
    for (const m of s.matchAll(/\$\{([A-Z0-9_]+)(?::-[^}]*)?\}/g)) envVarsNeeded.add(m[1]);
  };
  let hasAuthHeader = false;
  if (cfg.url) extractVars(cfg.url);
  if (cfg.headers && typeof cfg.headers === 'object') {
    out.headers = {};
    for (const [k, v] of Object.entries(cfg.headers)) {
      const sv = String(v ?? '');
      extractVars(sv);
      if (/authorization|token|key|secret|bearer|password/i.test(k)) hasAuthHeader = true;
      if (/\$\{[A-Z0-9_]+/.test(sv)) {
        out.headers[k] = sv;
      } else if (/authorization|token|key|secret|bearer|password/i.test(k)) {
        out.headers[k] = '••••••••';
      } else {
        out.headers[k] = sv;
      }
    }
  }
  if (cfg.env && typeof cfg.env === 'object') {
    out.env = {};
    for (const [k, v] of Object.entries(cfg.env)) {
      const sv = String(v ?? '');
      extractVars(sv);
      out.env[k] = /\$\{[A-Z0-9_]+/.test(sv) ? sv : '••••••••';
    }
  }
  out.envVarsNeeded = [...envVarsNeeded];
  if (cfg.oauth && typeof cfg.oauth === 'object') {
    out.authMode = 'oauth';
    out.oauth = { hasClientId: Boolean(cfg.oauth.clientId) };
  } else if (out.envVarsNeeded.length) {
    out.authMode = 'env';
  } else if (hasAuthHeader) {
    out.authMode = 'header';
  } else if (type === 'stdio') {
    out.authMode = 'stdio';
  } else {
    out.authMode = 'none';
  }
  return out;
}

const LOCAL_ASSET_CANDIDATES = [
  'assets/logo.svg',
  'assets/logo.png',
  'assets/icon.svg',
  'assets/icon.png',
  'logo.svg',
  'logo.png',
  'icon.svg',
  'icon.png',
];

function findLocalPluginLogo(installPath) {
  if (!installPath) return '';
  for (const rel of LOCAL_ASSET_CANDIDATES) {
    try {
      const fp = path.join(installPath, rel);
      if (fs.existsSync(fp) && fs.statSync(fp).isFile()) return rel;
    } catch {}
  }
  return '';
}

function parseFrontmatterDescription(filePath) {
  try {
    const raw = fs.readFileSync(filePath, 'utf8').slice(0, 1200);
    const fm = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!fm) return '';
    const d = fm[1].match(/^description:\s*(.+)$/m);
    return d ? d[1].trim().replace(/^["']|["']$/g, '') : '';
  } catch {
    return '';
  }
}

function sanitizeSlug(raw) {
  const slug = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  if (!slug || slug === '.' || slug === '..') return '';
  return slug;
}

function validateSafeRelPath(rel) {
  if (typeof rel !== 'string' || !rel.trim()) return null;
  const cleaned = rel.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('\0')) return null;
  const parts = cleaned.split('/');
  for (const part of parts) {
    if (!part || part === '.' || part === '..') return null;
  }
  return parts.join('/');
}

function createPluginsApi({ distEntry, workspaceRoot, resolveConfigDir, sendJson, readJsonBody }) {
  const detailCache = new Map(); // pluginId -> { ts, data }
  let inflightCatalog = null;

  function getConfigDir() {
    return resolveConfigDir() || path.join(require('os').homedir(), '.claude');
  }

  function getPluginsDir() {
    return path.join(getConfigDir(), 'plugins');
  }

  function getCatalogCachePath() {
    return path.join(getPluginsDir(), 'web-catalog-cache.json');
  }

  function runCli(args, timeoutMs = 120000) {
    return new Promise((resolve, reject) => {
      if (!fs.existsSync(distEntry)) {
        return reject(new Error('skye-backend/dist/main.js not found'));
      }
      const env = {
        ...process.env,
        CLAUDE_CONFIG_DIR: getConfigDir(),
        NO_COLOR: '1',
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
        DISABLE_TELEMETRY: '1',
        DISABLE_AUTOUPDATER: '1',
      };
      const child = spawn(process.execPath, [distEntry, ...args], {
        cwd: workspaceRoot,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let stdout = '';
      let stderr = '';
      const timer = setTimeout(() => {
        try { child.kill('SIGTERM'); } catch {}
        reject(new Error(`Command timed out after ${Math.round(timeoutMs / 1000)}s`));
      }, timeoutMs);
      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');
      child.stdout.on('data', (d) => { stdout += d; });
      child.stderr.on('data', (d) => { stderr += d; });
      child.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        resolve({ code, stdout: stdout.trim(), stderr: stderr.trim() });
      });
    });
  }

  function getAuthSnapshot() {
    const cfgDir = getConfigDir();
    const creds = safeReadJson(path.join(cfgDir, '.credentials.json'), {});
    const userSettings = safeReadJson(path.join(cfgDir, 'settings.json'), {});
    const envKeys = new Set();
    if (userSettings && userSettings.env && typeof userSettings.env === 'object') {
      for (const [k, v] of Object.entries(userSettings.env)) {
        if (v !== undefined && v !== null && String(v).trim() !== '') envKeys.add(k);
      }
    }
    for (const [k, v] of Object.entries(process.env)) {
      if (v !== undefined && v !== null && String(v).trim() !== '') envKeys.add(k);
    }
    return {
      mcpOAuth: (creds && creds.mcpOAuth && typeof creds.mcpOAuth === 'object') ? creds.mcpOAuth : {},
      envKeys,
    };
  }

  function inspectLocalMcpAuthSummary(installPath, pluginName, authSnap) {
    if (!installPath || !fs.existsSync(installPath)) return { mcpCount: 0, needsSetup: false, allAuthed: true };
    const mcpRaw = safeReadJson(path.join(installPath, '.mcp.json'), null);
    if (!mcpRaw || typeof mcpRaw !== 'object') return { mcpCount: 0, needsSetup: false, allAuthed: true };
    const dict = mcpRaw.mcpServers && typeof mcpRaw.mcpServers === 'object' ? mcpRaw.mcpServers : mcpRaw;
    let mcpCount = 0;
    let needsSetup = false;
    for (const [name, cfg] of Object.entries(dict)) {
      if (!cfg || typeof cfg !== 'object') continue;
      mcpCount += 1;
      const masked = maskMcpConfig(cfg);
      const st = summarizeMcpAuth(`plugin:${pluginName}:${name}`, cfg, masked, authSnap);
      if (masked.authMode === 'oauth' && !st.authenticated) needsSetup = true;
      if (st.missingEnvVars.length > 0) needsSetup = true;
    }
    return { mcpCount, needsSetup, allAuthed: !needsSetup };
  }

  function readLocalState() {
    const cfgDir = getConfigDir();
    const pluginsDir = getPluginsDir();
    const knownMkts = safeReadJson(path.join(pluginsDir, 'known_marketplaces.json'), {});
    const installedRaw = safeReadJson(path.join(pluginsDir, 'installed_plugins.json'), { version: 2, plugins: {} });
    const userSettings = safeReadJson(path.join(cfgDir, 'settings.json'), {});
    const projectSettings = safeReadJson(path.join(workspaceRoot, '.claude', 'settings.json'), {});
    const localSettings = safeReadJson(path.join(workspaceRoot, '.claude', 'settings.local.json'), {});
    const claudeJson = safeReadJson(path.join(cfgDir, '.claude.json'), {});
    const projectMcp = safeReadJson(path.join(workspaceRoot, '.mcp.json'), {});

    const enabledMap = {
      ...(userSettings.enabledPlugins || {}),
      ...(projectSettings.enabledPlugins || {}),
      ...(localSettings.enabledPlugins || {}),
    };

    const installedMap = new Map();
    const rawPlugins = (installedRaw && installedRaw.plugins && typeof installedRaw.plugins === 'object')
      ? installedRaw.plugins
      : {};
    for (const [pluginId, val] of Object.entries(rawPlugins)) {
      const entries = Array.isArray(val) ? val : [val];
      if (!entries.length) continue;
      // Pick most specific matching entry for workspace, else user, else first
      const pick = entries.find((e) => e && e.scope === 'local' && e.projectPath === workspaceRoot)
        || entries.find((e) => e && e.scope === 'project' && e.projectPath === workspaceRoot)
        || entries.find((e) => e && e.scope === 'user')
        || entries[0];
      if (!pick) continue;
      installedMap.set(pluginId, {
        scope: pick.scope || 'user',
        installPath: pick.installPath || '',
        version: pick.version || '',
        installedAt: pick.installedAt || '',
        lastUpdated: pick.lastUpdated || '',
        gitCommitSha: pick.gitCommitSha || '',
        enabled: enabledMap[pluginId] !== false,
        allScopes: entries.map((e) => e.scope).filter(Boolean),
      });
    }

    const mcpServers = [];
    const seenMcp = new Set();
    const addMcpDict = (dict, scope) => {
      if (!dict || typeof dict !== 'object') return;
      for (const [name, cfg] of Object.entries(dict)) {
        const key = `${scope}:${name}`;
        if (seenMcp.has(key)) continue;
        seenMcp.add(key);
        const masked = maskMcpConfig(cfg);
        const mcpHost = masked.url ? stripSubdomainPrefixes(extractHostname(masked.url)) : '';
        const iconUrls = mcpHost
          ? [
            `https://www.google.com/s2/favicons?domain=${encodeURIComponent(mcpHost)}&sz=128`,
            `https://icons.duckduckgo.com/ip3/${encodeURIComponent(mcpHost)}.ico`,
          ]
          : [];
        mcpServers.push({ name, scope, ...masked, iconUrls });
      }
    };
    addMcpDict(claudeJson.mcpServers, 'user');
    if (claudeJson.projects && claudeJson.projects[workspaceRoot] && claudeJson.projects[workspaceRoot].mcpServers) {
      addMcpDict(claudeJson.projects[workspaceRoot].mcpServers, 'local');
    }
    addMcpDict(projectMcp.mcpServers || projectMcp, 'project');

    const marketplaces = [];
    if (knownMkts && typeof knownMkts === 'object') {
      for (const [name, info] of Object.entries(knownMkts)) {
        if (!info || typeof info !== 'object') continue;
        const src = info.source || {};
        const repo = src.source === 'github' ? src.repo : (src.source === 'git' ? parseGitHubOwnerRepo(src.url) : null);
        let manifest = null;
        if (info.installLocation) {
          // Skye-native manifest first, then Codex (.agents/plugins/)
          manifest =
            safeReadJson(
              path.join(info.installLocation, '.claude-plugin', 'marketplace.json'),
              null,
            ) ||
            safeReadJson(
              path.join(info.installLocation, '.agents', 'plugins', 'marketplace.json'),
              null,
            );
        }
        marketplaces.push({
          name,
          source: src,
          repo: repo || null,
          installLocation: info.installLocation || '',
          lastUpdated: info.lastUpdated || '',
          autoUpdate: info.autoUpdate ?? ALLOWED_OFFICIAL_NAMES.has(name.toLowerCase()),
          official: ALLOWED_OFFICIAL_NAMES.has(name.toLowerCase()) && (!repo || repo.toLowerCase().startsWith('anthropics/')),
          pluginCount: manifest && Array.isArray(manifest.plugins) ? manifest.plugins.length : 0,
        });
      }
    }

    return { knownMkts, installedMap, enabledMap, mcpServers, marketplaces };
  }

  async function fetchRemoteCatalog(existingCache = null) {
    const results = await Promise.allSettled([
      fetchGitHubFileJson('anthropics/claude-plugins-official', '.claude-plugin/marketplace.json'),
      fetchGitHubFileJson('anthropics/knowledge-work-plugins', '.claude-plugin/marketplace.json'),
      fetchGitHubFileJson('anthropics/claude-plugins-official', 'stats/plugin-installs.json', 'stats'),
    ]);

    const prevSources = (existingCache && existingCache.sources) || {};
    const prevEnriched = (existingCache && existingCache.enrichedMeta) || {};
    const prevInstalls = (existingCache && existingCache.installs) || {};
    const cache = {
      version: CATALOG_CACHE_VERSION,
      fetchedAt: Date.now(),
      sources: {},
      installs: { ...prevInstalls },
      enrichedMeta: { ...prevEnriched },
      warnings: [],
    };
    const errors = [];

    const [officialR, kwpR, statsR] = results;
    if (officialR.status === 'fulfilled' && officialR.value && Array.isArray(officialR.value.plugins)) {
      cache.sources['claude-plugins-official'] = {
        repo: 'anthropics/claude-plugins-official',
        description: officialR.value.description || '',
        owner: officialR.value.owner || { name: 'Anthropic' },
        plugins: officialR.value.plugins,
      };
      // Enrich external_plugins/* not yet cached, capped at concurrency 4
      const externals = officialR.value.plugins.filter((p) => {
        if (typeof p.source !== 'string') return false;
        if (!p.source.replace(/^\.\//, '').startsWith('external_plugins/')) return false;
        return !cache.enrichedMeta[`${p.name}@claude-plugins-official`];
      });
      await mapWithConcurrency(externals, 4, async (p) => {
        const sub = p.source.replace(/^\.\//, '').replace(/\/+$/, '');
        const [mR, mcpR] = await Promise.allSettled([
          fetchGitHubFileJson('anthropics/claude-plugins-official', `${sub}/.claude-plugin/plugin.json`),
          fetchGitHubFileJson('anthropics/claude-plugins-official', `${sub}/.mcp.json`),
        ]);
        const meta = {};
        if (mR.status === 'fulfilled' && mR.value) {
          if (mR.value.author) meta.author = mR.value.author;
          if (mR.value.homepage) meta.homepage = mR.value.homepage;
        }
        if (mcpR.status === 'fulfilled' && mcpR.value && typeof mcpR.value === 'object') {
          const dict = mcpR.value.mcpServers && typeof mcpR.value.mcpServers === 'object' ? mcpR.value.mcpServers : mcpR.value;
          const first = Object.values(dict).find((x) => x && typeof x === 'object' && x.url);
          if (first && first.url) meta.mcpUrl = String(first.url);
        }
        if (Object.keys(meta).length) {
          cache.enrichedMeta[`${p.name}@claude-plugins-official`] = meta;
        }
      });
    } else {
      const reason = officialR.status === 'rejected' ? summarizeFetchError(officialR.reason) : 'invalid manifest';
      console.warn(`[plugins] failed to fetch claude-plugins-official: ${officialR.status === 'rejected' ? (officialR.reason?.message || officialR.reason) : reason}`);
      errors.push(`claude-plugins-official: ${reason}`);
      if (prevSources['claude-plugins-official']) {
        cache.sources['claude-plugins-official'] = prevSources['claude-plugins-official'];
      }
      cache.warnings.push(`Could not refresh anthropics/claude-plugins-official (${reason}).`);
    }

    if (kwpR.status === 'fulfilled' && kwpR.value && Array.isArray(kwpR.value.plugins)) {
      cache.sources['knowledge-work-plugins'] = {
        repo: 'anthropics/knowledge-work-plugins',
        description: kwpR.value.description || '',
        owner: kwpR.value.owner || { name: 'Anthropic' },
        plugins: kwpR.value.plugins,
      };
    } else {
      const reason = kwpR.status === 'rejected' ? summarizeFetchError(kwpR.reason) : 'invalid manifest';
      console.warn(`[plugins] failed to fetch knowledge-work-plugins: ${kwpR.status === 'rejected' ? (kwpR.reason?.message || kwpR.reason) : reason}`);
      errors.push(`knowledge-work-plugins: ${reason}`);
      if (prevSources['knowledge-work-plugins']) {
        cache.sources['knowledge-work-plugins'] = prevSources['knowledge-work-plugins'];
      }
      cache.warnings.push(`Could not refresh anthropics/knowledge-work-plugins (${reason}).`);
    }

    if (statsR.status === 'fulfilled' && statsR.value && Array.isArray(statsR.value.plugins)) {
      for (const row of statsR.value.plugins) {
        if (row && row.plugin && Number.isFinite(Number(row.unique_installs))) {
          cache.installs[row.plugin] = Number(row.unique_installs);
        }
      }
    }

    const gotFreshSource = (officialR.status === 'fulfilled' && officialR.value && Array.isArray(officialR.value.plugins))
      || (kwpR.status === 'fulfilled' && kwpR.value && Array.isArray(kwpR.value.plugins));
    if (gotFreshSource) {
      safeWriteJson(getCatalogCachePath(), cache);
      return { cache, error: '' };
    }
    return { cache: null, error: errors.join('; ') || 'remote catalog unavailable' };
  }

  async function loadCatalogCache(forceRefresh = false) {
    const cachePath = getCatalogCachePath();
    const existing = safeReadJson(cachePath, null);
    const fresh = existing
      && existing.version === CATALOG_CACHE_VERSION
      && existing.fetchedAt
      && (Date.now() - existing.fetchedAt < CATALOG_TTL_MS);
    if (fresh && !forceRefresh) return existing;

    if (!inflightCatalog) {
      inflightCatalog = fetchRemoteCatalog(existing).finally(() => { inflightCatalog = null; });
    }
    const { cache: fetched, error } = await inflightCatalog;
    if (fetched) return fetched;
    const reason = error ? ` (${error})` : '';
    if (existing && existing.sources && Object.keys(existing.sources).length > 0) {
      return {
        ...existing,
        warnings: [`Could not refresh catalog${reason} — showing cached plugins.`],
      };
    }
    return {
      version: CATALOG_CACHE_VERSION,
      fetchedAt: 0,
      sources: {},
      installs: {},
      enrichedMeta: {},
      warnings: [`Could not load Anthropic catalog${reason}.`],
      _emptyRemote: true,
    };
  }

  async function buildCatalogResponse(forceRefresh = false) {
    const [remote, local] = await Promise.all([
      loadCatalogCache(forceRefresh),
      Promise.resolve(readLocalState()),
    ]);

    const installsMap = new Map(Object.entries(remote.installs || {}));
    const enrichedMap = (remote.enrichedMeta && typeof remote.enrichedMeta === 'object') ? remote.enrichedMeta : {};
    const pluginMap = new Map();

    // 1. Official remote catalogs (always browsable even before cloning locally)
    for (const [mktName, srcData] of Object.entries(remote.sources || {})) {
      const isOfficial = ALLOWED_OFFICIAL_NAMES.has(mktName.toLowerCase());
      for (const entry of srcData.plugins || []) {
        if (HIDDEN_PLUGINS.has(String(entry.name || '').trim())) continue;
        const pid = `${entry.name}@${mktName}`;
        const norm = normalizeEntry(entry, mktName, srcData.repo, isOfficial, installsMap, enrichedMap[pid] || null);
        if (norm) pluginMap.set(norm.pluginId, norm);
      }
    }

    // 2. Any locally registered custom (or updated) marketplaces override/extend
    for (const mkt of local.marketplaces) {
      if (!mkt.installLocation) continue;
      const manifest = safeReadJson(path.join(mkt.installLocation, '.claude-plugin', 'marketplace.json'), null);
      if (!manifest || !Array.isArray(manifest.plugins)) continue;
      for (const entry of manifest.plugins) {
        if (HIDDEN_PLUGINS.has(String(entry.name || '').trim())) continue;
        const norm = normalizeEntry(entry, mkt.name, mkt.repo, mkt.official, installsMap);
        if (norm) pluginMap.set(norm.pluginId, norm);
      }
    }

    // 3. Merge installed status (enrich with real local plugin.json, bundled logo & masked auth state!)
    const authSnap = getAuthSnapshot();
    const plugins = [];
    for (const [pluginId, item] of pluginMap.entries()) {
      const inst = local.installedMap.get(pluginId);
      let enriched = item;
      let needsSetup = false;
      if (inst && inst.installPath && fs.existsSync(inst.installPath)) {
        const localManifest = safeReadJson(path.join(inst.installPath, '.claude-plugin', 'plugin.json'), null);
        const logoRel = findLocalPluginLogo(inst.installPath);
        const iconUrls = logoRel
          ? [`/api/plugins/asset?pluginId=${encodeURIComponent(pluginId)}&file=${encodeURIComponent(logoRel)}`, ...(item.iconUrls || [])]
          : (item.iconUrls || []);
        const pName = (localManifest && localManifest.name) || item.name;
        needsSetup = inspectLocalMcpAuthSummary(inst.installPath, pName, authSnap).needsSetup;
        enriched = {
          ...item,
          authorName: (localManifest && localManifest.author && localManifest.author.name) || item.authorName,
          authorEmail: (localManifest && localManifest.author && localManifest.author.email) || item.authorEmail,
          authorUrl: (localManifest && localManifest.author && localManifest.author.url) || item.authorUrl,
          homepage: (localManifest && localManifest.homepage) || item.homepage,
          repository: (localManifest && typeof localManifest.repository === 'string' && localManifest.repository) || item.repository,
          license: (localManifest && localManifest.license) || item.license,
          version: (localManifest && localManifest.version) || item.version,
          keywords: (localManifest && Array.isArray(localManifest.keywords) ? localManifest.keywords : item.keywords),
          iconUrls,
        };
      }
      plugins.push({
        ...enriched,
        installed: Boolean(inst),
        enabled: inst ? inst.enabled : false,
        needsSetup: inst ? needsSetup : false,
        scope: inst ? inst.scope : null,
        installPath: inst ? inst.installPath : '',
        installedVersion: inst ? inst.version : '',
        installedAt: inst ? inst.installedAt : '',
        lastUpdated: inst ? inst.lastUpdated : '',
        gitCommitSha: inst ? inst.gitCommitSha : '',
        allScopes: inst ? inst.allScopes : [],
      });
    }
    for (const [pluginId, inst] of local.installedMap.entries()) {
      if (pluginMap.has(pluginId)) continue;
      const [name, mktName] = pluginId.split('@');
      const manifest = inst.installPath
        ? safeReadJson(path.join(inst.installPath, '.claude-plugin', 'plugin.json'), {})
        : {};
      const norm = normalizeEntry(
        {
          name: manifest.name || name,
          description: manifest.description || '',
          version: manifest.version || inst.version || '',
          author: manifest.author,
          license: manifest.license,
          homepage: manifest.homepage,
          repository: manifest.repository,
          keywords: manifest.keywords,
          source: './',
        },
        mktName || 'local',
        null,
        ALLOWED_OFFICIAL_NAMES.has(String(mktName || '').toLowerCase()),
        installsMap,
      );
      if (norm) {
        plugins.push({
          ...norm,
          installed: true,
          enabled: inst.enabled,
          scope: inst.scope,
          installPath: inst.installPath,
          installedVersion: inst.version,
          installedAt: inst.installedAt,
          allScopes: inst.allScopes,
        });
      }
    }

    // Collect real categories sorted by count
    const catCounts = new Map();
    for (const p of plugins) {
      if (p.category && p.category !== 'general') {
        catCounts.set(p.category, (catCounts.get(p.category) || 0) + 1);
      }
    }
    const categories = [...catCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => ({ name, label: prettyName(name), count }));

    // Real marketplace status list enriched with official source options
    const installedMktNames = new Set(local.marketplaces.map((m) => m.name));
    const officialSources = OFFICIAL_MARKETPLACES.map((s) => ({
      ...s,
      added: installedMktNames.has(s.name),
      pluginCount: remote.sources && remote.sources[s.name]
        ? (remote.sources[s.name].plugins || []).length
        : 0,
    }));

    return {
      fetchedAt: remote.fetchedAt || 0,
      warnings: remote.warnings || [],
      totalPlugins: plugins.length,
      installedCount: local.installedMap.size,
      categories,
      plugins,
      marketplaces: local.marketplaces,
      officialSources,
      mcpServers: local.mcpServers,
    };
  }

  function inspectLocalPluginDir(dir, fallbackName = '', authSnap = null) {
    const manifest = safeReadJson(path.join(dir, '.claude-plugin', 'plugin.json'), null);
    const pluginName = (manifest && manifest.name) || fallbackName || path.basename(dir);
    const out = {
      manifest,
      mcpServers: [],
      skills: [],
      commands: [],
      commandDetails: [],
      agents: [],
      agentDetails: [],
      hooks: null,
      hasLicense: fs.existsSync(path.join(dir, 'LICENSE')),
      readme: '',
      connectorsDoc: '',
      source: 'local',
    };
    const mcpRaw = safeReadJson(path.join(dir, '.mcp.json'), null);
    if (mcpRaw && typeof mcpRaw === 'object') {
      const dict = mcpRaw.mcpServers && typeof mcpRaw.mcpServers === 'object' ? mcpRaw.mcpServers : mcpRaw;
      for (const [name, cfg] of Object.entries(dict)) {
        if (cfg && typeof cfg === 'object') {
          const masked = maskMcpConfig(cfg);
          const auth = summarizeMcpAuth(`plugin:${pluginName}:${name}`, cfg, masked, authSnap);
          out.mcpServers.push({ name, ...masked, ...auth });
        }
      }
    }
    const readDirNames = (sub, onlyMd = false) => {
      const p = path.join(dir, sub);
      try {
        if (!fs.existsSync(p)) return [];
        return fs.readdirSync(p, { withFileTypes: true })
          .filter((d) => onlyMd ? d.isFile() && d.name.endsWith('.md') : !d.name.startsWith('.'))
          .map((d) => d.name.replace(/\.md$/i, ''));
      } catch {
        return [];
      }
    };
    out.skills = readDirNames('skills');
    out.commands = readDirNames('commands', true);
    out.commandDetails = out.commands.map((c) => ({
      name: c,
      description: parseFrontmatterDescription(path.join(dir, 'commands', `${c}.md`)),
    }));
    out.agents = readDirNames('agents', true);
    out.agentDetails = out.agents.map((a) => ({
      name: a,
      description: parseFrontmatterDescription(path.join(dir, 'agents', `${a}.md`)),
    }));
    const hooksRaw = safeReadJson(path.join(dir, 'hooks', 'hooks.json'), null);
    if (hooksRaw && hooksRaw.hooks && typeof hooksRaw.hooks === 'object') {
      const events = Object.keys(hooksRaw.hooks);
      const count = events.reduce((sum, ev) => sum + (Array.isArray(hooksRaw.hooks[ev]) ? hooksRaw.hooks[ev].length : 0), 0);
      out.hooks = {
        description: hooksRaw.description || '',
        events,
        count,
      };
    }
    for (const [file, key] of [['README.md', 'readme'], ['CONNECTORS.md', 'connectorsDoc']]) {
      try {
        const fp = path.join(dir, file);
        if (fs.existsSync(fp)) {
          out[key] = fs.readFileSync(fp, 'utf8').slice(0, 8000);
        }
      } catch {}
    }
    return out;
  }

  async function inspectRemotePlugin(entry) {
    const repo = entry.sourceRepo;
    if (!repo) return null;
    const prefix = entry.sourceSubPath ? `${entry.sourceSubPath.replace(/^\/+|\/+$/g, '')}/` : '';
    const ref = entry.sourceRef || undefined;
    const out = {
      manifest: null,
      mcpServers: [],
      skills: [],
      commands: [],
      agents: [],
      hooks: null,
      readme: '',
      connectorsDoc: '',
      source: 'github',
    };

    const [rootListR, manifestR, mcpR, readmeR, connR, hooksR] = await Promise.allSettled([
      fetchGitHubDirNames(repo, prefix.replace(/\/$/, '') || '', ref),
      fetchGitHubFileJson(repo, `${prefix}.claude-plugin/plugin.json`, ref),
      fetchGitHubFileJson(repo, `${prefix}.mcp.json`, ref),
      fetchGitHubFileText(repo, `${prefix}README.md`, ref),
      fetchGitHubFileText(repo, `${prefix}CONNECTORS.md`, ref),
      fetchGitHubFileJson(repo, `${prefix}hooks/hooks.json`, ref),
    ]);

    if (manifestR.status === 'fulfilled') out.manifest = manifestR.value;
    if (mcpR.status === 'fulfilled' && mcpR.value && typeof mcpR.value === 'object') {
      const dict = mcpR.value.mcpServers && typeof mcpR.value.mcpServers === 'object'
        ? mcpR.value.mcpServers
        : mcpR.value;
      for (const [name, cfg] of Object.entries(dict)) {
        if (cfg && typeof cfg === 'object') {
          out.mcpServers.push({ name, ...maskMcpConfig(cfg) });
        }
      }
    }
    if (readmeR.status === 'fulfilled' && readmeR.value) out.readme = readmeR.value.slice(0, 8000);
    if (connR.status === 'fulfilled' && connR.value) out.connectorsDoc = connR.value.slice(0, 6000);
    if (hooksR.status === 'fulfilled' && hooksR.value && hooksR.value.hooks) {
      out.hooks = {
        description: hooksR.value.description || '',
        events: Object.keys(hooksR.value.hooks),
      };
    }

    if (rootListR.status === 'fulfilled') {
      const names = new Set(rootListR.value.map((x) => x.name));
      const listJobs = [];
      if (names.has('skills')) listJobs.push(fetchGitHubDirNames(repo, `${prefix}skills`, ref).then((items) => { out.skills = items.filter((i) => !i.name.startsWith('.')).map((i) => i.name); }).catch(() => {}));
      if (names.has('commands')) listJobs.push(fetchGitHubDirNames(repo, `${prefix}commands`, ref).then((items) => { out.commands = items.filter((i) => i.name.endsWith('.md')).map((i) => i.name.replace(/\.md$/i, '')); }).catch(() => {}));
      if (names.has('agents')) listJobs.push(fetchGitHubDirNames(repo, `${prefix}agents`, ref).then((items) => { out.agents = items.filter((i) => i.name.endsWith('.md')).map((i) => i.name.replace(/\.md$/i, '')); }).catch(() => {}));
      await Promise.all(listJobs);
    }
    return out;
  }

  async function ensureLocalUploadMarketplace() {
    const baseDir = path.join(getPluginsDir(), 'local-marketplace');
    const manifestDir = path.join(baseDir, '.claude-plugin');
    const manifestPath = path.join(manifestDir, 'marketplace.json');
    fs.mkdirSync(manifestDir, { recursive: true, mode: 0o700 });
    if (!fs.existsSync(manifestPath)) {
      safeWriteJson(manifestPath, {
        name: LOCAL_MKT_NAME,
        owner: { name: 'Local Workspace' },
        metadata: { description: 'User-created and uploaded plugins managed in Skye Web.' },
        plugins: [],
      });
    }
    const local = readLocalState();
    if (!local.knownMkts || !local.knownMkts[LOCAL_MKT_NAME]) {
      const res = await runCli(['plugin', 'marketplace', 'add', baseDir, '--scope', 'user']);
      if (res.code !== 0) {
        throw new Error(res.stderr || res.stdout || 'Failed to register local plugin marketplace');
      }
    }
    return { baseDir, manifestPath };
  }

  async function ensureMarketplaceRegistered(marketplaceName) {
    const local = readLocalState();
    if (local.knownMkts && local.knownMkts[marketplaceName]) return;
    const official = OFFICIAL_MARKETPLACES.find((m) => m.name === marketplaceName);
    if (!official) {
      throw new Error(`Marketplace "${marketplaceName}" is not configured. Add it first.`);
    }
    const res = await runCli(['plugin', 'marketplace', 'add', official.repo, '--scope', 'user'], 180000);
    if (res.code !== 0) {
      throw new Error(res.stderr || res.stdout || `Failed to add marketplace ${official.repo}`);
    }
  }

  async function handleRequest(req, res, pathname, url) {
    if (!pathname.startsWith('/api/plugins')) return false;

    try {
      // GET /api/plugins/asset?pluginId=...&file=assets/logo.svg — serve real bundled plugin icon
      if (pathname === '/api/plugins/asset' && req.method === 'GET') {
        const pluginId = String(url.searchParams.get('pluginId') || '').trim();
        const rel = String(url.searchParams.get('file') || '').trim();
        if (!pluginId || !LOCAL_ASSET_CANDIDATES.includes(rel)) {
          sendJson(res, 404, { error: 'Asset not found' });
          return true;
        }
        const local = readLocalState();
        const inst = local.installedMap.get(pluginId);
        if (!inst || !inst.installPath) {
          sendJson(res, 404, { error: 'Plugin not installed' });
          return true;
        }
        const full = path.resolve(inst.installPath, rel);
        const root = path.resolve(inst.installPath);
        if (!full.startsWith(root + path.sep) || !fs.existsSync(full)) {
          sendJson(res, 404, { error: 'Asset missing' });
          return true;
        }
        const ext = path.extname(full).toLowerCase();
        const mime = ext === '.svg' ? 'image/svg+xml' : 'image/png';
        res.writeHead(200, {
          'Content-Type': mime,
          'Cache-Control': 'public, max-age=3600',
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
        });
        fs.createReadStream(full).pipe(res);
        return true;
      }

      // GET /api/plugins/catalog
      if (pathname === '/api/plugins/catalog' && req.method === 'GET') {
        const forceRefresh = url.searchParams.get('refresh') === '1';
        const data = await buildCatalogResponse(forceRefresh);
        sendJson(res, 200, data);
        return true;
      }

      // GET /api/plugins/detail?pluginId=...
      if (pathname === '/api/plugins/detail' && req.method === 'GET') {
        const pluginId = String(url.searchParams.get('pluginId') || '').trim();
        if (!pluginId || !pluginId.includes('@')) {
          sendJson(res, 400, { error: 'Missing or invalid pluginId' });
          return true;
        }
        const catalog = await buildCatalogResponse(false);
        const entry = catalog.plugins.find((p) => p.pluginId === pluginId);
        if (!entry) {
          sendJson(res, 404, { error: `Plugin "${pluginId}" not found` });
          return true;
        }
        const cached = detailCache.get(pluginId);
        if (entry.installed && entry.installPath && fs.existsSync(entry.installPath)) {
          const detail = inspectLocalPluginDir(entry.installPath, entry.name, getAuthSnapshot());
          sendJson(res, 200, { plugin: entry, detail });
          return true;
        }
        if (cached && (Date.now() - cached.ts < DETAIL_TTL_MS)) {
          sendJson(res, 200, { plugin: entry, detail: cached.data });
          return true;
        }
        const detail = await inspectRemotePlugin(entry).catch(() => null);
        if (detail) detailCache.set(pluginId, { ts: Date.now(), data: detail });
        sendJson(res, 200, { plugin: entry, detail });
        return true;
      }

      // POST /api/plugins/marketplace/add
      if (pathname === '/api/plugins/marketplace/add' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const source = String(body.source || '').trim();
        const scope = ['user', 'project', 'local'].includes(body.scope) ? body.scope : 'user';
        const autoUpdate = typeof body.autoUpdate === 'boolean' ? body.autoUpdate : null;
        if (!source || source.length > 300 || source.startsWith('-')) {
          sendJson(res, 400, { error: 'Enter a valid GitHub owner/repo, Git URL, or local path.' });
          return true;
        }
        const r = await runCli(['plugin', 'marketplace', 'add', source, '--scope', scope], 180000);
        if (r.code !== 0) {
          sendJson(res, 400, { error: r.stderr || r.stdout || 'Failed to add marketplace' });
          return true;
        }
        // Apply explicit autoUpdate toggle if requested
        if (autoUpdate !== null) {
          const kmPath = path.join(getPluginsDir(), 'known_marketplaces.json');
          const km = safeReadJson(kmPath, {});
          const targetRepo = parseGitHubOwnerRepo(source);
          for (const [k, v] of Object.entries(km)) {
            if (v && v.source && (
              (targetRepo && v.source.repo === targetRepo)
              || v.source.url === source
              || v.source.path === source
            )) {
              v.autoUpdate = autoUpdate;
              km[k] = v;
            }
          }
          safeWriteJson(kmPath, km);
        }
        const catalog = await buildCatalogResponse(false);
        sendJson(res, 200, { ok: true, message: r.stdout || 'Marketplace added', catalog });
        return true;
      }

      // POST /api/plugins/marketplace/remove
      if (pathname === '/api/plugins/marketplace/remove' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const name = String(body.name || '').trim();
        if (!name || name.startsWith('-')) {
          sendJson(res, 400, { error: 'Invalid marketplace name' });
          return true;
        }
        const r = await runCli(['plugin', 'marketplace', 'remove', name]);
        if (r.code !== 0) {
          sendJson(res, 400, { error: r.stderr || r.stdout || 'Failed to remove marketplace' });
          return true;
        }
        const catalog = await buildCatalogResponse(false);
        sendJson(res, 200, { ok: true, message: r.stdout || 'Marketplace removed', catalog });
        return true;
      }

      // POST /api/plugins/marketplace/update
      if (pathname === '/api/plugins/marketplace/update' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const name = String(body.name || '').trim();
        const args = ['plugin', 'marketplace', 'update'];
        if (name) {
          if (name.startsWith('-')) {
            sendJson(res, 400, { error: 'Invalid marketplace name' });
            return true;
          }
          args.push(name);
        }
        const r = await runCli(args, 180000);
        if (r.code !== 0) {
          sendJson(res, 400, { error: r.stderr || r.stdout || 'Failed to update marketplace' });
          return true;
        }
        const catalog = await buildCatalogResponse(true);
        sendJson(res, 200, { ok: true, message: r.stdout || 'Marketplaces updated', catalog });
        return true;
      }

      // POST /api/plugins/marketplace/auto-update
      if (pathname === '/api/plugins/marketplace/auto-update' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const name = String(body.name || '').trim();
        const autoUpdate = Boolean(body.autoUpdate);
        const kmPath = path.join(getPluginsDir(), 'known_marketplaces.json');
        const km = safeReadJson(kmPath, {});
        if (!km[name]) {
          sendJson(res, 404, { error: `Marketplace "${name}" not found` });
          return true;
        }
        km[name].autoUpdate = autoUpdate;
        safeWriteJson(kmPath, km);
        const catalog = await buildCatalogResponse(false);
        sendJson(res, 200, { ok: true, catalog });
        return true;
      }

      // POST /api/plugins/env — save API keys / env vars for plugin MCP connectors (never echoes values)
      if (pathname === '/api/plugins/env' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const pluginId = String(body.pluginId || '').trim();
        const vars = body.vars && typeof body.vars === 'object' ? body.vars : null;
        if (!pluginId || !vars) {
          sendJson(res, 400, { error: 'Missing pluginId or vars object' });
          return true;
        }
        const cfgDir = getConfigDir();
        const settingsPath = path.join(cfgDir, 'settings.json');
        const settings = safeReadJson(settingsPath, {});
        const nextEnv = (settings.env && typeof settings.env === 'object') ? { ...settings.env } : {};
        const updatedKeys = [];
        for (const [k, rawVal] of Object.entries(vars)) {
          const key = String(k || '').trim();
          if (!/^[A-Z_][A-Z0-9_]*$/.test(key) || FORBIDDEN_ENV_KEYS.has(key)) {
            sendJson(res, 400, { error: `Environment variable "${key}" is not allowed.` });
            return true;
          }
          const val = String(rawVal ?? '').trim();
          if (val) {
            nextEnv[key] = val;
            updatedKeys.push(key);
          } else {
            delete nextEnv[key];
          }
        }
        settings.env = nextEnv;
        safeWriteJson(settingsPath, settings);
        try { fs.chmodSync(settingsPath, 0o600); } catch {}
        detailCache.delete(pluginId);
        const catalog = await buildCatalogResponse(false);
        sendJson(res, 200, { ok: true, updatedKeys, catalog });
        return true;
      }

      // POST /api/plugins/install
      if (pathname === '/api/plugins/install' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const pluginId = String(body.pluginId || '').trim();
        const scope = ['user', 'project', 'local'].includes(body.scope) ? body.scope : 'user';
        if (!/^[a-z0-9][-a-z0-9._]*@[a-z0-9][-a-z0-9._]*$/i.test(pluginId)) {
          sendJson(res, 400, { error: 'Plugin ID must be in format plugin@marketplace' });
          return true;
        }
        const preCat = await buildCatalogResponse(false);
        const target = preCat.plugins.find((p) => p.pluginId === pluginId);
        if (target && target.installSupported === false) {
          sendJson(res, 400, { error: target.unsupportedReason || 'This plugin cannot be installed in this environment.' });
          return true;
        }
        const [, mktName] = pluginId.split('@');
        await ensureMarketplaceRegistered(mktName);
        const r = await runCli(['plugin', 'install', pluginId, '--scope', scope], 180000);
        if (r.code !== 0) {
          sendJson(res, 400, { error: r.stderr || r.stdout || `Failed to install ${pluginId}` });
          return true;
        }
        detailCache.delete(pluginId);
        const catalog = await buildCatalogResponse(false);
        sendJson(res, 200, { ok: true, message: r.stdout || `Installed ${pluginId}`, catalog });
        return true;
      }

      // POST /api/plugins/uninstall
      if (pathname === '/api/plugins/uninstall' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const pluginId = String(body.pluginId || '').trim();
        const scope = ['user', 'project', 'local'].includes(body.scope) ? body.scope : 'user';
        if (!/^[a-z0-9][-a-z0-9._]*@[a-z0-9][-a-z0-9._]*$/i.test(pluginId)) {
          sendJson(res, 400, { error: 'Invalid plugin ID' });
          return true;
        }
        const r = await runCli(['plugin', 'uninstall', pluginId, '--scope', scope]);
        if (r.code !== 0) {
          sendJson(res, 400, { error: r.stderr || r.stdout || `Failed to uninstall ${pluginId}` });
          return true;
        }
        detailCache.delete(pluginId);
        const catalog = await buildCatalogResponse(false);
        sendJson(res, 200, { ok: true, message: r.stdout || `Removed ${pluginId}`, catalog });
        return true;
      }

      // POST /api/plugins/toggle
      if (pathname === '/api/plugins/toggle' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const pluginId = String(body.pluginId || '').trim();
        const enabled = Boolean(body.enabled);
        if (!/^[a-z0-9][-a-z0-9._]*@[a-z0-9][-a-z0-9._]*$/i.test(pluginId)) {
          sendJson(res, 400, { error: 'Invalid plugin ID' });
          return true;
        }
        const cmd = enabled ? 'enable' : 'disable';
        const r = await runCli(['plugin', cmd, pluginId]);
        if (r.code !== 0) {
          sendJson(res, 400, { error: r.stderr || r.stdout || `Failed to ${cmd} ${pluginId}` });
          return true;
        }
        const catalog = await buildCatalogResponse(false);
        sendJson(res, 200, { ok: true, message: r.stdout || `${enabled ? 'Enabled' : 'Disabled'} ${pluginId}`, catalog });
        return true;
      }

      // POST /api/plugins/create — scaffold real Skye Agent plugin & install locally
      if (pathname === '/api/plugins/create' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const slug = sanitizeSlug(body.name);
        const description = String(body.description || '').trim();
        const kind = ['skill', 'command', 'hook', 'connector'].includes(body.kind) ? body.kind : 'skill';
        const instructions = String(body.instructions || '').trim();
        if (!slug) {
          sendJson(res, 400, { error: 'Enter a plugin name (letters, numbers, hyphens).' });
          return true;
        }
        const { baseDir, manifestPath } = await ensureLocalUploadMarketplace();
        const pluginDir = path.join(baseDir, 'plugins', slug);
        fs.mkdirSync(path.join(pluginDir, '.claude-plugin'), { recursive: true, mode: 0o700 });

        const manifest = {
          name: slug,
          version: '1.0.0',
          description: description || `${prettyName(slug)} custom ${kind} plugin.`,
          author: { name: 'Local User' },
        };
        safeWriteJson(path.join(pluginDir, '.claude-plugin', 'plugin.json'), manifest);

        if (kind === 'skill') {
          const skillDir = path.join(pluginDir, 'skills', slug);
          fs.mkdirSync(skillDir, { recursive: true });
          const bodyMd = instructions || `Help the user with ${prettyName(slug)}.`;
          fs.writeFileSync(
            path.join(skillDir, 'SKILL.md'),
            `---\nname: ${slug}\ndescription: ${manifest.description}\n---\n\n${bodyMd}\n`,
            'utf8',
          );
        } else if (kind === 'command') {
          const cmdDir = path.join(pluginDir, 'commands');
          fs.mkdirSync(cmdDir, { recursive: true });
          fs.writeFileSync(
            path.join(cmdDir, `${slug}.md`),
            `---\ndescription: ${manifest.description}\n---\n\n${instructions || `Run ${prettyName(slug)}.`}\n`,
            'utf8',
          );
        } else if (kind === 'hook') {
          const hookEvent = String(body.hookEvent || 'PostToolUse').trim();
          const hookCmd = String(body.hookCommand || '').trim();
          if (!hookCmd) {
            sendJson(res, 400, { error: 'Hook command is required.' });
            return true;
          }
          safeWriteJson(path.join(pluginDir, 'hooks', 'hooks.json'), {
            description: manifest.description,
            hooks: {
              [hookEvent]: [{ matcher: '*', hooks: [{ type: 'command', command: hookCmd }] }],
            },
          });
        } else if (kind === 'connector') {
          const mcpUrl = String(body.mcpUrl || '').trim();
          const mcpTransport = body.mcpTransport === 'sse' ? 'sse' : 'http';
          if (!/^https?:\/\//i.test(mcpUrl)) {
            sendJson(res, 400, { error: 'Provide a valid http:// or https:// MCP server URL.' });
            return true;
          }
          safeWriteJson(path.join(pluginDir, '.mcp.json'), {
            [slug]: { type: mcpTransport, url: mcpUrl },
          });
        }

        const val = await runCli(['plugin', 'validate', pluginDir]);
        if (val.code !== 0) {
          sendJson(res, 400, { error: `Validation failed: ${val.stderr || val.stdout}` });
          return true;
        }

        const mktJson = safeReadJson(manifestPath, { name: LOCAL_MKT_NAME, owner: { name: 'Local Workspace' }, plugins: [] });
        mktJson.plugins = (mktJson.plugins || []).filter((p) => p.name !== slug);
        mktJson.plugins.push({
          name: slug,
          description: manifest.description,
          version: '1.0.0',
          source: `./plugins/${slug}`,
          category: kind === 'connector' ? 'productivity' : 'development',
        });
        safeWriteJson(manifestPath, mktJson);

        const pluginId = `${slug}@${LOCAL_MKT_NAME}`;
        await runCli(['plugin', 'marketplace', 'update', LOCAL_MKT_NAME]);
        const inst = await runCli(['plugin', 'install', pluginId, '--scope', 'user']);
        if (inst.code !== 0) {
          sendJson(res, 400, { error: inst.stderr || inst.stdout || 'Created but failed to install plugin' });
          return true;
        }
        const catalog = await buildCatalogResponse(false);
        sendJson(res, 200, { ok: true, pluginId, message: `Created & installed ${pluginId}`, catalog });
        return true;
      }

      // POST /api/plugins/upload — upload plugin JSON/markdown files into local marketplace
      if (pathname === '/api/plugins/upload' && req.method === 'POST') {
        const body = await readJsonBody(req, 3 * 1024 * 1024);
        const files = Array.isArray(body.files) ? body.files : [];
        if (!files.length || files.length > 50) {
          sendJson(res, 400, { error: 'Upload between 1 and 50 plugin files.' });
          return true;
        }
        let manifestObj = null;
        const normalized = [];
        let totalBytes = 0;
        for (const f of files) {
          const safeRel = validateSafeRelPath(f && f.path);
          if (!safeRel || typeof f.content !== 'string') continue;
          totalBytes += Buffer.byteLength(f.content, 'utf8');
          if (totalBytes > 2 * 1024 * 1024) {
            sendJson(res, 400, { error: 'Uploaded plugin exceeds 2 MB limit.' });
            return true;
          }
          if (safeRel === 'plugin.json' || safeRel === '.claude-plugin/plugin.json') {
            try { manifestObj = JSON.parse(f.content); } catch {
              sendJson(res, 400, { error: 'plugin.json is not valid JSON.' });
              return true;
            }
          }
          normalized.push({ rel: safeRel, content: f.content });
        }
        if (!normalized.length) {
          sendJson(res, 400, { error: 'No valid plugin files received.' });
          return true;
        }
        const slug = sanitizeSlug((manifestObj && manifestObj.name) || body.name);
        if (!slug) {
          sendJson(res, 400, { error: 'Provide a plugin name or include plugin.json with a valid "name".' });
          return true;
        }
        const { baseDir, manifestPath } = await ensureLocalUploadMarketplace();
        const pluginDir = path.join(baseDir, 'plugins', slug);
        fs.rmSync(pluginDir, { recursive: true, force: true });
        fs.mkdirSync(path.join(pluginDir, '.claude-plugin'), { recursive: true, mode: 0o700 });

        for (const item of normalized) {
          const targetRel = item.rel === 'plugin.json' ? '.claude-plugin/plugin.json' : item.rel;
          const dest = path.join(pluginDir, targetRel);
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.writeFileSync(dest, item.content, 'utf8');
        }
        if (!manifestObj) {
          manifestObj = {
            name: slug,
            version: '1.0.0',
            description: String(body.description || `Uploaded plugin ${prettyName(slug)}`),
          };
          safeWriteJson(path.join(pluginDir, '.claude-plugin', 'plugin.json'), manifestObj);
        }

        const val = await runCli(['plugin', 'validate', pluginDir]);
        if (val.code !== 0) {
          sendJson(res, 400, { error: `Validation failed: ${val.stderr || val.stdout}` });
          return true;
        }
        const mktJson = safeReadJson(manifestPath, { name: LOCAL_MKT_NAME, owner: { name: 'Local Workspace' }, plugins: [] });
        mktJson.plugins = (mktJson.plugins || []).filter((p) => p.name !== slug);
        mktJson.plugins.push({
          name: slug,
          description: manifestObj.description || '',
          version: manifestObj.version || '1.0.0',
          source: `./plugins/${slug}`,
        });
        safeWriteJson(manifestPath, mktJson);

        const pluginId = `${slug}@${LOCAL_MKT_NAME}`;
        await runCli(['plugin', 'marketplace', 'update', LOCAL_MKT_NAME]);
        const inst = await runCli(['plugin', 'install', pluginId, '--scope', 'user']);
        if (inst.code !== 0) {
          sendJson(res, 400, { error: inst.stderr || inst.stdout || 'Uploaded but failed to install plugin' });
          return true;
        }
        const catalog = await buildCatalogResponse(false);
        sendJson(res, 200, { ok: true, pluginId, message: `Uploaded & installed ${pluginId}`, catalog });
        return true;
      }

      // POST /api/plugins/mcp/add — add custom remote HTTP/SSE or stdio MCP connector
      if (pathname === '/api/plugins/mcp/add' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const name = sanitizeSlug(body.name);
        const transport = ['http', 'sse', 'stdio'].includes(body.transport) ? body.transport : 'http';
        const scope = ['user', 'project', 'local'].includes(body.scope) ? body.scope : 'user';
        if (!name) {
          sendJson(res, 400, { error: 'Enter a connector name (letters, numbers, hyphens).' });
          return true;
        }
        const args = ['mcp', 'add', '--scope', scope, '--transport', transport];
        if (transport === 'stdio') {
          const cmd = String(body.command || '').trim();
          if (!cmd || cmd.startsWith('-')) {
            sendJson(res, 400, { error: 'Command is required for stdio MCP connectors.' });
            return true;
          }
          // Variadic options (-e / --header) must come BEFORE `--`, or positional name first.
          if (body.env && typeof body.env === 'object') {
            for (const [k, v] of Object.entries(body.env)) {
              if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) args.push('-e', `${k}=${String(v ?? '')}`);
            }
          }
          args.push(name, '--', cmd);
          if (Array.isArray(body.args)) {
            for (const a of body.args) if (String(a).trim()) args.push(String(a));
          }
        } else {
          const targetUrl = String(body.url || '').trim();
          if (!/^https?:\/\//i.test(targetUrl)) {
            sendJson(res, 400, { error: 'Provide a valid http:// or https:// connector URL.' });
            return true;
          }
          // Place positional <name> <url> BEFORE variadic --header/-e so Commander never consumes them!
          args.push(name, targetUrl);
          if (body.headers && typeof body.headers === 'object') {
            for (const [k, v] of Object.entries(body.headers)) {
              if (k && v) args.push('--header', `${String(k).trim()}: ${String(v).trim()}`);
            }
          }
          if (body.env && typeof body.env === 'object') {
            for (const [k, v] of Object.entries(body.env)) {
              if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) args.push('-e', `${k}=${String(v ?? '')}`);
            }
          }
        }
        const r = await runCli(args);
        if (r.code !== 0) {
          sendJson(res, 400, { error: r.stderr || r.stdout || `Failed to add connector ${name}` });
          return true;
        }
        const catalog = await buildCatalogResponse(false);
        sendJson(res, 200, { ok: true, message: r.stdout || `Added connector ${name}`, catalog });
        return true;
      }

      // POST /api/plugins/mcp/remove
      if (pathname === '/api/plugins/mcp/remove' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const name = String(body.name || '').trim();
        const scope = ['user', 'project', 'local'].includes(body.scope) ? body.scope : 'user';
        if (!name || name.startsWith('-')) {
          sendJson(res, 400, { error: 'Invalid connector name' });
          return true;
        }
        const r = await runCli(['mcp', 'remove', '--scope', scope, name]);
        if (r.code !== 0) {
          sendJson(res, 400, { error: r.stderr || r.stdout || `Failed to remove connector ${name}` });
          return true;
        }
        const catalog = await buildCatalogResponse(false);
        sendJson(res, 200, { ok: true, message: r.stdout || `Removed connector ${name}`, catalog });
        return true;
      }

      sendJson(res, 404, { error: 'Unknown plugins endpoint' });
      return true;
    } catch (err) {
      sendJson(res, 500, { error: err && err.message ? err.message : 'Plugins API error' });
      return true;
    }
  }

  function getInstalledSkillEntries() {
    try {
      const local = readLocalState();
      const out = [];
      for (const [pluginId, info] of local.installedMap.entries()) {
        if (!info || info.enabled === false) continue;
        const manifest = info.installPath
          ? safeReadJson(path.join(info.installPath, '.claude-plugin', 'plugin.json'), null)
          : null;
        const shortName = (manifest && manifest.name) || String(pluginId).split('@')[0] || pluginId;
        const authorName = manifest && manifest.author && manifest.author.name
          ? String(manifest.author.name).trim()
          : '';
        const authorUrl = manifest && manifest.author && manifest.author.url
          ? String(manifest.author.url).trim()
          : '';
        const repoStr = manifest && manifest.repository
          ? String(typeof manifest.repository === 'string' ? manifest.repository : manifest.repository.url || '')
          : '';
        const repoMatch = repoStr.match(/github\.com\/([^/\s]+\/[^/\s#?.]+)/i);
        const isAnthropicAuthor = /^anthropic/i.test(authorName);
        const iconUrls = [];
        const rawIcon = manifest && (manifest.icon || manifest.logo);
        if (typeof rawIcon === 'string' && /^https:\/\//i.test(rawIcon.trim())) {
          iconUrls.push(rawIcon.trim());
        }
        if (!isAnthropicAuthor) {
          const derived = resolveBrandIcons(
            { ...(manifest || {}), homepage: (manifest && manifest.homepage) || '' },
            { repo: repoMatch ? repoMatch[1].replace(/\.git$/i, '') : '', sourceType: 'url', subPath: '' },
            authorUrl,
            '',
          );
          for (const u of derived) {
            if (!iconUrls.includes(u)) iconUrls.push(u);
          }
        }
        out.push({
          pluginId,
          pluginName: shortName,
          installPath: info.installPath || '',
          description: (manifest && manifest.description) || '',
          iconUrls,
          iconKey: (manifest && typeof manifest.icon === 'string' && /^[a-z0-9-]+$/i.test(manifest.icon.trim()))
            ? manifest.icon.trim().toLowerCase()
            : '',
        });
      }
      return out;
    } catch {
      return [];
    }
  }

  return { handleRequest, getInstalledSkillEntries };
}

module.exports = { createPluginsApi };
