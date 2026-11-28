/**
 * Pipeline OCR di una facciata, indipendente dal DOM (browser e test Node):
 * 1) passaggio veloce sull'immagine ridotta → area del testo (parole affidabili);
 * 2) ritaglio ad alta risoluzione su quell'area;
 * 3) due varianti di preprocessing (L = luminanza, M = canale minimo) e unione delle righe.
 */
import { cleanOcrLine } from './ocr-clean';
import { LOW_CONFIDENCE, meanConfidence, resultScore } from './ocr-config';
import { encodeBmp8, rotateGray, toGray, unrotateBox, type GrayMode, type RgbaImage } from './ocr-image';
import type { BBox, OcrLine, OcrSideResult } from './types';

export const PASS1_LONG_SIDE = 1200;
export const CROP_LONG_SIDE = 2400;
export const AREA_MIN_WORD_CONF = 70;
export const AREA_MARGIN = 0.06;
export const MERGE_OVERLAP = 0.6;
/**
 * Altezza di riga desiderata nel ritaglio (px): il testo molto grande peggiora il riconoscimento
 * (misurato sui biglietti sintetici), quindi il ritaglio si riduce fino a questa altezza mediana.
 */
export const TARGET_LINE_HEIGHT = 32;

/** Immagine sorgente: rende un'area (null = tutta) con lato lungo ≤ maxLong. */
export interface OcrSource {
  width: number;
  height: number;
  render(rect: BBox | null, maxLong: number): Promise<RgbaImage>;
}

export type Stage = 'pass1' | 'rotate' | 'L' | 'M';
/** Riconoscimento di un'immagine codificata (BMP a 8 bit). */
export type Recognizer = (image: Uint8Array, stage: Stage) => Promise<OcrSideResult>;

export interface PipelineInfo {
  calls: number;
  rotation: 0 | 90 | 270;
  /** Area ritagliata nelle coordinate della sorgente (null = immagine intera). */
  area: BBox | null;
}

const alnum = (s: string) => (s.match(/[\p{L}\p{N}]/gu) ?? []).length;
const encode = (img: RgbaImage, mode: GrayMode, rot: 0 | 90 | 270) => encodeBmp8(rotateGray(toGray(img, mode), rot));

/**
 * Unione dei riquadri delle parole affidabili (null se nessuna). Una riga con almeno una
 * parola affidabile contribuisce con il riquadro intero, così le parole incerte alle sue
 * estremità (es. la fine di un indirizzo email) non restano fuori dal ritaglio.
 */
export function textArea(r: OcrSideResult): BBox | null {
  let a: BBox | null = null;
  for (const l of r.lines) {
    if (!(l.words ?? []).some((w) => w.confidence >= AREA_MIN_WORD_CONF && alnum(w.text) >= 2)) continue;
    const b = l.bbox ?? l.words![0]!.bbox;
    a = a ? { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) } : { ...b };
  }
  return a;
}

/** Margine del 6% (delle dimensioni dell'immagine) attorno all'area, entro i bordi. */
export function expandArea(a: BBox, w: number, h: number): BBox {
  const mx = w * AREA_MARGIN;
  const my = h * AREA_MARGIN;
  return { x0: Math.max(0, a.x0 - mx), y0: Math.max(0, a.y0 - my), x1: Math.min(w, a.x1 + mx), y1: Math.min(h, a.y1 + my) };
}

function overlap(a0: number, a1: number, b0: number, b1: number): number {
  return Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
}

/**
 * Unisce le righe di due passaggi sulla stessa immagine: se due righe si sovrappongono
 * verticalmente per oltre il 60% (dell'altezza minore) e orizzontalmente, resta quella con
 * confidenza maggiore (dopo la pulizia); le altre si aggiungono.
 */
