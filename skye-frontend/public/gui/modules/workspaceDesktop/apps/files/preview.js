/**
 * Safe Preview pane:
 * - Images (.png/.jpg/.jpeg/.webp/.gif): helpers/imagePreview.js (zoom + dims)
 * - PDFs (.pdf): helpers/pdfPreview.js (in-app pdfjs-dist <canvas> renderer on mobile & desktop)
 * - Jupyter Notebooks (.ipynb): helpers/notebookPreview.js (full cells + outputs view)
 * - Office/ebook/archive files (.docx/.xlsx/.pptx/.epub/.odt/.ods/.odp/.zip): helpers/documentCard.js
 * - Markdown (.md/.markdown): rendered via safe markdown.js
 * - HTML (.html/.htm): rendered inside sandboxed <iframe sandbox="">
 * - JSON (.json): pretty-printed with syntax highlighting
 */
import { renderMarkdown } from '../../../../js/components/markdown.js';
import { highlightCode } from '../../../../js/components/syntax.js';
import { getDownloadUrl } from '../../services/api.js';
import { createDocumentCard } from './previews/documentCard.js';
import { getFileExt, isDocumentOrArchiveFile, isImageFile, isNotebookFile, isPdfFile } from '../../services/fileIcons.js';
import { createImagePreview } from './previews/imagePreview.js';
import { createNotebookPreview } from './previews/notebookPreview.js';
import { createPdfPreview } from './previews/pdfPreview.js';

export function createPreview() {
  const wrap = document.createElement('div');
  wrap.className = 'wm-preview';

  return {
    el: wrap,
    update({ path, content, displayName = '', previewUrl = '', uploadKind = '', size = 0 }) {
      wrap.innerHTML = '';
      if (!path) return;
      const effectiveName = displayName || path.split('/').pop() || path;
      const ext = getFileExt(effectiveName);
      const mediaSrc = previewUrl || getDownloadUrl(path, false);
      const mediaDl = previewUrl || getDownloadUrl(path, true);

      if (uploadKind === 'image' || isImageFile(effectiveName)) {
        wrap.append(createImagePreview({ src: mediaSrc, name: effectiveName, size }));
        return;
      }

      if (uploadKind === 'pdf' || isPdfFile(effectiveName)) {
        wrap.append(createPdfPreview({ src: mediaSrc, downloadSrc: mediaDl, name: effectiveName, size }));
        return;
      }

      if (uploadKind === 'document' || uploadKind === 'archive' || isDocumentOrArchiveFile(effectiveName)) {
        wrap.append(createDocumentCard({
          name: effectiveName,
          size,
          downloadSrc: mediaDl,
          kind: uploadKind === 'archive' || ext === 'zip' ? 'archive' : 'document',
        }));
        return;
      }

      if (uploadKind === 'notebook' || isNotebookFile(effectiveName)) {
        wrap.append(createNotebookPreview({ content, name: effectiveName, size, downloadSrc: mediaDl }));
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
        frame.setAttribute('title', `Preview of ${effectiveName}`);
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
      fallback.textContent = 'Preview is available for Markdown, HTML, JSON, Notebooks (.ipynb), PDF, and images. Switch to Source to inspect or edit.';
      wrap.append(fallback);
    },
  };
}
