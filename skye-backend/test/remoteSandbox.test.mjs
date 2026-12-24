'use strict';

/**
 * Remote sandbox unit tests (PRs #102–#106) — pure logic only.
 *
 * Covers manifest shape, network policy resolution + host matching,
 * package spec parsing/command building, and the enable predicate.
 * No network calls, no sandbox creation (the real E2B provider is
 * exercised only when a key is configured).
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_MANIFEST,
  getManifest,
} from '../src/remoteSandbox/manifest.ts';
import {
  DEFAULT_ALLOWED_HOSTS,
  buildEgressPolicy,
  isHostAllowed,
  resolveNetworkPolicy,
} from '../src/remoteSandbox/networkAllowedHosts.ts';
import {
  BASE_EXPECTED_TOOLS,
  buildInstallCommand,
  packagesFromEnv,
  parsePackageSpecs,
} from '../src/remoteSandbox/preInstalledPackages.ts';
import { isRemoteSandboxEnabled } from '../src/remoteSandbox/provider.ts';
import {
  SandboxIsolationError,
  isSandboxWorkspacePath,
  resolveSandboxPath,
} from '../src/remoteSandbox/pathPolicy.ts';
import {
  buildPdfinfoCommand,
  buildPdftoppmCommand,
  parsePdfInfoPages,
  shq,
} from '../src/remoteSandbox/shellCmd.ts';
import {
  DATA_TEMPLATE_DOCKERFILE,
  DATA_TEMPLATE_NAME,
  DATA_TEMPLATE_REQUIRED_PACKAGES,
} from '../src/remoteSandbox/templateSpec.ts';

// ── manifest ───────────────────────────────────────────────────────────────

test('manifest: defaults describe a bash login sandbox with sane caps', () => {
  assert.equal(DEFAULT_MANIFEST.provider, 'e2b');
  assert.equal(DEFAULT_MANIFEST.template, 'skye-data');
  assert.deepEqual([...DEFAULT_MANIFEST.shell], ['/bin/bash', '-l', '-c']);
  assert.equal(DEFAULT_MANIFEST.idleTimeoutMs, 15 * 60 * 1000);
  // Blank box: fixed workspace + upload caps (no project sync at all).
  assert.equal(DEFAULT_MANIFEST.workspaceRoot, '/home/user/skye');
  assert.ok(DEFAULT_MANIFEST.maxUploadFiles > 0);
  assert.ok(DEFAULT_MANIFEST.maxUploadBytes > 0);
  assert.ok(/blank[- ]box/i.test(DEFAULT_MANIFEST.description));
  assert.equal(DEFAULT_MANIFEST.shell[0], '/bin/bash');
});

test('manifest: getManifest honors SKYE_SANDBOX_TEMPLATE, falls back to default', () => {
  const custom = getManifest({ SKYE_SANDBOX_TEMPLATE: 'my-template' });
  assert.equal(custom.template, 'my-template');
  assert.equal(custom.provider, DEFAULT_MANIFEST.provider);
  const fallback = getManifest({});
  assert.equal(fallback.template, 'skye-data');
  const blank = getManifest({ SKYE_SANDBOX_TEMPLATE: '   ' });
  assert.equal(blank.template, 'skye-data');
});

// ── network policy ─────────────────────────────────────────────────────────

test('network: default policy is an allowlist of curated hosts', () => {
  const policy = resolveNetworkPolicy({});
  assert.equal(policy.mode, 'allowlist');
  assert.equal(policy.hosts, DEFAULT_ALLOWED_HOSTS);
  assert.ok(DEFAULT_ALLOWED_HOSTS.includes('registry.npmjs.org'));
  assert.ok(DEFAULT_ALLOWED_HOSTS.includes('files.pythonhosted.org'));
  assert.ok(DEFAULT_ALLOWED_HOSTS.includes('github.com'));
  assert.ok(DEFAULT_ALLOWED_HOSTS.includes('127.0.0.1'));
});

test('network: SKYE_SANDBOX_NETWORK=open disables the allowlist', () => {
  const policy = resolveNetworkPolicy({ SKYE_SANDBOX_NETWORK: 'open' });
  assert.equal(policy.mode, 'open');
  assert.equal(buildEgressPolicy({ SKYE_SANDBOX_NETWORK: 'open' }), undefined);
});

test('network: SKYE_SANDBOX_ALLOWED_HOSTS replaces the default list', () => {
  const policy = resolveNetworkPolicy({
    SKYE_SANDBOX_ALLOWED_HOSTS: 'Example.COM, *.corp.io ,',
  });
  assert.equal(policy.mode, 'allowlist');
  assert.deepEqual([...policy.hosts], ['example.com', '*.corp.io']);
  const egress = buildEgressPolicy({
    SKYE_SANDBOX_ALLOWED_HOSTS: 'example.com',
  });
  assert.deepEqual(egress.allowOut, ['example.com']);
  // API requires an explicit deny-all next to allowOut — and only the CIDR
  // form is accepted (the 'ALL_TRAFFIC' literal in the error message is
  // rejected; verified against the live API).
  assert.deepEqual(egress.denyOut, ['0.0.0.0/0']);
  // default policy carries the same deny-all
  const def = buildEgressPolicy({});
  assert.deepEqual(def.denyOut, ['0.0.0.0/0']);
  assert.ok(def.allowOut.includes('registry.npmjs.org'));
});

test('network: isHostAllowed matches exact, wildcard and rejects others', () => {
  const hosts = ['registry.npmjs.org', '*.example.com', '::1'];
  assert.ok(isHostAllowed('registry.npmjs.org', hosts));
  assert.ok(isHostAllowed('Registry.NPMJS.org', hosts)); // case-insensitive
  assert.ok(isHostAllowed('example.com', hosts)); // wildcard apex
  assert.ok(isHostAllowed('sub.example.com', hosts)); // wildcard subdomain
  assert.ok(isHostAllowed('deep.sub.example.com', hosts));
  assert.ok(isHostAllowed('::1', hosts));
  assert.ok(!isHostAllowed('evil.com', hosts));
  assert.ok(!isHostAllowed('notexample.com', hosts)); // suffix trap
  assert.ok(!isHostAllowed('example.com.evil.io', hosts));
  assert.ok(!isHostAllowed('', hosts));
  // default list behavior
  assert.ok(isHostAllowed('pypi.org'));
  assert.ok(!isHostAllowed('malware.example'));
});

// ── packages ───────────────────────────────────────────────────────────────

test('packages: parsePackageSpecs handles prefixes, defaults and junk', () => {
  assert.deepEqual(parsePackageSpecs(undefined), []);
  assert.deepEqual(parsePackageSpecs('  '), []);
  assert.deepEqual(parsePackageSpecs('numpy'), [{ manager: 'pip', name: 'numpy' }]);
  assert.deepEqual(parsePackageSpecs('pip:numpy, npm:typescript , apt:jq'), [
    { manager: 'pip', name: 'numpy' },
    { manager: 'npm', name: 'typescript' },
    { manager: 'apt', name: 'jq' },
  ]);
  // unknown manager → whole entry treated as pip package name
  assert.deepEqual(parsePackageSpecs('weird:name'), [
    { manager: 'pip', name: 'weird:name' },
  ]);
  // empty name after colon is dropped
  assert.deepEqual(parsePackageSpecs('pip:'), []);
});

test('packages: buildInstallCommand is idempotent and manager-specific', () => {
  const pip = buildInstallCommand({ manager: 'pip', name: 'numpy' });
  assert.ok(pip.includes('pip show numpy'));
  assert.ok(pip.includes('pip install numpy'));
  const npm = buildInstallCommand({ manager: 'npm', name: 'typescript' });
  assert.ok(npm.includes('npm ls -g'));
  assert.ok(npm.includes('npm install -g typescript'));
  const apt = buildInstallCommand({ manager: 'apt', name: 'jq' });
  assert.ok(apt.includes('command -v jq'));
  assert.ok(apt.includes('apt-get install -y -qq jq'));
  // shell metacharacters are stripped from package names
  const safe = buildInstallCommand({ manager: 'pip', name: 'x; rm -rf /' });
  assert.ok(!safe.includes(';'));
});

test('packages: packagesFromEnv reads SKYE_SANDBOX_PACKAGES', () => {
  assert.deepEqual(
    packagesFromEnv({ SKYE_SANDBOX_PACKAGES: 'pip:black' }),
    [{ manager: 'pip', name: 'black' }],
  );
  assert.deepEqual(packagesFromEnv({}), []);
  assert.ok(BASE_EXPECTED_TOOLS.includes('bash'));
  assert.ok(BASE_EXPECTED_TOOLS.includes('node'));
});

// ── enable predicate ───────────────────────────────────────────────────────

test('provider: remote layer is enabled only with a key (or forced)', () => {
  // no key → host execution
  assert.equal(isRemoteSandboxEnabled({}), false);
  assert.equal(isRemoteSandboxEnabled({ E2B_API_KEY: '   ' }), false);
  // key present → remote
  assert.equal(isRemoteSandboxEnabled({ E2B_API_KEY: 'sk-abc' }), true);
  // explicit off wins over key
  assert.equal(
    isRemoteSandboxEnabled({ E2B_API_KEY: 'sk-abc', SKYE_REMOTE_SANDBOX: 'off' }),
    false,
  );
  assert.equal(
    isRemoteSandboxEnabled({ SKYE_REMOTE_SANDBOX: '0' }),
    false,
  );
  assert.equal(
    isRemoteSandboxEnabled({ SKYE_REMOTE_SANDBOX: 'false' }),
    false,
  );
  // forced on without key (fails loudly at create time, never silently local)
  assert.equal(isRemoteSandboxEnabled({ SKYE_REMOTE_SANDBOX: 'on' }), true);
  assert.equal(isRemoteSandboxEnabled({ SKYE_REMOTE_SANDBOX: '1' }), true);
  // case-insensitive flag
  assert.equal(
    isRemoteSandboxEnabled({ E2B_API_KEY: 'k', SKYE_REMOTE_SANDBOX: 'OFF' }),
    false,
  );
});

// ── blank-box path policy (PR #106) ────────────────────────────────────────

const POLICY = {
  toolCwd: '/home/user/skye',
  workspaceRoot: '/home/user/skye',
  uploadRoot: '/tmp/skye-uploads',
};

test('pathPolicy: relative paths resolve against the sandbox cwd', () => {
  assert.equal(
    resolveSandboxPath('reports/a.pdf', POLICY),
    '/home/user/skye/reports/a.pdf',
  );
  assert.equal(resolveSandboxPath('./x.md', POLICY), '/home/user/skye/x.md');
  assert.equal(resolveSandboxPath('..', POLICY), '/home/user');
});

test('pathPolicy: workspace absolute paths are allowed', () => {
  assert.equal(
    resolveSandboxPath('/home/user/skye/deep/f.txt', POLICY),
    '/home/user/skye/deep/f.txt',
  );
  assert.ok(isSandboxWorkspacePath('/home/user/skye', POLICY.workspaceRoot));
  assert.ok(!isSandboxWorkspacePath('/etc', POLICY.workspaceRoot));
});

test('pathPolicy: upload zone keeps the prompt path identical in the box', () => {
  // PR #108: uploads are pushed to their host absolute path inside the
  // sandbox, so bash and the file tools agree on `@<absPath>` references.
  assert.equal(
    resolveSandboxPath('/tmp/skye-uploads/report.pdf', POLICY),
    '/tmp/skye-uploads/report.pdf',
  );
  assert.ok(
    isSandboxWorkspacePath('/tmp/skye-uploads/x.pdf', POLICY.workspaceRoot, POLICY.uploadRoot),
  );
  assert.ok(
    !isSandboxWorkspacePath('/tmp/skye-uploads/x.pdf', POLICY.workspaceRoot),
    'workspace-only checks exclude the upload zone',
  );
});

test('pathPolicy: host/project paths throw SandboxIsolationError', () => {
  assert.throws(
    () => resolveSandboxPath('/home/user/clew/package.json', POLICY),
    SandboxIsolationError,
  );
  assert.throws(
    () => resolveSandboxPath('/etc/passwd', POLICY),
    SandboxIsolationError,
  );
});

test('pathPolicy: tilde expands to the sandbox cwd (tool home = workspace)', () => {
  assert.equal(
    resolveSandboxPath('~/notes.md', POLICY),
    '/home/user/skye/notes.md',
  );
  assert.equal(resolveSandboxPath('~', POLICY), '/home/user/skye');
});

// ── data template (PR #106) ────────────────────────────────────────────────

test('templateSpec: default name + docker base are stable', () => {
  assert.equal(DATA_TEMPLATE_NAME, 'skye-data');
  assert.ok(DATA_TEMPLATE_DOCKERFILE.includes('FROM python:3.11-slim'));
  assert.ok(DATA_TEMPLATE_DOCKERFILE.includes('WORKDIR /home/user/skye'));
});

test('templateSpec: apt packages exist on current Debian (trixie)', () => {
  // The transitional libgdk-pixbuf2.0-0 was dropped in trixie — installing
  // it made the e2b build fail with apt exit status 100 (PR #107).
  assert.ok(!DATA_TEMPLATE_DOCKERFILE.includes('libgdk-pixbuf2.0-0'));
  assert.ok(DATA_TEMPLATE_DOCKERFILE.includes('libgdk-pixbuf-2.0-0'));
  assert.ok(DATA_TEMPLATE_DOCKERFILE.includes('apt-get update && apt-get install'));
});

test('templateSpec: every required data package is in the Dockerfile', () => {
  for (const pkg of DATA_TEMPLATE_REQUIRED_PACKAGES) {
    assert.ok(
      DATA_TEMPLATE_DOCKERFILE.includes(pkg),
      `Dockerfile missing required package: ${pkg}`,
    );
  }
  // OCR + PDF extraction tools are hard requirements of the data stack.
  assert.ok(DATA_TEMPLATE_DOCKERFILE.includes('tesseract-ocr'));
  assert.ok(DATA_TEMPLATE_DOCKERFILE.includes('poppler-utils'));
  assert.ok(DATA_TEMPLATE_DOCKERFILE.includes('pymupdf'));
});

// ── shell command builders (PR #108) ───────────────────────────────────────

test('shellCmd: pdftoppm/pdfinfo builders quote paths and keep flags', () => {
  assert.equal(buildPdfinfoCommand('/a/b c.pdf'), "pdfinfo '/a/b c.pdf'");
  assert.equal(
    buildPdftoppmCommand('/x/y.pdf', '/tmp/d/page'),
    'pdftoppm -jpeg -r 100 /x/y.pdf /tmp/d/page',
  );
  assert.equal(
    buildPdftoppmCommand('/x/y.pdf', '/tmp/d/page', { firstPage: 2, lastPage: 5 }),
    'pdftoppm -jpeg -r 100 -f 2 -l 5 /x/y.pdf /tmp/d/page',
  );
  assert.equal(shq("it's"), "'it'\\''s'");
});

test('shellCmd: parsePdfInfoPages reads Pages and tolerates junk', () => {
  assert.equal(parsePdfInfoPages('Title: x\nPages: 42\n'), 42);
  assert.equal(parsePdfInfoPages('nope'), null);
  assert.equal(parsePdfInfoPages('Pages: abc'), null);
});
