/**
 * API client for /api/buddy endpoints.
 */
async function postJson(url, body = {}) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Buddy request failed (${res.status})`);
  return data;
}

export async function fetchBuddy() {
  const res = await fetch('/api/buddy', { cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Failed to load buddy (${res.status})`);
  return data;
}

export const petBuddy = () => postJson('/api/buddy/pet');
export const setBuddyMuted = (muted) => postJson('/api/buddy/mute', { muted: Boolean(muted) });
export const renameBuddy = (name) => postJson('/api/buddy/rename', { name });
export const rerollBuddy = () => postJson('/api/buddy/reroll');
export const previewBuddySeed = (seed, apply = false) => postJson('/api/buddy/seed', { seed, apply });
