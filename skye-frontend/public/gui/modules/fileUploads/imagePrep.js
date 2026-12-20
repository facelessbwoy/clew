/**
 * Client-side image resizer for large non-GIF photos (> 3.75 MB raw, <= 10 MB validated).
 * Keeps output <= 2000px and <= 3.75 MB raw (matching skye-backend's apiLimits.ts)
 * so Render doesn't need native `sharp` installed.
 */
const MAX_DIM = 2000;

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Image decode failed'));
    };
    img.src = url;
  });
}

function canvasToBlob(canvas, mimeType, quality) {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

function swapExt(name, newExt) {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? `${name.slice(0, dot)}${newExt}` : `${name}${newExt}`;
}

export async function prepareImageForUpload(file, targetRawBytes) {
  if (!file || !/^image\/(png|jpeg|webp)$/i.test(file.type || '')) return file;
  if (file.size <= targetRawBytes) return file;

  try {
    const img = await loadImage(file);
    const scale = Math.min(1, MAX_DIM / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    let w = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
    let h = Math.max(1, Math.round((img.naturalHeight || 1) * scale));

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;

    const attempts = [
      { mime: file.type === 'image/png' ? 'image/jpeg' : file.type, q: 0.88, ext: file.type === 'image/png' ? '.jpg' : null },
      { mime: 'image/jpeg', q: 0.78, ext: '.jpg' },
      { mime: 'image/jpeg', q: 0.62, ext: '.jpg' },
    ];

    for (const step of attempts) {
      canvas.width = w;
      canvas.height = h;
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      const blob = await canvasToBlob(canvas, step.mime, step.q);
      if (blob && blob.size <= targetRawBytes && blob.size > 0) {
        const outName = step.ext ? swapExt(file.name, step.ext) : file.name;
        return new File([blob], outName, { type: step.mime, lastModified: file.lastModified });
      }
      w = Math.max(1, Math.round(w * 0.8));
      h = Math.max(1, Math.round(h * 0.8));
    }
  } catch {
    // Fall back to uploading original (<= 10 MB); server still passes @path to skye-backend.
  }
  return file;
}
