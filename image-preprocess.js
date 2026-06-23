const MAX_EDGE = 1568;
const INITIAL_QUALITY = 0.8;
const MAX_BYTES = 5 * 1024 * 1024;

/**
 * Load a Blob/File as an HTMLImageElement.
 * @param {Blob} blob
 * @returns {Promise<HTMLImageElement>}
 */
function loadImage(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Failed to load image"));
    };
    img.src = url;
  });
}

/**
 * Resize so longest edge <= maxEdge, preserving aspect ratio.
 * @param {HTMLImageElement | HTMLCanvasElement} source
 * @param {number} maxEdge
 * @returns {HTMLCanvasElement}
 */
function resizeToMaxEdge(source, maxEdge) {
  const width = source.width;
  const height = source.height;
  const longest = Math.max(width, height);
  const scale = longest > maxEdge ? maxEdge / longest : 1;
  const w = Math.round(width * scale);
  const h = Math.round(height * scale);

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(source, 0, 0, w, h);
  return canvas;
}

/**
 * Encode canvas as JPEG blob, reducing quality until under maxBytes.
 * @param {HTMLCanvasElement} canvas
 * @param {number} initialQuality
 * @param {number} maxBytes
 * @returns {Promise<Blob>}
 */
function encodeJpegUnderLimit(canvas, initialQuality, maxBytes) {
  return new Promise((resolve, reject) => {
    let quality = initialQuality;

    const attempt = () => {
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error("Failed to encode JPEG"));
            return;
          }
          if (blob.size <= maxBytes || quality <= 0.3) {
            resolve(blob);
            return;
          }
          quality -= 0.1;
          attempt();
        },
        "image/jpeg",
        quality
      );
    };

    attempt();
  });
}

/**
 * Preprocess an image: resize, JPEG encode, ensure under 5 MB.
 * @param {Blob} blob
 * @returns {Promise<{ blob: Blob, base64: string, mimeType: string }>}
 */
export async function preprocessImage(blob) {
  const img = await loadImage(blob);
  const canvas = resizeToMaxEdge(img, MAX_EDGE);
  const jpegBlob = await encodeJpegUnderLimit(canvas, INITIAL_QUALITY, MAX_BYTES);
  const base64 = await blobToBase64(jpegBlob);
  return { blob: jpegBlob, base64, mimeType: "image/jpeg" };
}

/**
 * @param {Blob} blob
 * @returns {Promise<string>} base64 without data-URL prefix
 */
export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = /** @type {string} */ (reader.result);
      resolve(dataUrl.split(",")[1]);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}
