/**
 * Modular file uploads controller for the GUI composer.
 * Handles strict type/size/count validation, client-side large image prep,
 * HTTP streaming upload to /api/uploads, chip rendering, and queue/send handoff.
 */
import { DEFAULT_POLICY, classifyFileKind, validateBatch } from './validator.js';
import { prepareImageForUpload } from './imagePrep.js';
import { fetchUploadPolicy, uploadFile, deleteUploadedFile } from './api.js';
import { createChipsView } from './chips.js';
import { bindUploadInputs } from './inputs.js';

let localSeq = 1;

export function createFileUploads({ dropTarget, onChange, onOpenFile = null } = {}) {
  let policy = { ...DEFAULT_POLICY };
  let items = [];
  let errorMsg = '';
  let errorTimer = null;

  const notify = () => {
    chips.render(items);
    if (typeof onChange === 'function') onChange();
  };

  const setError = (msg) => {
    if (errorTimer) {
      clearTimeout(errorTimer);
      errorTimer = null;
    }
    errorMsg = msg || '';
    chips.renderError(errorMsg);
    if (errorMsg) {
      errorTimer = setTimeout(() => {
        errorMsg = '';
        chips.renderError('');
      }, 6500);
    }
  };

  const removeItem = (localId) => {
    const idx = items.findIndex((it) => it.localId === localId);
    if (idx < 0) return;
    const [removed] = items.splice(idx, 1);
    if (removed.abort) {
      try { removed.abort(); } catch { /* ignore */ }
    }
    if (removed.thumbUrl) {
      try { URL.revokeObjectURL(removed.thumbUrl); } catch { /* ignore */ }
    }
    if (removed.serverId) {
      void deleteUploadedFile(removed.serverId);
    }
    notify();
  };

  const chips = createChipsView({
    onRemove: removeItem,
    onDismissError: () => setError(''),
    onOpenFile,
  });

  async function processSingleFile(file) {
    const localId = `upl_${localSeq++}`;
    const kind = classifyFileKind(file, policy);
    const thumbUrl = kind === 'image' ? URL.createObjectURL(file) : '';
    const entry = {
      localId,
      name: file.name || 'upload',
      kind,
      mimeType: file.type || '',
      size: file.size,
      status: 'uploading',
      progress: 0,
      thumbUrl,
      previewUrl: '',
      serverId: '',
      error: '',
      abort: null,
    };
    items.push(entry);
    notify();

    try {
      const prepared = kind === 'image'
        ? await prepareImageForUpload(file, policy.imageTargetRawBytes || DEFAULT_POLICY.imageTargetRawBytes)
        : file;
      let lastRenderedPct = -1;
      const saved = await uploadFile(prepared, {
        onProgress: (pct) => {
          entry.progress = pct;
          if (pct === 0 || pct >= 100 || pct - lastRenderedPct >= 5) {
            lastRenderedPct = pct;
            chips.render(items);
          }
        },
        onAbortRef: (abortFn) => {
          entry.abort = abortFn;
        },
      });
      // Item may have been removed while upload was in flight
      if (!items.includes(entry)) {
        void deleteUploadedFile(saved.id);
        return;
      }
      entry.status = 'ready';
      entry.progress = 100;
      entry.serverId = saved.id;
      entry.name = saved.name;
      entry.kind = saved.kind;
      entry.mimeType = saved.mimeType;
      entry.size = saved.size;
      entry.previewUrl = saved.previewUrl;
      entry.abort = null;
      notify();
    } catch (err) {
      if (err && err.aborted) return;
      if (!items.includes(entry)) return;
      entry.status = 'error';
      entry.error = err?.message || 'Upload failed';
      entry.abort = null;
      setError(entry.error);
      notify();
    }
  }

  const addFiles = (fileList) => {
    const incoming = Array.from(fileList || []);
    if (incoming.length === 0) return;
    const activeCount = items.filter((it) => it.status !== 'error').length;
    const { accepted, errors } = validateBatch(incoming, activeCount, policy);
    if (errors.length > 0) setError(errors.join(' '));
    for (const file of accepted) {
      void processSingleFile(file);
    }
  };

  const inputs = bindUploadInputs({
    dropTarget,
    acceptAttr: policy.acceptAttr,
    onFiles: addFiles,
  });

  // Sync authoritative policy from server (non-blocking)
  void fetchUploadPolicy().then((remote) => {
    policy = remote;
    if (remote.acceptAttr) inputs.setAccept(remote.acceptAttr);
  });

  const toPublicAttachment = (it) => ({
    id: it.serverId,
    name: it.name,
    kind: it.kind,
    mimeType: it.mimeType,
    size: it.size,
    previewUrl: it.previewUrl,
  });

  return {
    chipStripEl: chips.stripEl,
    errorEl: chips.errorEl,
    fileInputEl: inputs.inputEl,
    cameraInputEl: inputs.cameraInputEl,
    openPicker: () => inputs.openPicker(),
    openCamera: () => inputs.openCamera(),
    addFiles,
    hasUploading: () => items.some((it) => it.status === 'uploading'),
    hasReady: () => items.some((it) => it.status === 'ready' && it.serverId),
    getCount: () => items.length,
    getNames: () => items.map((it) => it.name),
    canAddMore: () => items.filter((it) => it.status !== 'error').length < (policy.maxFilesPerMessage || 10),
    takeReadyAttachments() {
      const ready = items.filter((it) => it.status === 'ready' && it.serverId);
      const out = ready.map(toPublicAttachment);
      // Revoke local object URLs now that message bubble uses server previewUrl
      for (const it of items) {
        if (it.thumbUrl) {
          try { URL.revokeObjectURL(it.thumbUrl); } catch { /* ignore */ }
        }
      }
      items = [];
      setError('');
      notify();
      return out;
    },
    restoreAttachments(list) {
      if (!Array.isArray(list) || list.length === 0) return;
      for (const att of list) {
        if (!att || !att.id || items.some((x) => x.serverId === att.id)) continue;
        if (items.length >= (policy.maxFilesPerMessage || 10)) break;
        items.push({
          localId: `upl_${localSeq++}`,
          serverId: att.id,
          name: att.name,
          kind: att.kind || 'text',
          mimeType: att.mimeType || '',
          size: att.size || 0,
          status: 'ready',
          progress: 100,
          thumbUrl: '',
          previewUrl: att.previewUrl || `/api/uploads/${att.id}`,
          error: '',
          abort: null,
        });
      }
      notify();
    },
    clear({ deleteRemote = true } = {}) {
      for (const it of items) {
        if (it.abort) {
          try { it.abort(); } catch { /* ignore */ }
        }
        if (it.thumbUrl) {
          try { URL.revokeObjectURL(it.thumbUrl); } catch { /* ignore */ }
        }
        if (deleteRemote && it.serverId) {
          void deleteUploadedFile(it.serverId);
        }
      }
      items = [];
      setError('');
      notify();
    },
    destroy() {
      if (errorTimer) clearTimeout(errorTimer);
      inputs.destroy();
    },
  };
}
