'use strict';

/**
 * OpenAI Codex plugin compatibility tests (PR #63).
 *
 * Runs the built CLI (dist/main.js) against on-disk fixtures in an isolated
 * plugin cache, proving the full Codex path end-to-end:
 *  1. `plugin validate` finds .codex-plugin/plugin.json (fallback) and
 *     prefers .claude-plugin/plugin.json when both exist (priority),
 *  2. a Codex marketplace (.agents/plugins/marketplace.json) with
 *     {source:'local', path} entries parses and registers,
 *  3. `plugin install` loads the Codex plugin (manifest + components),
 *  4. Claude-native fixtures still work unchanged (regression).
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = path.dirname(fileURLToPath(import.meta.url));
const DIST_MAIN = path.join(here, '..', 'dist', 'main.js');

const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-compat-home-'));
const cacheDir = path.join(tmpHome, '.claude', 'plugins');
fs.mkdirSync(cacheDir, { recursive: true });

const env = {
  ...process.env,
  HOME: tmpHome,
  CLAUDE_CONFIG_DIR: path.join(tmpHome, '.claude'),
  CLAUDE_CODE_PLUGIN_CACHE_DIR: cacheDir,
  DO_NOT_TRACK: '1',
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
};

function cli(args, timeout = 60000) {
  const res = spawnSync('node', [DIST_MAIN, ...args], {
    env,
    encoding: 'utf8',
    timeout,
    cwd: tmpHome,
  });
  return {
    status: res.status,
    stdout: res.stdout || '',
    stderr: res.stderr || '',
    out: `${res.stdout || ''}${res.stderr || ''}`,
  };
}

// --- Fixtures -----------------------------------------------------------------

// Codex-style plugin: manifest in .codex-plugin/, Codex-only keys included.
const codexPluginDir = path.join(tmpHome, 'fixtures', 'codex-plugin');
fs.mkdirSync(path.join(codexPluginDir, '.codex-plugin'), { recursive: true });
fs.mkdirSync(path.join(codexPluginDir, 'skills', 'demo-skill'), { recursive: true });
fs.writeFileSync(
  path.join(codexPluginDir, '.codex-plugin', 'plugin.json'),
  JSON.stringify(
    {
      $schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json',
      name: 'demo-codex-plugin',
      version: '1.2.3',
      description: 'Codex plugin fixture for the compat suite',
      keywords: ['codex', 'fixture'],
      skills: './skills',
      apps: './.app.json',
      interface: { displayName: 'Demo Codex Plugin', category: 'Dev' },
      extensions: { futureThing: true },
    },
    null,
    2,
  ),
);
fs.writeFileSync(
  path.join(codexPluginDir, 'skills', 'demo-skill', 'SKILL.md'),
  '---\nname: demo-skill\ndescription: Demo skill from a Codex plugin\n---\n\n# Demo\n',
);

// Claude-native plugin (regression): .claude-plugin/plugin.json
const claudePluginDir = path.join(tmpHome, 'fixtures', 'claude-plugin');
fs.mkdirSync(path.join(claudePluginDir, '.claude-plugin'), { recursive: true });
fs.mkdirSync(path.join(claudePluginDir, 'skills', 'claude-skill'), { recursive: true });
fs.writeFileSync(
  path.join(claudePluginDir, '.claude-plugin', 'plugin.json'),
  JSON.stringify(
    {
      name: 'demo-claude-plugin',
      version: '4.5.6',
      description: 'Claude plugin fixture for the compat suite',
      skills: './skills',
    },
    null,
    2,
  ),
);
fs.writeFileSync(
  path.join(claudePluginDir, 'skills', 'claude-skill', 'SKILL.md'),
  '---\nname: claude-skill\ndescription: Demo skill from a Claude plugin\n---\n\n# Demo\n',
);

// Plugin with BOTH manifests — must resolve to .claude-plugin (priority).
const bothPluginDir = path.join(tmpHome, 'fixtures', 'both-plugin');
fs.mkdirSync(path.join(bothPluginDir, '.claude-plugin'), { recursive: true });
fs.mkdirSync(path.join(bothPluginDir, '.codex-plugin'), { recursive: true });
fs.writeFileSync(
  path.join(bothPluginDir, '.claude-plugin', 'plugin.json'),
  JSON.stringify({ name: 'both-manifests-plugin', version: '1.0.0' }),
);
fs.writeFileSync(
  path.join(bothPluginDir, '.codex-plugin', 'plugin.json'),
  JSON.stringify({ name: 'both-manifests-plugin', version: '9.9.9' }),
);

// Codex marketplace: manifest at .agents/plugins/marketplace.json, entries use
// the Codex {source:'local', path} object form (Claude uses bare './path').
const codexMktDir = path.join(tmpHome, 'fixtures', 'codex-marketplace');
fs.mkdirSync(path.join(codexMktDir, '.agents', 'plugins'), { recursive: true });
fs.mkdirSync(path.join(codexMktDir, 'plugins'), { recursive: true });
fs.cpSync(codexPluginDir, path.join(codexMktDir, 'plugins', 'demo-codex-plugin'), {
  recursive: true,
});
fs.writeFileSync(
  path.join(codexMktDir, '.agents', 'plugins', 'marketplace.json'),
  JSON.stringify(
    {
      name: 'codex-test-mkt',
      interface: { displayName: 'Codex Test Marketplace' },
      plugins: [
        {
          name: 'demo-codex-plugin',
          source: { source: 'local', path: './plugins/demo-codex-plugin' },
          policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' },
          category: 'Dev',
        },
      ],
    },
    null,
    2,
  ),
);

// Claude marketplace (regression): .claude-plugin/marketplace.json + bare string source
const claudeMktDir = path.join(tmpHome, 'fixtures', 'claude-marketplace');
fs.mkdirSync(path.join(claudeMktDir, '.claude-plugin'), { recursive: true });
fs.mkdirSync(path.join(claudeMktDir, 'plugins'), { recursive: true });
fs.cpSync(claudePluginDir, path.join(claudeMktDir, 'plugins', 'demo-claude-plugin'), {
  recursive: true,
});
fs.writeFileSync(
  path.join(claudeMktDir, '.claude-plugin', 'marketplace.json'),
  JSON.stringify(
    {
      name: 'claude-test-mkt',
      owner: { name: 'Fixture Author' },
      plugins: [
        {
          name: 'demo-claude-plugin',
          source: './plugins/demo-claude-plugin',
        },
      ],
    },
    null,
    2,
  ),
);

// --- Tests --------------------------------------------------------------------

test('validate: Codex manifest discovered at .codex-plugin/plugin.json', () => {
  const res = cli(['plugin', 'validate', codexPluginDir]);
  assert.equal(res.status, 0, `validate failed: ${res.out}`);
  assert.match(res.stdout, /\.codex-plugin[/\\]plugin\.json/, `expected codex manifest path, got: ${res.out}`);
  assert.doesNotMatch(res.out, /Validation errors/i);
});

test('validate: Claude manifest wins when both Claude and Codex exist', () => {
  const res = cli(['plugin', 'validate', bothPluginDir]);
  assert.equal(res.status, 0, `validate failed: ${res.out}`);
  assert.match(res.stdout, /\.claude-plugin[/\\]plugin\.json/, `expected claude manifest path, got: ${res.out}`);
  assert.doesNotMatch(res.stdout, /\.codex-plugin/, 'must not pick the Codex manifest when Claude exists');
});

test('marketplace add: Codex marketplace (.agents/plugins/marketplace.json + local-source entries)', () => {
  const res = cli(['plugin', 'marketplace', 'add', codexMktDir]);
  assert.equal(res.status, 0, `marketplace add failed: ${res.out}`);
  const list = cli(['plugin', 'marketplace', 'list']);
  assert.equal(list.status, 0, `marketplace list failed: ${list.out}`);
  assert.match(list.stdout, /codex-test-mkt/, `codex marketplace not registered: ${list.out}`);
});

test('install: Codex plugin from Codex marketplace loads and lists', () => {
  const res = cli(['plugin', 'install', 'demo-codex-plugin@codex-test-mkt']);
  assert.equal(res.status, 0, `install failed: ${res.out}`);
  const list = cli(['plugin', 'list']);
  assert.equal(list.status, 0, `list failed: ${list.out}`);
  assert.match(list.stdout, /demo-codex-plugin/, `codex plugin not listed: ${list.out}`);
});

test('regression: Claude marketplace + plugin still install unchanged', () => {
  const add = cli(['plugin', 'marketplace', 'add', claudeMktDir]);
  assert.equal(add.status, 0, `marketplace add failed: ${add.out}`);
  const list = cli(['plugin', 'marketplace', 'list']);
  assert.match(list.stdout, /claude-test-mkt/);
  const install = cli(['plugin', 'install', 'demo-claude-plugin@claude-test-mkt']);
  assert.equal(install.status, 0, `install failed: ${install.out}`);
  const plugins = cli(['plugin', 'list']);
  assert.match(plugins.stdout, /demo-claude-plugin/);
});
