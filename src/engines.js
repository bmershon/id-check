// OCR (tesseract, in a worker) and barcode (zxing) engines, loaded from data embedded in the page.
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';

function b64(id) {
  const el = document.getElementById(id);
  const s = atob(el.textContent.trim());
  el.remove();
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

// ---------- barcode ----------
let zxingReady;
export function initBarcode() {
  zxingReady ||= prepareZXingModule({ overrides: { wasmBinary: b64('zxing-wasm').buffer }, fireImmediately: true });
  return zxingReady;
}
export async function readPdf417(imageData) {
  await initBarcode();
  const r = await readBarcodes(imageData, {
    formats: ['PDF417'], textMode: 'Plain', tryHarder: true, tryRotate: true, tryInvert: false, maxNumberOfSymbols: 1,
  });
  return r.find((x) => x.isValid && x.text)?.text || null;
}

// ---------- OCR ----------
let worker, ocrReady, seq = 0;
const pending = new Map();
export const MRZ_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<';

export function initOcr() {
  if (ocrReady) return ocrReady;
  const src = document.getElementById('ocr-worker-src').textContent;
  worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
  worker.onmessage = ({ data }) => {
    const p = pending.get(data.id);
    if (!p) return;
    pending.delete(data.id);
    data.ok ? p.resolve(data) : p.reject(new Error(data.error));
  };
  const wasm = b64('tesseract-wasm'), model = b64('tesseract-model');
  ocrReady = call({ type: 'init', wasm, model }, [wasm.buffer, model.buffer]);
  return ocrReady;
}
function call(msg, transfer) {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    worker.postMessage({ ...msg, id }, transfer || []);
  });
}
export async function ocr(imageData, whitelist = '') {
  await initOcr();
  const r = await call({ type: 'ocr', image: imageData, whitelist }, [imageData.data.buffer]);
  return r.text;
}

// ---------- images ----------

// Draw a source (video, bitmap) region to a canvas scaled to `width` (or max side), grayscale + contrast stretch.
export function grab(src, sx, sy, sw, sh, { width, maxSide, gray = true } = {}) {
  let scale = 1;
  if (width) scale = width / sw;
  else if (maxSide) scale = Math.min(1, maxSide / Math.max(sw, sh));
  const w = Math.round(sw * scale), h = Math.round(sh * scale);
  const c = new OffscreenCanvasOrCanvas(w, h);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, sx, sy, sw, sh, 0, 0, w, h);
  const img = ctx.getImageData(0, 0, w, h);
  if (gray) stretchGray(img);
  return img;
}
function OffscreenCanvasOrCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}
function stretchGray(img) {
  const d = img.data, hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 4) {
    const g = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8;
    d[i] = g; hist[g]++;
  }
  // 1st / 99th percentile -> 0 / 255
  const n = d.length / 4;
  let lo = 0, hi = 255, acc = 0;
  for (; lo < 255 && (acc += hist[lo]) < n * 0.01; lo++);
  acc = 0;
  for (; hi > 0 && (acc += hist[hi]) < n * 0.01; hi--);
  const k = hi > lo ? 255 / (hi - lo) : 1;
  for (let i = 0; i < d.length; i += 4) {
    const v = Math.max(0, Math.min(255, (d[i] - lo) * k));
    d[i] = d[i + 1] = d[i + 2] = v;
  }
}
export const copyImageData = (img) => new ImageData(new Uint8ClampedArray(img.data), img.width, img.height);
