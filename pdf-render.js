import { preprocessImage } from "./image-preprocess.js";

/**
 * Render every page of a PDF to preprocessed JPEG images.
 * @param {ArrayBuffer} pdfBuffer
 * @returns {Promise<Array<{ blob: Blob, base64: string, mimeType: string, page: number }>>}
 */
export async function renderPdfPages(pdfBuffer) {
  // pdf.js global from lib/pdf.min.js
  const pdfjsLib = /** @type {typeof pdfjsLib} */ (globalThis.pdfjsLib);
  if (!pdfjsLib) {
    throw new Error("PDF.js not loaded");
  }

  pdfjsLib.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL("lib/pdf.worker.min.js");

  const pdf = await pdfjsLib.getDocument({ data: pdfBuffer }).promise;
  const results = [];

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const viewport = page.getViewport({ scale: 1.5 });
    const canvas = document.createElement("canvas");
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const ctx = canvas.getContext("2d");
    await page.render({ canvasContext: ctx, viewport }).promise;

    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Canvas toBlob failed"))), "image/png");
    });

    const processed = await preprocessImage(blob);
    results.push({ ...processed, page: pageNum });
  }

  return results;
}
