/**
 * Codex ↔ Skye memory mappings.
 *
 * Clew/claude-code memory file  = `SKYE.md` (durable instructions/memory
 *   injected into every session — skye-backend's context loader reads it).
 * OpenAI Codex memory file     = `AGENTS.md` (repo-root instructions file
 *   Codex reads automatically; `skye-backend` /init even treats it as an
 *   equivalent source to SKYE.md).
 *
 * Both are plain Markdown instruction files — mapping is structural:
 * provenance header + section normalization, content preserved verbatim.
 */

export const MEMORY_FILE = 'SKYE.md';
export const LEGACY_MEMORY_FILE = 'CLAUDE.md';
export const CODEX_FILE = 'AGENTS.md';

/** Prompt shown in Import step 1 (mirrors claude.ai's "Import memory" flow). */
export const EXPORT_PROMPT = [
  'Export all of my stored memories and any context you have learned about me',
  'from past conversations. Preserve my words verbatim where possible, organized',
  'under clear Markdown headings.',
  '',
  'If you maintain a memory or instructions file (SKYE.md, AGENTS.md, CLAUDE.md, or',
  'similar), include its full contents. Output plain Markdown only — no code',
  'fences around the whole answer — so it can be saved directly as a memory file.',
].join('\n');

function today() {
  return new Date().toISOString().slice(0, 10);
}

function ensureH1(text, title) {
  const body = String(text || '').trim();
  if (/^#\s+/m.test(body.split('\n', 1)[0] || '')) return body;
  return `# ${title}\n\n${body}`;
}

/**
 * Codex `AGENTS.md` → claude memory (`SKYE.md` body to append).
 * Codex section conventions are kept; a provenance line records the import.
 */
export function codexToClaude(agentsText) {
  const body = String(agentsText || '').trim();
  if (!body) return '';
  let out = body;
  // Codex sometimes wraps its root instructions in an AGENTS.md H1 — keep it.
  out = `> Imported from Codex \`${CODEX_FILE}\` on ${today()}\n\n${out}`;
  return out;
}

/**
 * claude memory (`SKYE.md`) → Codex `AGENTS.md` file content.
 */
export function claudeToCodex(claudeText) {
  const raw = String(claudeText || '').trim();
  if (!raw) return '';
  const body = ensureH1(raw, 'Agent instructions');
  const header = `<!-- Exported from Skye memory (${MEMORY_FILE}) on ${today()} -->`;
  return `${header}\n\n${body}\n`;
}

/** Append imported content under a dated section (never destroys existing memory). */
export function appendToMemory(existing, incoming, { sectionTitle } = {}) {
  const cur = String(existing || '').trimEnd();
  const add = String(incoming || '').trim();
  if (!add) return cur;
  const title = sectionTitle || `Imported memory — ${today()}`;
  if (!cur) {
    return `# ${MEMORY_FILE}\n\n## ${title}\n\n${add}\n`;
  }
  return `${cur}\n\n## ${title}\n\n${add}\n`;
}
