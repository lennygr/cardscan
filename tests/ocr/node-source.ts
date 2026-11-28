// Sorgente OCR per i test Node: pixel RGBA decodificati dal browser (make-cards.mjs).
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import type { Worker } from 'tesseract.js';
import { fitSize } from '../../src/lib/image';
import { toSideResult } from '../../src/lib/ocr-config';
import { cropRgba, resizeRgba, type RgbaImage } from '../../src/lib/ocr-image';
import type { OcrSource, Recognizer } from '../../src/lib/ocr-pipeline';

export function loadRgba(path: string): RgbaImage {
  const buf = gunzipSync(readFileSync(path));
  const width = buf.readUInt32LE(0);
  const height = buf.readUInt32LE(4);
  return { width, height, data: new Uint8ClampedArray(buf.buffer, buf.byteOffset + 8, width * height * 4) };
}

/** Stesso contratto della sorgente browser: ritaglio dell'originale e riduzione a lato ≤ maxLong. */
export function nodeSource(img: RgbaImage): OcrSource {
  return {
    width: img.width,
    height: img.height,
    render: async (rect, maxLong) => {
      const part = rect ? cropRgba(img, rect) : img;
      const s = fitSize(part, maxLong);
      return resizeRgba(part, s.width, s.height);
    },
  };
}

export function nodeRecognizer(worker: Worker): Recognizer {
  return async (image) => {
    const { data } = await worker.recognize(Buffer.from(image.buffer, image.byteOffset, image.byteLength), {}, { blocks: true, text: true });
    return toSideResult(data as never);
  };
}
