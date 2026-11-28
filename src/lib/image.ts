import type { RgbaImage } from './ocr-image';
import type { OcrSource } from './ocr-pipeline';

/** Limite di area dei canvas su iOS Safari (16.777.216 pixel). */
export const MAX_CANVAS_PIXELS = 16_777_216;
export const MAX_FILE_BYTES = 40 * 1024 * 1024;
/** Lato lungo massimo delle immagini date all'OCR (ritaglio sul testo, vedi ocr-pipeline.ts). */
export const OCR_LONG_SIDE = 2400;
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
  /** Originale per l'OCR (ritagliato e ridotto solo durante il riconoscimento). */
  ocr: Blob;
  archive: EncodedImage;
  thumb: EncodedImage;
}

async function render(src: Decoded, maxLong: number, type: string, quality?: number): Promise<EncodedImage> {
  const size = fitSize(src.size, maxLong);
  const { canvas, ctx } = makeCanvas(size);
  try {
    if (type === 'image/jpeg') {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, size.width, size.height);
    }
    ctx.drawImage(src.source, 0, 0, size.width, size.height);
    const blob = await toBlob(canvas, type, quality);
    return { blob, ...size };
  } finally {
    freeCanvas(canvas);
  }
}

/** Copia d'archivio e miniatura; per l'OCR si conserva l'originale. */
export async function processBlob(blob: Blob): Promise<ProcessedImage> {
  const file = blob instanceof File ? blob : new File([blob], 'image', { type: blob.type || 'image/jpeg' });
  validateFile(file);
  const src = await decode(file);
  try {
    const archive = await render(src, ARCHIVE_LONG_SIDE, 'image/jpeg', ARCHIVE_QUALITY);
    const thumb = await render(src, THUMB_LONG_SIDE, 'image/jpeg', THUMB_QUALITY);
    return { ocr: file, archive, thumb };
  } finally {
    src.release();
  }
}

/**
 * Sorgente per la pipeline OCR: decodifica una volta e rende aree dell'originale
 * (ritaglio + riduzione) entro i limiti dei canvas di iOS.
 */
export async function openOcrSource(blob: Blob): Promise<OcrSource & { release: () => void }> {
  const file = blob instanceof File ? blob : new File([blob], 'image', { type: blob.type || 'image/jpeg' });
  const src = await decode(file);
  return {
    width: src.size.width,
    height: src.size.height,
    release: src.release,
    render: async (rect, maxLong): Promise<RgbaImage> => {
      const r = rect ?? { x0: 0, y0: 0, x1: src.size.width, y1: src.size.height };
      const sw = Math.max(1, Math.round(r.x1 - r.x0));
      const sh = Math.max(1, Math.round(r.y1 - r.y0));
      const size = fitSize({ width: sw, height: sh }, maxLong);
      const { canvas, ctx } = makeCanvas(size);
      try {
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, size.width, size.height);
        ctx.drawImage(src.source, Math.round(r.x0), Math.round(r.y0), sw, sh, 0, 0, size.width, size.height);
        const img = ctx.getImageData(0, 0, size.width, size.height);
        return { width: size.width, height: size.height, data: img.data };
      } finally {
        freeCanvas(canvas);
      }
    },
  };
}
