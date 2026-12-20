/**
 * Content-length counter & automatic long-text-to-file helper modeled on Manus:
 * - Tracks composer character length against TEXT_LIMIT (default 3000 chars)
 * - Generates collision-safe pasted_content.txt File objects uploaded through
 *   the existing /api/uploads pipeline (previewable in Workspace Manager)
 * - Renders the sleek inline counter + "Convert text to file" action bar
 */
export const TEXT_LIMIT = 3000;
export const NEAR_LIMIT_RATIO = 0.8;

const encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

export function countTextLength(text, limit = TEXT_LIMIT) {
  const str = String(text || '');
  const chars = str.length;
  const byteSize = encoder ? encoder.encode(str).length : chars;
  const safeLimit = Math.max(1, Number(limit) || TEXT_LIMIT);
  const ratio = chars / safeLimit;
  return {
    chars,
    byteSize,
    limit: safeLimit,
    ratio,
    nearLimit: ratio >= NEAR_LIMIT_RATIO && chars <= safeLimit,
    exceeded: chars > safeLimit,
  };
}

export function buildTextFilename(existingNames = [], prefix = 'pasted_content') {
  const used = new Set((existingNames || []).map((n) => String(n || '').toLowerCase()));
  const first = `${prefix}.txt`;
  if (!used.has(first.toLowerCase())) return first;
  for (let i = 2; i < 1000; i++) {
    const candidate = `${prefix}_${i}.txt`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  return `${prefix}_${Date.now()}.txt`;
}

export function createTextFileFromContent(text, { existingNames = [], prefix = 'pasted_content' } = {}) {
  const name = buildTextFilename(existingNames, prefix);
  return new File([String(text || '')], name, { type: 'text/plain;charset=utf-8' });
}

export function shouldAutoConvertPaste(clipboardData, currentText, { selectionStart = 0, selectionEnd = 0, limit = TEXT_LIMIT } = {}) {
  if (!clipboardData) return { convert: false, textToConvert: '', keepInput: false };
  const items = Array.from(clipboardData.items || []);
  if (items.some((it) => it && it.kind === 'file')) {
    return { convert: false, textToConvert: '', keepInput: false };
  }
  const pasted = String(clipboardData.getData('text/plain') || '');
  if (!pasted) return { convert: false, textToConvert: '', keepInput: false };

  const cur = String(currentText || '');
  const start = Math.max(0, Math.min(cur.length, Number(selectionStart) || 0));
  const end = Math.max(start, Math.min(cur.length, Number(selectionEnd) || 0));
  const combined = cur.slice(0, start) + pasted + cur.slice(end);

  if (!countTextLength(combined, limit).exceeded) {
    return { convert: false, textToConvert: '', keepInput: false };
  }

  // If the pasted chunk alone exceeds the limit, keep whatever short prompt was already typed
  if (countTextLength(pasted, limit).exceeded) {
    return { convert: true, textToConvert: pasted, keepInput: true };
  }
  return { convert: true, textToConvert: combined, keepInput: false };
}

export function createTextLimitBar({ limit = TEXT_LIMIT, onConvert }) {
  const el = document.createElement('div');
  el.className = 'upl-text-limit-bar';
  el.hidden = true;

  const countEl = document.createElement('span');
  countEl.className = 'upl-limit-count';

  const dotEl = document.createElement('span');
  dotEl.className = 'upl-limit-dot';
  dotEl.textContent = '•';
  dotEl.hidden = true;

  const convertBtn = document.createElement('button');
  convertBtn.type = 'button';
  convertBtn.className = 'upl-limit-convert-btn';
  convertBtn.textContent = 'Convert text to file';
  convertBtn.hidden = true;
  convertBtn.addEventListener('click', () => {
    if (typeof onConvert === 'function') onConvert();
  });

  const noticeEl = document.createElement('span');
  noticeEl.className = 'upl-limit-notice';
  noticeEl.hidden = true;

  el.append(countEl, dotEl, convertBtn, noticeEl);

  let noticeTimer = null;

  return {
    el,
    update(text) {
      const info = countTextLength(text, limit);
      const hasNotice = !noticeEl.hidden;
      if (!info.nearLimit && !info.exceeded) {
        countEl.hidden = true;
        dotEl.hidden = true;
        convertBtn.hidden = true;
        el.classList.remove('is-exceeded');
        el.hidden = !hasNotice;
        return info;
      }
      el.hidden = false;
      countEl.hidden = false;
      countEl.textContent = `${info.chars}/${info.limit}`;
      el.classList.toggle('is-exceeded', info.exceeded);
      dotEl.hidden = !info.exceeded;
      convertBtn.hidden = !info.exceeded;
      return info;
    },
    showNotice(msg, durationMs = 4200) {
      if (noticeTimer) clearTimeout(noticeTimer);
      noticeEl.textContent = msg;
      noticeEl.hidden = false;
      el.hidden = false;
      noticeTimer = setTimeout(() => {
        noticeEl.hidden = true;
        noticeEl.textContent = '';
        if (countEl.hidden) el.hidden = true;
      }, durationMs);
    },
  };
}
