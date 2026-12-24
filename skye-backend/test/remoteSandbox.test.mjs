'use strict';

/**
 * Remote sandbox unit tests (PR #102) — pure logic only.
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

// ── manifest ───────────────────────────────────────────────────────────────

test('manifest: defaults describe a bash login sandbox with sane caps', () => {
  assert.equal(DEFAULT_MANIFEST.provider, 'e2b');
  assert.equal(DEFAULT_MANIFEST.template, 'base');
  assert.deepEqual([...DEFAULT_MANIFEST.shell], ['/bin/bash', '-l', '-c']);
  assert.equal(DEFAULT_MANIFEST.idleTimeoutMs, 15 * 60 * 1000);
  assert.ok(DEFAULT_MANIFEST.maxSyncFiles > 0);
  assert.ok(DEFAULT_MANIFEST.maxSyncBytes > 0);
  assert.ok(DEFAULT_MANIFEST.maxSyncFileBytes > 0);
  assert.ok(DEFAULT_MANIFEST.maxSyncFileBytes <= DEFAULT_MANIFEST.maxSyncBytes);
});

test('manifest: getManifest honors SKYE_SANDBOX_TEMPLATE, falls back to default', () => {
  const custom = getManifest({ SKYE_SANDBOX_TEMPLATE: 'my-template' });
  assert.equal(custom.template, 'my-template');
  assert.equal(custom.provider, DEFAULT_MANIFEST.provider);
  const fallback = getManifest({});
  assert.equal(fallback.template, 'base');
  const blank = getManifest({ SKYE_SANDBOX_TEMPLATE: '   ' });
  assert.equal(blank.template, 'base');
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
