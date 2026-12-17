/* Compress a picture before it leaves the device, as the brief asks.
   Longest side is capped and it goes out as JPEG. If the browser cannot do it
   (no canvas, no image decoding), the original file is used rather than
   failing the upload. */
export async function compressImage(file, { max = 1600, quality = 0.82 } = {}) {
  if (!file || !/^image\//.test(file.type)) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    const w = Math.round(bitmap.width * scale);
    const h = Math.round(bitmap.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0, w, h);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (!blob) return file;
    return blob.size < file.size ? blob : file;
  } catch (e) {
    return file;
  }
}

/* An avatar is a disc, so it is stored as a square already framed the way the
   disc will show it, taken from the upper part of a tall photo where a face
   usually is. Nothing is left for the browser to crop at display time. */
export async function avatarSquare(file, { size = 512, bias = 0.12 } = {}) {
  try {
    const bitmap = await createImageBitmap(file);
    const side = Math.min(bitmap.width, bitmap.height);
    const top = Math.max(0, Math.round((bitmap.height - side) * bias));
    const left = Math.round((bitmap.width - side) / 2);
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, left, top, side, side, 0, 0, size, size);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
    return blob || file;
  } catch (e) {
    return file;
  }
}

export function pickFile({ accept = 'image/*', multiple = false } = {}) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    document.body.appendChild(input);
    input.addEventListener('change', () => {
      const file = input.files && input.files[0];
      input.remove();
      resolve(file || null);
    });
    input.addEventListener('cancel', () => {
      input.remove();
      resolve(null);
    });
    input.click();
  });
}

export function stamp() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}
