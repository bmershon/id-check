// Tesseract running in a Web Worker (bundled to a string, started from a blob: URL).
import { createOCREngine } from 'tesseract-wasm';

let engine;
self.onmessage = async ({ data }) => {
  const { id, type } = data;
  try {
    if (type === 'init') {
      engine = await createOCREngine({ wasmBinary: data.wasm });
      engine.loadModel(data.model);
      self.postMessage({ id, ok: true });
    } else if (type === 'ocr') {
      engine.setVariable('tessedit_char_whitelist', data.whitelist || '');
      // Page segmentation mode: 3 = auto (default), 4 = single column, 6 = one uniform block of text.
      engine.setVariable('tessedit_pageseg_mode', String(data.psm || 3));
      engine.loadImage(data.image);
      const text = engine.getText();
      engine.clearImage();
      self.postMessage({ id, ok: true, text });
    }
  } catch (e) {
    self.postMessage({ id, ok: false, error: String((e && e.message) || e) });
  }
};
