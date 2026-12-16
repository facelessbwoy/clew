/**
 * Safe Preview pane matching Screenshot_20261217-004037:
 * - Markdown (.md/.markdown): rendered via safe markdown.js
 * - HTML (.html/.htm): rendered inside sandboxed <iframe sandbox=""> (no scripts escaping)
 * - JSON (.json): pretty-printed with syntax highlighting
 * - Images (.png/.jpg/.jpeg/.webp/.gif): served from /api/workspace/download
 */
import { renderMarkdown } from '../../js/components/markdown.js';
import { highlightCode } from '../../js/components/syntax.js';
import { getDownloadUrl } from './helpers/api.js';
import { getFileExt, isImageFile } from './helpers/fileIcons.js';

export function createPreview() {
  const wrap = document.createElement('div');
  wrap.className = 'wm-preview';

  return {
    el: wrap,
    update({ path, content }) {
      wrap.innerHTML = '';
      if (!path) return;
      const ext = getFileExt(path);

      if (isImageFile(path)) {
        const imgWrap = document.createElement('div');
        imgWrap.className = 'wm-img-wrap';
        const img = document.createElement('img');
        img.src = getDownloadUrl(path, false);
        img.alt = path;
        img.className = 'wm-img';
        imgWrap.append(img);
        wrap.append(imgWrap);
        return;
      }

      if (ext === 'md' || ext === 'markdown') {
        const doc = document.createElement('div');
        doc.className = 'wm-md-preview msg-text';
        doc.innerHTML = renderMarkdown(content || '');
        wrap.append(doc);
        return;
      }

      if (ext === 'html' || ext === 'htm') {
        const frame = document.createElement('iframe');
        frame.className = 'wm-html-frame';
        frame.setAttribute('sandbox', '');
        frame.setAttribute('title', `Preview of ${path}`);
        frame.srcdoc = String(content || '');
        wrap.append(frame);
        return;
      }

      if (ext === 'json') {
        let formatted = String(content || '');
        try {
          formatted = JSON.stringify(JSON.parse(formatted), null, 2);
        } catch {}
        const pre = document.createElement('pre');
        pre.className = 'wm-json-preview';
        pre.innerHTML = `<code>${highlightCode(formatted, 'json')}</code>`;
        wrap.append(pre);
        return;
      }

      const fallback = document.createElement('div');
      fallback.className = 'wm-empty-pane';
      fallback.textContent = 'Preview is available for Markdown, HTML, JSON, and images. Switch to Source to inspect or edit.';
      wrap.append(fallback);
    },
  };
}
