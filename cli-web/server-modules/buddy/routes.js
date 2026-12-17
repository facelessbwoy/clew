/**
 * HTTP routes for /api/buddy:
 * - GET  /api/buddy          full companion state + deterministic bones/sprites/stats
 * - POST /api/buddy/pet      increment pet count + timestamp + happy quip
 * - POST /api/buddy/mute     persist companionMuted boolean
 * - POST /api/buddy/rename   persist sanitized companion.name (1..24 chars)
 * - POST /api/buddy/reroll   roll a fresh companion seed + soul and persist
 * - POST /api/buddy/seed     preview (apply: false) or adopt (apply: true) a seed
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { rollForUser, rollFromSeed, pickPetQuip } = require('./engine');

function createBuddyService({ ensureIsolatedClaudeConfig, sendJson, readJsonBody }) {
  function getConfigPath() {
    const cfgDir = ensureIsolatedClaudeConfig(null);
    return cfgDir ? path.join(cfgDir, '.claude.json') : null;
  }

  function readConfig(cfgPath) {
    if (!cfgPath) return {};
    try {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  function writeConfig(cfgPath, next) {
    if (!cfgPath) return false;
    fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
    const tmp = `${cfgPath}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, cfgPath);
    return true;
  }

  function buildPayload(cfg, seedOverride = null) {
    const userId = cfg.oauthAccount?.accountUuid || cfg.userID || 'clew-web';
    const effectiveSeed = typeof seedOverride === 'string'
      ? seedOverride
      : (typeof cfg.companionSeed === 'string' && cfg.companionSeed.trim() ? cfg.companionSeed.trim() : null);

    const rolled = effectiveSeed ? rollFromSeed(effectiveSeed) : rollForUser(userId);
    const stored = cfg.companion && typeof cfg.companion === 'object' ? cfg.companion : null;

    const companion = {
      name: (stored && typeof stored.name === 'string' && stored.name.trim()) || rolled.suggestedName,
      personality: (stored && typeof stored.personality === 'string' && stored.personality.trim()) || rolled.suggestedPersonality,
      hatchedAt: (stored && Number(stored.hatchedAt)) || Date.now(),
    };

    return {
      ok: true,
      companion,
      bones: rolled.bones,
      rarityStars: rolled.rarityStars,
      face: rolled.face,
      frames: rolled.frames,
      muted: Boolean(cfg.companionMuted),
      petCount: Number(cfg.companionPetCount || 0),
      lastPetAt: Number(cfg.companionLastPetAt || 0),
      customSeed: effectiveSeed || '',
      isPreview: false,
    };
  }

  async function handleRequest(req, res, pathname) {
    if (pathname === '/api/buddy' && req.method === 'GET') {
      const cfg = readConfig(getConfigPath());
      sendJson(res, 200, buildPayload(cfg));
      return true;
    }

    if (pathname === '/api/buddy/pet' && req.method === 'POST') {
      const cfgPath = getConfigPath();
      const cfg = readConfig(cfgPath);
      const next = {
        ...cfg,
        companionPetCount: Number(cfg.companionPetCount || 0) + 1,
        companionLastPetAt: Date.now(),
      };
      if (!next.companion) {
        const base = buildPayload(cfg);
        next.companion = base.companion;
      }
      try { writeConfig(cfgPath, next); } catch {}
      sendJson(res, 200, { ...buildPayload(next), quip: pickPetQuip() });
      return true;
    }

    if (pathname === '/api/buddy/mute' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const cfgPath = getConfigPath();
      const cfg = readConfig(cfgPath);
      const next = { ...cfg, companionMuted: Boolean(body && body.muted) };
      try { writeConfig(cfgPath, next); } catch {}
      sendJson(res, 200, buildPayload(next));
      return true;
    }

    if (pathname === '/api/buddy/rename' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const rawName = String(body?.name || '').trim().replace(/[\r\n\t]+/g, ' ').slice(0, 24);
      if (!rawName) {
        sendJson(res, 400, { ok: false, error: 'Name cannot be empty (1–24 characters).' });
        return true;
      }
      const cfgPath = getConfigPath();
      const cfg = readConfig(cfgPath);
      const base = buildPayload(cfg);
      const next = {
        ...cfg,
        companion: {
          ...base.companion,
          name: rawName,
        },
      };
      try { writeConfig(cfgPath, next); } catch {}
      sendJson(res, 200, buildPayload(next));
      return true;
    }

    if (pathname === '/api/buddy/reroll' && req.method === 'POST') {
      const cfgPath = getConfigPath();
      const cfg = readConfig(cfgPath);
      const seed = crypto.randomBytes(6).toString('hex');
      const rolled = rollFromSeed(seed);
      const next = {
        ...cfg,
        companionSeed: seed,
        companionMuted: false,
        companion: {
          name: rolled.suggestedName,
          personality: rolled.suggestedPersonality,
          hatchedAt: Date.now(),
        },
      };
      try { writeConfig(cfgPath, next); } catch {}
      sendJson(res, 200, { ...buildPayload(next), quip: `hatched! hi, i'm ${rolled.suggestedName}!` });
      return true;
    }

    if (pathname === '/api/buddy/seed' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const seed = String(body?.seed || '').trim().slice(0, 80);
      const apply = Boolean(body?.apply);
      const cfgPath = getConfigPath();
      const cfg = readConfig(cfgPath);

      if (!seed) {
        if (apply) {
          const next = { ...cfg };
          delete next.companionSeed;
          try { writeConfig(cfgPath, next); } catch {}
          sendJson(res, 200, buildPayload(next));
          return true;
        }
        sendJson(res, 200, { ...buildPayload(cfg), isPreview: true });
        return true;
      }

      const rolled = rollFromSeed(seed);
      if (!apply) {
        sendJson(res, 200, {
          ok: true,
          companion: {
            name: rolled.suggestedName,
            personality: rolled.suggestedPersonality,
            hatchedAt: Date.now(),
          },
          bones: rolled.bones,
          rarityStars: rolled.rarityStars,
          face: rolled.face,
          frames: rolled.frames,
          muted: Boolean(cfg.companionMuted),
          petCount: Number(cfg.companionPetCount || 0),
          lastPetAt: Number(cfg.companionLastPetAt || 0),
          customSeed: seed,
          isPreview: true,
        });
        return true;
      }

      const next = {
        ...cfg,
        companionSeed: seed,
        companionMuted: false,
        companion: {
          name: rolled.suggestedName,
          personality: rolled.suggestedPersonality,
          hatchedAt: Date.now(),
        },
      };
      try { writeConfig(cfgPath, next); } catch {}
      sendJson(res, 200, { ...buildPayload(next), quip: `adopted seed "${seed.slice(0, 18)}"!` });
      return true;
    }

    if (pathname.startsWith('/api/buddy')) {
      sendJson(res, 405, { ok: false, error: 'Method not allowed' });
      return true;
    }
    return false;
  }

  return { handleRequest };
}

module.exports = { createBuddyService };
