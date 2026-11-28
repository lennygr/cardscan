// Test OCR in Node con tesseract.js e i modelli locali (public/tesseract/lang).
// Immagini sintetiche: NON sostituiscono le foto di biglietti reali.
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createWorker, OEM, type Worker } from 'tesseract.js';
import { extractContact } from '../../src/lib/extract';
import { LOW_CONFIDENCE, OCR_LANGS, OCR_PARAMS, resultScore, toSideResult } from '../../src/lib/ocr-config';
import { recognizeSource } from '../../src/lib/ocr-pipeline';
import type { OcrSideResult } from '../../src/lib/types';
// @ts-expect-error modulo JS dei fixture
import { cards } from '../fixtures/cards.mjs';
// @ts-expect-error modulo JS dei fixture
import { makeCards } from '../fixtures/make-cards.mjs';
import { loadRgba, nodeRecognizer, nodeSource } from './node-source';

const root = resolve(__dirname, '../..');
const langPath = join(root, 'public/tesseract/lang');
let dir = '';
let worker: Worker;

async function ocr(file: string, psm = OCR_PARAMS.tessedit_pageseg_mode, rotate = 0): Promise<OcrSideResult> {
  await worker.setParameters({ ...OCR_PARAMS, tessedit_pageseg_mode: psm as never });
  const { data } = await worker.recognize(join(dir, file), rotate ? { rotateRadians: rotate } : {}, { blocks: true, text: true });
  return toSideResult(data as never);
}

/** Pipeline dell'app (ritaglio sul testo + varianti L/M) sui pixel decodificati dal browser. */
async function pipeline(file: string) {
  await worker.setParameters(OCR_PARAMS as never);
  const t0 = Date.now();
  const { result, info } = await recognizeSource(nodeSource(loadRgba(join(dir, file))), nodeRecognizer(worker));
  return { result, info, ms: Date.now() - t0 };
}

/** Pipeline precedente: copia in grigi a 2000 px dell'intera foto (+ rotazioni se confidenza bassa). */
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

type Card = { id: string; back?: string; vertical?: boolean; textured?: boolean; expected: Record<string, string> };
const okCount = (r: ReturnType<typeof extractContact>, exp: Record<string, string>) =>
  Object.entries(exp).filter(([k, v]) => (r as Record<string, { value: string }>)[k]!.value === v).length;

describe('OCR locale su biglietti sintetici', () => {
  for (const c of cards as Card[]) {
    it(`${c.id}: estrazione dei campi principali (foto simulata, pipeline dell'app)`, async () => {
      const f = await pipeline(`${c.id}-front-photo.rgba.gz`);
      const front = f.result;
      expect(f.info.calls).toBeLessThanOrEqual(3 + (f.info.rotation || f.info.calls > 3 ? 2 : 0));
      const back = c.back ? (await pipeline(`${c.id}-back-photo.rgba.gz`)).result : null;
      const r = extractContact(front, back);
      const got = Object.fromEntries(Object.keys(c.expected).map((k) => [k, (r as Record<string, { value: string }>)[k]!.value]));
      console.log(`[ocr] ${c.id}: confidenza ${front.confidence}`, JSON.stringify(got));
      expect(got).toEqual(c.expected);
    }, 120_000);
  }

  it('biglietto verticale ruotato: la rotazione automatica recupera il testo', async () => {
    const plain = await ocr('vertical-rotated.png');
    const { result: best, info } = await pipeline('vertical-rotated.rgba.gz');
    console.log(`[ocr] verticale ruotato: senza rotazione ${plain.confidence}, pipeline ${best.confidence} (rotazione ${info.rotation}°, ${info.calls} chiamate)`);
    expect(info.rotation).not.toBe(0);
    expect(info.calls).toBe(5); // 3 + 2 rotazioni
    expect(best.confidence).toBeGreaterThan(plain.confidence);
    const r = extractContact(best, null);
    expect(r.email.value).toBe('chiara.russo@orion.it');
  }, 120_000);

  it('confronto pipeline precedente / nuova (report: campi corretti e tempo per facciata)', async () => {
    const rows: string[] = ['biglietto | prima: campi, ms | dopo: campi, ms, chiamate'];
    let before = 0;
    let after = 0;
    let tot = 0;
    for (const c of cards as Card[]) {
      const t0 = Date.now();
      const old = await ocrWithRotation(`${c.id}-front-s2000.png`);
      const msOld = Date.now() - t0;
      const okOld = okCount(extractContact(old, null), c.expected);
      const n = await pipeline(`${c.id}-front-photo.rgba.gz`);
      const okNew = okCount(extractContact(n.result, null), c.expected);
      const k = Object.keys(c.expected).length;
      tot += k;
      before += okOld;
      after += okNew;
      rows.push(`${c.id} | ${okOld}/${k}, ${msOld} ms | ${okNew}/${k}, ${n.ms} ms, ${n.info.calls}`);
    }
    rows.push(`totale | ${before}/${tot} | ${after}/${tot}`);
    console.log(['[ocr] pipeline prima/dopo (solo fronte; stessa estrazione)', ...rows].join('\n'));
    expect(after).toBeGreaterThanOrEqual(before);
  }, 600_000);

  it('confronto PSM 3 vs PSM 11 (report)', async () => {
    const rows: string[] = [];
    let ok3 = 0;
    let ok11 = 0;
    for (const c of cards as Card[]) {
      // i biglietti su sfondo testurizzato non entrano: con PSM 11 l'intera foto a 3000 px richiede minuti
      if (c.vertical || c.textured) continue;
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
});
