/**
 * Memory dialog — claude.ai "Import memory" flow, extended with Export and
 * the Codex `AGENTS.md` ↔ `SKYE.md` mapping (memory/codex.js).
 *
 *  Import tab (exact screenshot flow):
 *    ① copy the export prompt into another assistant
 *    ② paste its answer → appended to SKYE.md (never overwrites)
 *    ③ one-tap "Import AGENTS.md" — reads Codex's memory file from the
 *       workspace, maps it and appends it to SKYE.md
 *  Export tab:
 *    ① current SKYE.md preview + "Copy memory" / "Copy export prompt"
 *    ② Codex hand-off: "Copy as AGENTS.md" / "Save AGENTS.md" to workspace
 *
 * All file IO goes through the existing workspace API (`/api/workspace/read`,
 * `/api/workspace/save`) — no reloads, dialog updates in place.
 */
import { ICONS } from '../../js/components/icons.js';
import {
  CODEX_FILE,
  EXPORT_PROMPT,
  LEGACY_MEMORY_FILE,
  MEMORY_FILE,
  appendToMemory,
  claudeToCodex,
  codexToClaude,
} from './codex.js';

async function readWorkspace(relPath) {
  try {
    const res = await fetch(`/api/workspace/read?path=${encodeURIComponent(relPath)}`);
    const data = await res.json();
    if (res.ok && data && typeof data.content === 'string') return data.content;
    return '';
  } catch {
    return '';
  }
}

// Primary memory file is SKYE.md; fall back to legacy CLAUDE.md on reads.
async function readMemoryFile() {
  const primary = await readWorkspace(MEMORY_FILE);
  if (primary) return primary;
  return readWorkspace(LEGACY_MEMORY_FILE);
}

async function writeWorkspace(relPath, content) {
  try {
    const res = await fetch('/api/workspace/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: relPath, content }),
    });
    const data = await res.json();
    return Boolean(res.ok && data && data.path);
  } catch {
    return false;
  }
}

async function copyText(text) {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to execCommand
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = typeof document.execCommand === 'function' && document.execCommand('copy');
    ta.remove();
    return Boolean(ok);
  } catch {
    return false;
  }
}

