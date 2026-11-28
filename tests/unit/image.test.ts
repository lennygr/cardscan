import { describe, expect, it } from 'vitest';
import { ARCHIVE_LONG_SIDE, fitSize, grayscaleStretch, MAX_CANVAS_PIXELS, MAX_FILE_BYTES, OCR_LONG_SIDE, THUMB_LONG_SIDE, validateFile } from '../../src/lib/image';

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

describe('scala di grigi e contrasto', () => {
  it('produce grigi e allarga la gamma senza binarizzare', () => {
    const px = [100, 120, 140, 160];
    const data = new Uint8ClampedArray(px.flatMap((v) => [v, v, v, 255]));
    grayscaleStretch(data);
    const out = [data[0], data[4], data[8], data[12]];
    expect(out[0]).toBe(0);
    expect(out[3]).toBe(255);
    // valori intermedi restano intermedi (nessuna binarizzazione)
    expect(out[1]).toBeGreaterThan(0);
    expect(out[1]).toBeLessThan(255);
    expect(data[1]).toBe(data[0]);
  });
});
