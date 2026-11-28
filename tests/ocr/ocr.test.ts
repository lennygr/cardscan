// Test OCR in Node con tesseract.js e i modelli locali (public/tesseract/lang).
// Immagini sintetiche: NON sostituiscono le foto di biglietti reali.
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createWorker, OEM, type Worker } from 'tesseract.js';
import { extractContact } from '../../src/lib/extract';
import { LOW_CONFIDENCE, OCR_LANGS, OCR_PARAMS, resultScore, toSideResult } from '../../src/lib/ocr-config';
import type { OcrSideResult } from '../../src/lib/types';
// @ts-expect-error modulo JS dei fixture
import { cards } from '../fixtures/cards.mjs';
// @ts-expect-error modulo JS dei fixture
import { makeCards } from '../fixtures/make-cards.mjs';

const root = resolve(__dirname, '../..');
const langPath = join(root, 'public/tesseract/lang');
let dir = '';
let worker: Worker;

async function ocr(file: string, psm = OCR_PARAMS.tessedit_pageseg_mode, rotate = 0): Promise<OcrSideResult> {
  await worker.setParameters({ ...OCR_PARAMS, tessedit_pageseg_mode: psm as never });
  const { data } = await worker.recognize(join(dir, file), rotate ? { rotateRadians: rotate } : {}, { blocks: true, text: true });
  return toSideResult(data as never);
}

async function ocrWithRotation(file: string): Promise<OcrSideResult> {
  let best = await ocr(file);
  if (best.confidence >= LOW_CONFIDENCE) return best;
  for (const r of [Math.PI / 2, (3 * Math.PI) / 2]) {
    const alt = await ocr(file, OCR_PARAMS.tessedit_pageseg_mode, r);
    if (resultScore(alt) > resultScore(best)) best = alt;
  }
  return best;
}

beforeAll(async () => {
  if (!existsSync(join(langPath, 'ita.traineddata.gz'))) throw new Error('Esegui prima "npm run prepare-ocr"');
  dir = await makeCards();
  worker = await createWorker(OCR_LANGS, OEM.LSTM_ONLY, { langPath, cacheMethod: 'none', gzip: true });
}, 120_000);

afterAll(async () => {
  await worker?.terminate();
});

type Card = { id: string; back?: string; vertical?: boolean; expected: Record<string, string> };

describe('OCR locale su biglietti sintetici', () => {
  for (const c of cards as Card[]) {
    it(`${c.id}: estrazione dei campi principali (foto simulata)`, async () => {
      const front = await ocrWithRotation(`${c.id}-front-photo.jpg`);
      const back = c.back ? await ocrWithRotation(`${c.id}-back-photo.jpg`) : null;
      const r = extractContact(front, back);
      const got = Object.fromEntries(Object.keys(c.expected).map((k) => [k, (r as Record<string, { value: string }>)[k]!.value]));
      console.log(`[ocr] ${c.id}: confidenza ${front.confidence}`, JSON.stringify(got));
      expect(got).toEqual(c.expected);
    }, 120_000);
  }

  it('biglietto verticale ruotato: la rotazione automatica recupera il testo', async () => {
    const plain = await ocr('vertical-rotated.png');
    const best = await ocrWithRotation('vertical-rotated.png');
    console.log(`[ocr] verticale ruotato: senza rotazione ${plain.confidence}, migliore ${best.confidence}`);
    expect(best.confidence).toBeGreaterThan(plain.confidence);
    const r = extractContact(best, null);
    expect(r.email.value).toBe('chiara.russo@orion.it');
  }, 120_000);

  it('confronto PSM 3 vs PSM 11 (report)', async () => {
    const rows: string[] = [];
    let ok3 = 0;
    let ok11 = 0;
    for (const c of cards as Card[]) {
      if (c.vertical) continue;
      for (const psm of ['3', '11']) {
        const t0 = Date.now();
        const res = await ocr(`${c.id}-front-photo.jpg`, psm);
        const r = extractContact(res, null);
        const okFields = Object.entries(c.expected).filter(([k, v]) => (r as Record<string, { value: string }>)[k]!.value === v).length;
        if (psm === '3') ok3 += okFields;
        else ok11 += okFields;
        rows.push(`${c.id} PSM ${psm}: conf ${res.confidence}, campi corretti ${okFields}/${Object.keys(c.expected).length}, ${Date.now() - t0} ms`);
      }
    }
    console.log(['[ocr] confronto PSM', ...rows, `totale PSM 3: ${ok3}, PSM 11: ${ok11}`].join('\n'));
    expect(ok3).toBeGreaterThanOrEqual(ok11);
  }, 300_000);

  it('calibrazione del lato lungo OCR (1600 / 2000 / 2400 px, report)', async () => {
    const rows: string[] = [];
    const score: Record<number, number> = {};
    for (const size of [1600, 2000, 2400]) {
      let ok = 0;
      let tot = 0;
      const t0 = Date.now();
      for (const c of cards as Card[]) {
        const res = await ocrWithRotation(`${c.id}-front-s${size}.png`);
        const r = extractContact(res, null);
        for (const [k, v] of Object.entries(c.expected)) {
          tot += 1;
          if ((r as Record<string, { value: string }>)[k]!.value === v) ok += 1;
        }
      }
      score[size] = ok;
      rows.push(`${size} px: campi corretti ${ok}/${tot}, ${Date.now() - t0} ms totali`);
    }
    console.log(['[ocr] calibrazione lato lungo', ...rows].join('\n'));
    expect(score[2000]).toBeGreaterThanOrEqual(score[1600]!);
  }, 600_000);
});
