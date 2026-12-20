/**
 * Connects file picker, drag-and-drop, and clipboard paste to the upload manager.
 */
export function bindUploadInputs({ dropTarget, acceptAttr, onFiles }) {
  const input = document.createElement('input');
  input.type = 'file';
  input.multiple = true;
  input.className = 'upl-file-input';
  input.accept = acceptAttr;
  input.tabIndex = -1;
  input.setAttribute('aria-hidden', 'true');

  input.addEventListener('change', () => {
    const files = Array.from(input.files || []);
    input.value = '';
    if (files.length > 0) onFiles(files);
  });

  const cameraInput = document.createElement('input');
  cameraInput.type = 'file';
  cameraInput.className = 'upl-file-input';
  cameraInput.accept = 'image/png,image/jpeg,image/webp,image/gif';
  cameraInput.setAttribute('capture', 'environment');
  cameraInput.tabIndex = -1;
  cameraInput.setAttribute('aria-hidden', 'true');
  cameraInput.addEventListener('change', () => {
    const files = Array.from(cameraInput.files || []);
    cameraInput.value = '';
    if (files.length > 0) onFiles(files);
  });

  let dragDepth = 0;

  const hasFiles = (dt) => {
    if (!dt) return false;
    if (dt.types && Array.from(dt.types).includes('Files')) return true;
    return Boolean(dt.files && dt.files.length > 0);
  };

  const onDragEnter = (e) => {
    if (!hasFiles(e.dataTransfer)) return;
    e.preventDefault();
    dragDepth += 1;
    dropTarget?.classList.add('upl-drop-active');
  };

  const onDragOver = (e) => {
    if (!hasFiles(e.dataTransfer)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  };

  const onDragLeave = (e) => {
    if (!hasFiles(e.dataTransfer)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dropTarget?.classList.remove('upl-drop-active');
  };

  const onDrop = (e) => {
    if (!hasFiles(e.dataTransfer)) return;
    e.preventDefault();
    dragDepth = 0;
    dropTarget?.classList.remove('upl-drop-active');
    const files = Array.from(e.dataTransfer?.files || []);
    if (files.length > 0) onFiles(files);
  };

  const onPaste = (e) => {
    const items = Array.from(e.clipboardData?.items || []);
    const files = [];
    for (const item of items) {
      if (item.kind === 'file') {
        const f = item.getAsFile();
        if (f) {
          // Ensure pasted clipboard screenshots get a proper extension if browser sends generic "image.png"
          files.push(f);
        }
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      onFiles(files);
    }
  };

  if (dropTarget) {
    dropTarget.addEventListener('dragenter', onDragEnter);
    dropTarget.addEventListener('dragover', onDragOver);
    dropTarget.addEventListener('dragleave', onDragLeave);
    dropTarget.addEventListener('drop', onDrop);
    dropTarget.addEventListener('paste', onPaste);
  }

  return {
    inputEl: input,
    cameraInputEl: cameraInput,
    setAccept: (val) => {
      if (typeof val === 'string' && val.trim()) input.accept = val;
    },
    openPicker: () => input.click(),
    openCamera: () => cameraInput.click(),
    destroy: () => {
      if (dropTarget) {
        dropTarget.removeEventListener('dragenter', onDragEnter);
        dropTarget.removeEventListener('dragover', onDragOver);
        dropTarget.removeEventListener('dragleave', onDragLeave);
        dropTarget.removeEventListener('drop', onDrop);
        dropTarget.removeEventListener('paste', onPaste);
      }
    },
  };
}