export function mergeLines(a: OcrLine[], b: OcrLine[]): OcrLine[] {
  const conf = (l: OcrLine) => cleanOcrLine(l).confidence;
  let out = [...a];
  for (const m of b) {
    if (!m.bbox) {
      out.push(m);
      continue;
    }
    const mb = m.bbox;
    const clash = out.filter((l) => {
      if (!l.bbox) return false;
      const minH = Math.max(1, Math.min(l.bbox.y1 - l.bbox.y0, mb.y1 - mb.y0));
      return overlap(l.bbox.y0, l.bbox.y1, mb.y0, mb.y1) / minH > MERGE_OVERLAP && overlap(l.bbox.x0, l.bbox.x1, mb.x0, mb.x1) > 0;
    });
    if (clash.length === 0) out.push(m);
    else if (conf(m) > Math.max(...clash.map(conf))) out = [...out.filter((l) => !clash.includes(l)), m];
  }
  return out.sort((p, q) => (p.bbox?.y0 ?? 0) - (q.bbox?.y0 ?? 0) || (p.bbox?.x0 ?? 0) - (q.bbox?.x0 ?? 0));
}

/** Lato lungo del ritaglio: massimo 2400 px, ridotto se l'altezza mediana delle righe supera l'obiettivo. */
export function cropLongSide(pass1: OcrSideResult, k: number, area: BBox, target: number): number {
  const long = Math.max(area.x1 - area.x0, area.y1 - area.y0);
  const hs = pass1.lines
    .filter((l) => (l.words ?? []).some((w) => w.confidence >= AREA_MIN_WORD_CONF && alnum(w.text) >= 2))
    .map((l) => l.height * k)
    .sort((a, b) => a - b);
  const median = hs[Math.floor(hs.length / 2)];
  const scale = median && median > target ? target / median : 1;
  return Math.max(1, Math.min(CROP_LONG_SIDE, Math.round(long * scale)));
}

export async function recognizeSource(
  src: OcrSource,
  recognize: Recognizer,
  onRotating?: (r: boolean) => void,
  opts: { targetLineHeight?: number } = {},
): Promise<{ result: OcrSideResult; info: PipelineInfo }> {
  let calls = 0;
  const rec = (img: Uint8Array, stage: Stage) => {
    calls += 1;
    return recognize(img, stage);
  };
  // 1) passaggio veloce: canale minimo, così anche un logo colorato chiaro rientra nell'area
  const small = await src.render(null, PASS1_LONG_SIDE);
  let rotation: 0 | 90 | 270 = 0;
  let pass1 = await rec(encode(small, 'M', 0), 'pass1');
  if (pass1.confidence < LOW_CONFIDENCE) {
    onRotating?.(true);
    for (const r of [90, 270] as const) {
      const alt = await rec(encode(small, 'M', r), 'rotate');
      if (resultScore(alt) > resultScore(pass1)) {
        pass1 = alt;
        rotation = r;
      }
    }
    onRotating?.(false);
  }
  // 2) area del testo nelle coordinate della sorgente
  const found = textArea(pass1);
  let area: BBox | null = null;
  if (found) {
    const k = src.width / small.width;
    const b = unrotateBox(found, rotation, small.width, small.height);
    area = expandArea({ x0: b.x0 * k, y0: b.y0 * k, x1: b.x1 * k, y1: b.y1 * k }, src.width, src.height);
  }
  const crop = await src.render(area, cropLongSide(pass1, src.width / small.width, area ?? { x0: 0, y0: 0, x1: src.width, y1: src.height }, opts.targetLineHeight ?? TARGET_LINE_HEIGHT));
  // 3) due varianti sul ritaglio
  const l = await rec(encode(crop, 'L', rotation), 'L');
  const m = await rec(encode(crop, 'M', rotation), 'M');
  const lines = mergeLines(l.lines, m.lines);
  const result: OcrSideResult = { text: lines.map((x) => x.text).join('\n'), confidence: meanConfidence(lines), lines };
  return { result, info: { calls, rotation, area } };
}