export function mountMemoryDialog(root) {
  let open = false;

  function close() {
    open = false;
    root.hidden = true;
    root.innerHTML = '';
  }

  document.addEventListener('keydown', (e) => {
    if (!open || e.key !== 'Escape') return;
    if (document.querySelector('.cselect.is-open')) return;
    close();
  });

  function setOpen(next) {
    open = Boolean(next);
    root.hidden = !open;
    if (open) render();
    else root.innerHTML = '';
  }

  function render() {
    root.innerHTML = '';
    let memoryCache = null; // null = not loaded yet

    const dialog = document.createElement('div');
    dialog.className = 'settings-dialog mem-dialog';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-label', 'Memory');

    /* ----- header ----- */
    const head = document.createElement('div');
    head.className = 'settings-head';
    const backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.className = 'hdr-icon-btn settings-nav';
    backBtn.innerHTML = ICONS.chevRight;
    backBtn.setAttribute('aria-label', 'Close memory');
    backBtn.addEventListener('click', close);
    const title = document.createElement('h2');
    title.className = 'settings-title';
    title.textContent = 'Memory';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'hdr-icon-btn';
    closeBtn.innerHTML = ICONS.close;
    closeBtn.setAttribute('aria-label', 'Close memory');
    closeBtn.addEventListener('click', close);
    head.append(backBtn, title, closeBtn);

    const body = document.createElement('div');
    body.className = 'settings-body';

    const status = document.createElement('div');
    status.className = 'settings-status';
    function setStatus(kind, text) {
      status.className = `settings-status${kind ? ` ${kind}` : ''}`;
      status.textContent = text || '';
    }

    /* ----- tabs ----- */
    const tabs = document.createElement('div');
    tabs.className = 'mem-tabs';
    const importPane = document.createElement('div');
    const exportPane = document.createElement('div');
    const tabDefs = [
      { id: 'import', label: 'Import', pane: importPane },
      { id: 'export', label: 'Export', pane: exportPane },
    ];
    const tabBtns = tabDefs.map((t) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `mem-tab${t.id === 'import' ? ' active' : ''}`;
      b.textContent = t.label;
      b.addEventListener('click', () => {
        tabDefs.forEach((def, i) => {
          const active = def.id === t.id;
          tabBtns[i].classList.toggle('active', active);
          def.pane.hidden = !active;
        });
        if (t.id === 'export') void loadExportPreview();
      });
      tabs.append(b);
      return b;
    });
    importPane.hidden = false;
    exportPane.hidden = true;

    /* ----- shared builders ----- */
    function step(num, text) {
      const h = document.createElement('div');
      h.className = 'mem-step-head';
      const n = document.createElement('span');
      n.className = 'mem-step-num';
      n.textContent = String(num);
      const t = document.createElement('span');
      t.className = 'mem-step-text';
      t.textContent = text;
      h.append(n, t);
      return h;
    }

    /* ================= IMPORT PANE ================= */
    const imp1 = document.createElement('div');
    imp1.className = 'mem-step';
    imp1.append(step(1, 'Copy this prompt into a chat with your other AI provider'));
    const promptBox = document.createElement('div');
    promptBox.className = 'mem-prompt';
    promptBox.textContent = EXPORT_PROMPT;
    const promptRow = document.createElement('div');
    promptRow.className = 'mem-row-end';
    const copyPromptBtn = document.createElement('button');
    copyPromptBtn.type = 'button';
    copyPromptBtn.className = 'btn-flat';
    copyPromptBtn.textContent = '⧉ Copy prompt';
    copyPromptBtn.addEventListener('click', async () => {
      const ok = await copyText(EXPORT_PROMPT);
      setStatus(ok ? 'ok' : 'err', ok ? 'Prompt copied — paste it into your other assistant.' : 'Copy failed — select the prompt text manually.');
    });
    promptRow.append(copyPromptBtn);
    imp1.append(promptBox, promptRow);

    const imp2 = document.createElement('div');
    imp2.className = 'mem-step';
    imp2.append(step(2, 'Paste results below to add to this workspace’s memory'));
    const paste = document.createElement('textarea');
    paste.className = 'mem-paste';
    paste.placeholder = 'Paste your memory details here';
    paste.addEventListener('input', () => { addBtn.disabled = !paste.value.trim(); });
    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'btn-flat primary mem-action';
    addBtn.textContent = 'Add to memory';
    addBtn.disabled = true;
    addBtn.addEventListener('click', async () => {
      const incoming = paste.value.trim();
      if (!incoming) return;
      addBtn.disabled = true;
      setStatus('', 'Adding to memory…');
      const existing = await readMemoryFile();
      const next = appendToMemory(existing, incoming, {
        sectionTitle: `Imported memory — ${new Date().toISOString().slice(0, 10)}`,
      });
      const ok = await writeWorkspace(MEMORY_FILE, next);
      if (ok) {
        paste.value = '';
        memoryCache = next;
        setStatus('ok', `Added to ${MEMORY_FILE}.`);
      } else {
        addBtn.disabled = false;
        setStatus('err', `Could not write ${MEMORY_FILE} — check server logs.`);
      }
    });
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn-flat mem-action';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.addEventListener('click', close);
    imp2.append(paste, addBtn, cancelBtn);

    const imp3 = document.createElement('div');
    imp3.className = 'mem-step';
    imp3.append(step(3, `Import directly from Codex — reads ${CODEX_FILE} in this workspace and maps it into ${MEMORY_FILE}`));
    const codexRow = document.createElement('div');
    codexRow.className = 'mem-row-end';
    const codexBtn = document.createElement('button');
    codexBtn.type = 'button';
    codexBtn.className = 'btn-flat';
    codexBtn.textContent = `Import ${CODEX_FILE}`;
    codexBtn.addEventListener('click', async () => {
      codexBtn.disabled = true;
      setStatus('', `Reading ${CODEX_FILE}…`);
      const agents = (await readWorkspace(CODEX_FILE)).trim();
      if (!agents) {
        codexBtn.disabled = false;
        setStatus('err', `No ${CODEX_FILE} found in this workspace.`);
        return;
      }
      const existing = await readMemoryFile();
      const mapped = codexToClaude(agents);
      const next = appendToMemory(existing, mapped, {
        sectionTitle: `Imported from Codex ${CODEX_FILE}`,
      });
      const ok = await writeWorkspace(MEMORY_FILE, next);
      codexBtn.disabled = false;
      if (ok) {
        memoryCache = next;
        setStatus('ok', `${CODEX_FILE} mapped into ${MEMORY_FILE}.`);
      } else {
        setStatus('err', `Could not write ${MEMORY_FILE}.`);
      }
    });
    codexRow.append(codexBtn);
    imp3.append(codexRow);

    importPane.className = 'mem-pane';
    importPane.append(imp1, imp2, imp3);

    /* ================= EXPORT PANE ================= */
    const exp1 = document.createElement('div');
    exp1.className = 'mem-step';
    exp1.append(step(1, `Current memory (${MEMORY_FILE}) — copy it into any assistant`));
    const preview = document.createElement('pre');
    preview.className = 'mem-preview';
    preview.textContent = 'Loading…';
    const expRow1 = document.createElement('div');
    expRow1.className = 'mem-btn-row';
    const copyMemBtn = document.createElement('button');
    copyMemBtn.type = 'button';
    copyMemBtn.className = 'btn-flat primary';
    copyMemBtn.textContent = 'Copy memory';
    copyMemBtn.addEventListener('click', async () => {
      const text = memoryCache != null ? memoryCache : await readMemoryFile();
      if (!text.trim()) {
        setStatus('err', 'Memory is empty — import something first.');
        return;
      }
      const ok = await copyText(text);
      setStatus(ok ? 'ok' : 'err', ok ? 'Memory copied.' : 'Copy failed — select the text manually.');
    });
    const copyPrompt2 = document.createElement('button');
    copyPrompt2.type = 'button';
    copyPrompt2.className = 'btn-flat';
    copyPrompt2.textContent = 'Copy export prompt';
    copyPrompt2.addEventListener('click', async () => {
      const ok = await copyText(EXPORT_PROMPT);
      setStatus(ok ? 'ok' : 'err', ok ? 'Export prompt copied.' : 'Copy failed.');
    });
    expRow1.append(copyMemBtn, copyPrompt2);
    exp1.append(preview, expRow1);

    const exp2 = document.createElement('div');
    exp2.className = 'mem-step';
    exp2.append(step(2, `Hand off to Codex — maps this memory into ${CODEX_FILE}`));
    const expRow2 = document.createElement('div');
    expRow2.className = 'mem-btn-row';
    const copyAgentsBtn = document.createElement('button');
    copyAgentsBtn.type = 'button';
    copyAgentsBtn.className = 'btn-flat';
    copyAgentsBtn.textContent = `Copy as ${CODEX_FILE}`;
    copyAgentsBtn.addEventListener('click', async () => {
      const text = memoryCache != null ? memoryCache : await readMemoryFile();
      if (!text.trim()) {
        setStatus('err', 'Memory is empty — nothing to export.');
        return;
      }
      const ok = await copyText(claudeToCodex(text));
      setStatus(ok ? 'ok' : 'err', ok ? `${CODEX_FILE} content copied (mapped from ${MEMORY_FILE}).` : 'Copy failed.');
    });
    const saveAgentsBtn = document.createElement('button');
    saveAgentsBtn.type = 'button';
    saveAgentsBtn.className = 'btn-flat';
    saveAgentsBtn.textContent = `Save ${CODEX_FILE}`;
    saveAgentsBtn.addEventListener('click', async () => {
      const text = memoryCache != null ? memoryCache : await readMemoryFile();
      if (!text.trim()) {
        setStatus('err', 'Memory is empty — nothing to export.');
        return;
      }
      saveAgentsBtn.disabled = true;
      const ok = await writeWorkspace(CODEX_FILE, claudeToCodex(text));
      saveAgentsBtn.disabled = false;
      setStatus(ok ? 'ok' : 'err', ok ? `${CODEX_FILE} saved to the workspace for Codex.` : `Could not save ${CODEX_FILE}.`);
    });
    expRow2.append(copyAgentsBtn, saveAgentsBtn);
    exp2.append(expRow2);

    exportPane.className = 'mem-pane';
    exportPane.append(exp1, exp2);

    async function loadExportPreview() {
      if (memoryCache == null) memoryCache = await readMemoryFile();
      const text = memoryCache.trim();
      preview.textContent = text
        ? (text.length > 4000 ? `${text.slice(0, 4000)}\n…` : text)
        : `No memory yet — use the Import tab (or Codex ${CODEX_FILE}) to create ${MEMORY_FILE}.`;
    }
    void loadExportPreview();

    body.append(tabs, importPane, exportPane, status);
    dialog.append(head, body);
    root.append(dialog);
  }

  root.addEventListener('click', (e) => {
    if (e.target === root) close();
  });

  return { setOpen };
}
