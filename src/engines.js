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
export async function ocr(imageData, whitelist = '', psm = 3) {
  await initOcr();
  const r = await call({ type: 'ocr', image: imageData, whitelist, psm }, [imageData.data.buffer]);
  return r.text;
}

// ---------- images ----------

// Draw a source (video, bitmap) region to a canvas scaled to `width` (or max side), grayscale + contrast stretch.
// `slope` straightens text that runs downhill by `slope` px per px (a vertical shear: y' = y - slope*x).
export function grab(src, sx, sy, sw, sh, { width, maxSide, gray = true, slope = 0 } = {}) {
  let scale = 1;
  if (width) scale = width / sw;
  else if (maxSide) scale = Math.min(1, maxSide / Math.max(sw, sh));
  const w = Math.round(sw * scale), h = Math.round(sh * scale);
  const c = new OffscreenCanvasOrCanvas(w, h);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  if (!slope) ctx.drawImage(src, sx, sy, sw, sh, 0, 0, w, h);
  else {
    // Pull in extra rows above/below (clamped to the image: Safari draws nothing for out-of-bounds source rects).
    const H = src.videoHeight || src.height, X = Math.abs(slope) * sw;
    const y0 = Math.max(0, sy - X), y1 = Math.min(H, sy + sh + X);
    ctx.setTransform(1, -slope, 0, 1, 0, 0);
    ctx.drawImage(src, sx, y0, sw, y1 - y0, 0, (y0 - sy) * scale, w, (y1 - y0) * scale);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }
  const img = ctx.getImageData(0, 0, w, h);
  if (gray) stretchGray(img);
  return img;
}
// Estimate how much text lines in a region slope (px down per px right), within about ±4°:
// shear the dark pixels at each candidate slope and keep the one whose row histogram is peakiest.
export function estimateSlope(src, sx, sy, sw, sh) {
  const img = grab(src, sx, sy, sw, sh, { width: 800 });
  const { data, width: W, height: H } = img;
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) sum += data[i];
  const thr = (sum / (W * H)) * 0.6;
  const xs = [], ys = [];
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 2) if (data[(y * W + x) * 4] < thr) { xs.push(x); ys.push(y); }
  if (xs.length < 200) return 0;
  const MAX = 0.07, off = Math.ceil(MAX * W) + 1, hist = new Float64Array(H + 2 * off);
  let best = 0, bestScore = -1;
  for (let a = -MAX; a <= MAX + 1e-9; a += 0.0025) {
    hist.fill(0);
    for (let i = 0; i < xs.length; i++) hist[Math.round(ys[i] - a * xs[i]) + off]++;
    let s = 0;
    for (let k = 0; k < hist.length; k++) s += hist[k] * hist[k];
    if (s > bestScore) { bestScore = s; best = a; }
  }
  return best;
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
