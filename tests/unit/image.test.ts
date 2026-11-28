import { describe, expect, it } from 'vitest';
import { ARCHIVE_LONG_SIDE, fitSize, MAX_CANVAS_PIXELS, MAX_FILE_BYTES, OCR_LONG_SIDE, THUMB_LONG_SIDE, validateFile } from '../../src/lib/image';
import { cropRgba, encodeBmp8, resizeRgba, rotateGray, toGray, unrotateBox } from '../../src/lib/ocr-image';

describe('calcoli di ridimensionamento', () => {
  const cases = [
    { width: 4032, height: 3024 }, // 12 MP iPhone
    { width: 8064, height: 6048 }, // 48 MP
    { width: 3024, height: 4032 }, // verticale
    { width: 24000, height: 1000 }, // panoramica
    { width: 800, height: 500 }, // più piccola del target
    { width: 1, height: 1 },
  ];
  for (const src of cases) {
    for (const max of [OCR_LONG_SIDE, ARCHIVE_LONG_SIDE, THUMB_LONG_SIDE, 100000]) {
      it(`${src.width}×${src.height} → lato ${max}`, () => {
        const r = fitSize(src, max);
        expect(Math.max(r.width, r.height)).toBeLessThanOrEqual(Math.max(max, 1));
        expect(r.width * r.height).toBeLessThanOrEqual(MAX_CANVAS_PIXELS);
        expect(r.width).toBeLessThanOrEqual(src.width);
        expect(r.height).toBeLessThanOrEqual(src.height);
        expect(r.width).toBeGreaterThanOrEqual(1);
        const ratio = src.width / src.height;
        expect(Math.abs(r.width / r.height - ratio)).toBeLessThanOrEqual(ratio * (1 / r.height + 1 / r.width) + 0.01);
      });
    }
  }
  it('rispetta il limite di area anche senza limite sul lato', () => {
    const r = fitSize({ width: 8064, height: 6048 }, Infinity);
    expect(r.width * r.height).toBeLessThanOrEqual(MAX_CANVAS_PIXELS);
    expect(r.width * r.height).toBeGreaterThan(MAX_CANVAS_PIXELS * 0.99);
  });
  it('rifiuta dimensioni non valide', () => {
    expect(() => fitSize({ width: 0, height: 10 }, 100)).toThrow();
  });
  it('12 MP a 2000 px', () => {
    expect(fitSize({ width: 4032, height: 3024 }, 2000)).toEqual({ width: 2000, height: 1500 });
  });
});

describe('validazione file', () => {
  it('accetta immagini, rifiuta altri tipi, vuoti e troppo grandi', () => {
    expect(() => validateFile(new File([new Uint8Array(10)], 'a.jpg', { type: 'image/jpeg' }))).not.toThrow();
    expect(() => validateFile(new File([new Uint8Array(10)], 'a.pdf', { type: 'application/pdf' }))).toThrow(/non è un'immagine/);
    expect(() => validateFile(new File([], 'a.jpg', { type: 'image/jpeg' }))).toThrow(/vuoto/);
    const big = { name: 'a.jpg', type: 'image/jpeg', size: MAX_FILE_BYTES + 1 } as File;
    expect(() => validateFile(big)).toThrow(/troppo grande/);
  });
});

describe('preprocessing OCR', () => {
  const rgba = (px: number[][]) => ({ width: px.length, height: 1, data: new Uint8ClampedArray(px.flatMap((p) => [...p, 255])) });
  it('L: luminanza + stretch, senza binarizzare', () => {
    const g = toGray(rgba([[100, 100, 100], [120, 120, 120], [140, 140, 140], [160, 160, 160]]), 'L');
    expect(g.data[0]).toBe(0);
    expect(g.data[3]).toBe(255);
    expect(g.data[1]).toBeGreaterThan(0);
    expect(g.data[1]).toBeLessThan(255);
  });
  it('M: le lettere colorate chiare diventano scure rispetto al fondo bianco', () => {
    // fondo bianco, giallo, verde chiaro, azzurro
    const colors = [[255, 255, 255], [246, 212, 74], [166, 227, 154], [147, 210, 245]];
    // 4 campioni + testo nero + fondo bianco abbondante (come su un biglietto)
    const px = [...colors, ...Array.from({ length: 10 }, () => [20, 20, 20]), ...Array.from({ length: 200 }, () => [255, 255, 255])];
    const l = toGray(rgba(px), 'L');
    const m = toGray(rgba(px), 'M');
    const contrast = (g: { data: Uint8Array }) => Math.min(...[1, 2, 3].map((i) => g.data[0]! - g.data[i]!));
    expect(contrast(m)).toBeGreaterThan(contrast(l));
    expect(contrast(m)).toBeGreaterThan(100);
  });
  it('ritaglio, riduzione, rotazione e riquadri', () => {
    const img = { width: 4, height: 2, data: new Uint8ClampedArray(32).map((_, i) => i) };
    expect(cropRgba(img, { x0: 1, y0: 0, x1: 3, y1: 2 })).toMatchObject({ width: 2, height: 2 });
    expect(resizeRgba(img, 2, 1)).toMatchObject({ width: 2, height: 1 });
    const g = { width: 3, height: 2, data: Uint8Array.from([1, 2, 3, 4, 5, 6]) };
    const r90 = rotateGray(g, 90);
    expect([r90.width, r90.height, [...r90.data]]).toEqual([2, 3, [4, 1, 5, 2, 6, 3]]);
    expect([...rotateGray(rotateGray(g, 90), 270).data]).toEqual([...g.data]);
    // il riquadro del pixel (0,0) originale ruotato di 90° torna al punto di partenza
    expect(unrotateBox({ x0: 1, y0: 0, x1: 2, y1: 1 }, 90, 3, 2)).toEqual({ x0: 0, y0: 0, x1: 1, y1: 1 });
    expect(unrotateBox({ x0: 0, y0: 2, x1: 1, y1: 3 }, 270, 3, 2)).toEqual({ x0: 0, y0: 0, x1: 1, y1: 1 });
  });
  it('BMP a 8 bit: intestazione e righe allineate a 4 byte', () => {
    const b = encodeBmp8({ width: 3, height: 2, data: new Uint8Array(6) });
    expect(String.fromCharCode(b[0]!, b[1]!)).toBe('BM');
    expect(b.length).toBe(14 + 40 + 1024 + 4 * 2);
  });
});
