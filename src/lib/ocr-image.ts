/**
 * Operazioni sui pixel per l'OCR, senza DOM: usate nel browser e nei test Node.
 * Le immagini salvate in archivio non passano mai da qui.
 */
import type { BBox } from './types';

export interface RgbaImage {
  width: number;
  height: number;
  /** RGBA, 4 byte per pixel */
  data: Uint8ClampedArray;
}

export interface GrayImage {
  width: number;
  height: number;
  data: Uint8Array;
}

/** L = luminanza; M = canale minimo min(R,G,B), rende scure le lettere colorate chiare. */
export type GrayMode = 'L' | 'M';

/** Riduzione per media d'area (mai ingrandimento). */
export function resizeRgba(img: RgbaImage, width: number, height: number): RgbaImage {
  if (width >= img.width && height >= img.height) return img;
  const out = new Uint8ClampedArray(width * height * 4);
  const sx = img.width / width;
  const sy = img.height / height;
  for (let y = 0; y < height; y++) {
    const y0 = Math.floor(y * sy);
    const y1 = Math.max(y0 + 1, Math.min(img.height, Math.floor((y + 1) * sy)));
    for (let x = 0; x < width; x++) {
      const x0 = Math.floor(x * sx);
      const x1 = Math.max(x0 + 1, Math.min(img.width, Math.floor((x + 1) * sx)));
      let r = 0;
      let g = 0;
      let b = 0;
      for (let yy = y0; yy < y1; yy++) {
        let i = (yy * img.width + x0) * 4;
        for (let xx = x0; xx < x1; xx++, i += 4) {
          r += img.data[i]!;
          g += img.data[i + 1]!;
          b += img.data[i + 2]!;
        }
      }
      const n = (y1 - y0) * (x1 - x0);
      const o = (y * width + x) * 4;
      out[o] = r / n;
      out[o + 1] = g / n;
      out[o + 2] = b / n;
      out[o + 3] = 255;
    }
  }
  return { width, height, data: out };
}

export function cropRgba(img: RgbaImage, r: BBox): RgbaImage {
  const x0 = Math.max(0, Math.floor(r.x0));
  const y0 = Math.max(0, Math.floor(r.y0));
  const x1 = Math.min(img.width, Math.ceil(r.x1));
  const y1 = Math.min(img.height, Math.ceil(r.y1));
  const width = Math.max(1, x1 - x0);
  const height = Math.max(1, y1 - y0);
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const s = ((y0 + y) * img.width + x0) * 4;
    out.set(img.data.subarray(s, s + width * 4), y * width * 4);
  }
  return { width, height, data: out };
}

/** Rotazione oraria di 90, 180 o 270 gradi. */
export function rotateGray(img: GrayImage, deg: 0 | 90 | 180 | 270): GrayImage {
  if (deg === 0) return img;
  const { width: w, height: h, data } = img;
  const W = deg === 180 ? w : h;
  const H = deg === 180 ? h : w;
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = data[y * w + x]!;
      let nx: number;
      let ny: number;
      if (deg === 90) {
        nx = h - 1 - y;
        ny = x;
      } else if (deg === 270) {
        nx = y;
        ny = w - 1 - x;
      } else {
        nx = w - 1 - x;
        ny = h - 1 - y;
      }
      out[ny * W + nx] = v;
    }
  }
  return { width: W, height: H, data: out };
}

/** Riporta un riquadro dell'immagine ruotata (deg orari) nelle coordinate dell'immagine originale w×h. */
export function unrotateBox(b: BBox, deg: 0 | 90 | 180 | 270, w: number, h: number): BBox {
  if (deg === 0) return b;
  if (deg === 90) return { x0: b.y0, y0: h - b.x1, x1: b.y1, y1: h - b.x0 };
  if (deg === 270) return { x0: w - b.y1, y0: b.x0, x1: w - b.y0, y1: b.x1 };
  return { x0: w - b.x1, y0: h - b.y1, x1: w - b.x0, y1: h - b.y0 };
}

/**
 * Scala di grigi (luminanza o canale minimo) + stretch lineare del contrasto
 * (percentili 1%–99%), senza binarizzazione.
 */
export function toGray(img: RgbaImage, mode: GrayMode): GrayImage {
  const n = img.width * img.height;
  const out = new Uint8Array(n);
  const hist = new Uint32Array(256);
  const d = img.data;
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const r = d[i]!;
    const g = d[i + 1]!;
    const b = d[i + 2]!;
    const v = mode === 'L' ? ((r * 299 + g * 587 + b * 114) / 1000) | 0 : Math.min(r, g, b);
    out[p] = v;
    hist[v]! += 1;
  }
  stretch(out, hist, n);
  return { width: img.width, height: img.height, data: out };
}

/** Stretch del contrasto in place; non amplifica immagini quasi uniformi. */
export function stretch(px: Uint8Array | Uint8ClampedArray, hist: Uint32Array, n: number, stride = 1): void {
  let acc = 0;
  let lo = 0;
  let hi = 255;
  for (let v = 0; v < 256; v++) {
    acc += hist[v]!;
    if (acc >= n * 0.01) {
      lo = v;
      break;
    }
  }
  acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v]!;
    if (acc >= n * 0.99) {
      hi = v;
      break;
    }
  }
  const range = Math.max(1, hi - lo);
  if (range < 24) return;
  const scale = 255 / range;
  for (let i = 0; i < px.length; i += stride) px[i] = Math.max(0, Math.min(255, Math.round((px[i]! - lo) * scale)));
}

/** BMP a 8 bit con tavolozza di grigi (letto da Leptonica senza decodifiche costose). */
export function encodeBmp8(img: GrayImage): Uint8Array {
  const { width, height, data } = img;
  const rowSize = (width + 3) & ~3;
  const offset = 14 + 40 + 1024;
  const size = offset + rowSize * height;
  const buf = new Uint8Array(size);
  const dv = new DataView(buf.buffer);
  buf[0] = 0x42;
  buf[1] = 0x4d;
  dv.setUint32(2, size, true);
  dv.setUint32(10, offset, true);
  dv.setUint32(14, 40, true);
  dv.setInt32(18, width, true);
  dv.setInt32(22, height, true); // positivo: righe dal basso
  dv.setUint16(26, 1, true);
  dv.setUint16(28, 8, true);
  dv.setUint32(34, rowSize * height, true);
  dv.setInt32(38, 11811, true); // 300 dpi
  dv.setInt32(42, 11811, true);
  dv.setUint32(46, 256, true);
  for (let i = 0; i < 256; i++) {
    const o = 54 + i * 4;
    buf[o] = i;
    buf[o + 1] = i;
    buf[o + 2] = i;
  }
  for (let y = 0; y < height; y++) {
    const src = (height - 1 - y) * width;
    buf.set(data.subarray(src, src + width), offset + y * rowSize);
  }
  return buf;
}
