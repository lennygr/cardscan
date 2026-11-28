/** Limite di area dei canvas su iOS Safari (16.777.216 pixel). */
export const MAX_CANVAS_PIXELS = 16_777_216;
export const MAX_FILE_BYTES = 40 * 1024 * 1024;
/** Lato lungo della copia per l'OCR (calibrato con i test OCR, vedi report). */
export const OCR_LONG_SIDE = 2000;
export const ARCHIVE_LONG_SIDE = 1600;
export const ARCHIVE_QUALITY = 0.8;
export const THUMB_LONG_SIDE = 320;
export const THUMB_QUALITY = 0.75;

export class ImageError extends Error {
  constructor(
    message: string,
    readonly code: 'type' | 'size' | 'decode' | 'canvas',
    readonly technical: string = message,
  ) {
    super(message);
    this.name = 'ImageError';
  }
}

export interface Size {
  width: number;
  height: number;
}

/**
 * Dimensioni di destinazione: lato lungo ≤ maxLong, area ≤ MAX_CANVAS_PIXELS,
 * proporzioni mantenute, mai ingrandimento, minimo 1 px.
 */
export function fitSize(src: Size, maxLong: number, maxPixels = MAX_CANVAS_PIXELS): Size {
  if (!(src.width > 0 && src.height > 0)) throw new ImageError('Dimensioni immagine non valide.', 'decode');
  let scale = Math.min(1, maxLong / Math.max(src.width, src.height));
  if (src.width * scale * (src.height * scale) > maxPixels) scale = Math.sqrt(maxPixels / (src.width * src.height));
  let width = Math.max(1, Math.floor(src.width * scale));
  let height = Math.max(1, Math.floor(src.height * scale));
  while (width * height > maxPixels) {
    width = Math.max(1, width - 1);
    height = Math.max(1, Math.floor((width * src.height) / src.width));
  }
  return { width, height };
}

export function validateFile(file: File): void {
  const typeOk = file.type ? file.type.startsWith('image/') : /\.(jpe?g|png|heic|heif|webp|gif)$/i.test(file.name);
  if (!typeOk) throw new ImageError('Il file scelto non è un\'immagine.', 'type');
  if (file.size === 0) throw new ImageError('Il file è vuoto.', 'decode');
  if (file.size > MAX_FILE_BYTES) throw new ImageError(`L'immagine è troppo grande (massimo ${MAX_FILE_BYTES / 1048576} MB).`, 'size');
}

/**
 * Lineare stretch del contrasto in scala di grigi (percentili 1%–99%),
 * senza binarizzazione. Opera in place su RGBA.
 */
export function grayscaleStretch(data: Uint8ClampedArray): void {
  const hist = new Uint32Array(256);
  const n = data.length / 4;
  for (let i = 0; i < data.length; i += 4) {
    const y = (data[i]! * 299 + data[i + 1]! * 587 + data[i + 2]! * 114) / 1000;
    const g = y | 0;
    data[i] = g;
    hist[g]! += 1;
  }
  const lowTarget = n * 0.01;
  const highTarget = n * 0.99;
  let acc = 0;
  let lo = 0;
  let hi = 255;
  for (let v = 0; v < 256; v++) {
    acc += hist[v]!;
    if (acc >= lowTarget) {
      lo = v;
      break;
    }
  }
  acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v]!;
    if (acc >= highTarget) {
      hi = v;
      break;
    }
  }
  const range = Math.max(1, hi - lo);
  // non amplificare immagini quasi uniformi
  const scale = range < 24 ? 1 : 255 / range;
  const offset = range < 24 ? 0 : lo;
  for (let i = 0; i < data.length; i += 4) {
    const v = Math.max(0, Math.min(255, Math.round((data[i]! - offset) * scale)));
    data[i] = v;
    data[i + 1] = v;
    data[i + 2] = v;
    data[i + 3] = 255;
  }
}

/* ------------------------- solo browser ------------------------- */

type Decoded = { source: CanvasImageSource; size: Size; release: () => void };

async function decode(file: File): Promise<Decoded> {
  // createImageBitmap applica l'orientamento EXIF ("from-image" è il valore predefinito)
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { source: bmp, size: { width: bmp.width, height: bmp.height }, release: () => bmp.close() };
    } catch {
      // fallback su HTMLImageElement (Safari datati o formati non gestiti da createImageBitmap)
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    if (!img.naturalWidth || !img.naturalHeight) throw new Error('dimensioni nulle');
    return {
      source: img,
      size: { width: img.naturalWidth, height: img.naturalHeight },
      release: () => {
        img.src = '';
        URL.revokeObjectURL(url);
      },
    };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw new ImageError("Impossibile leggere l'immagine: il file è danneggiato o in un formato non supportato.", 'decode', e instanceof Error ? `${e.name}: ${e.message}` : String(e));
  }
}

function makeCanvas(size: Size): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: false });
  if (!ctx) throw new ImageError('Memoria insufficiente per elaborare l\'immagine.', 'canvas');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return { canvas, ctx };
}

function freeCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new ImageError('Conversione immagine non riuscita.', 'canvas'))), type, quality);
  });
}

export interface EncodedImage {
  blob: Blob;
  width: number;
  height: number;
}

export interface ProcessedImage {
  ocr: EncodedImage;
  archive: EncodedImage;
  thumb: EncodedImage;
}

async function render(src: Decoded, maxLong: number, type: string, quality?: number, gray = false): Promise<EncodedImage> {
  const size = fitSize(src.size, maxLong);
  const { canvas, ctx } = makeCanvas(size);
  try {
    if (type === 'image/jpeg') {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, size.width, size.height);
    }
    ctx.drawImage(src.source, 0, 0, size.width, size.height);
    if (gray) {
      const img = ctx.getImageData(0, 0, size.width, size.height);
      grayscaleStretch(img.data);
      ctx.putImageData(img, 0, 0);
    }
    const blob = await toBlob(canvas, type, quality);
    return { blob, ...size };
  } finally {
    freeCanvas(canvas);
  }
}

/** Ridimensiona da un'immagine già codificata (es. ripresa bozza dalla copia d'archivio). */
export async function processBlob(blob: Blob, opts: { ocrOnly?: boolean } = {}): Promise<ProcessedImage> {
  const file = blob instanceof File ? blob : new File([blob], 'image', { type: blob.type || 'image/jpeg' });
  validateFile(file);
  const src = await decode(file);
  try {
    const ocr = await render(src, OCR_LONG_SIDE, 'image/png', undefined, true);
    if (opts.ocrOnly) return { ocr, archive: ocr, thumb: ocr };
    const archive = await render(src, ARCHIVE_LONG_SIDE, 'image/jpeg', ARCHIVE_QUALITY);
    const thumb = await render(src, THUMB_LONG_SIDE, 'image/jpeg', THUMB_QUALITY);
    return { ocr, archive, thumb };
  } finally {
    src.release();
  }
}
