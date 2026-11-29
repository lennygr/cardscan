import type { OcrLine } from './types';

/** Parole alle estremità della riga sotto questa confidenza: eliminate. */
export const EDGE_WORD_MIN_CONF = 40;
/** Parole di 1–2 caratteri alle estremità sotto questa confidenza: eliminate. */
export const EDGE_SHORT_WORD_MIN_CONF = 60;
/** Righe sotto questa confidenza (dopo la pulizia): rumore. */
export const NOISE_LINE_CONF = 45;

export interface CleanLine {
  text: string;
  confidence: number;
  /** Rumore (trama dello sfondo, logo illeggibile): mai nei campi né nelle Note. */
  noise: boolean;
}

const WELL_FORMED = /[A-Za-z0-9._%+-]{2,}@[A-Za-z0-9-]{2,}(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}|\bwww\.[A-Za-z0-9-]{2,}(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/;
const alnumCount = (s: string) => (s.match(/[\p{L}\p{N}]/gu) ?? []).length;

/** "0 1 7 4 0 7 8 0 1 8 2" → "01740780182" (almeno 5 cifre singole separate da spazi). */
export function joinSpacedDigits(s: string): string {
  return s.replace(/(?<![\p{L}\p{N}])\d(?:[ \u00a0]\d){4,}(?![\p{L}\p{N}])/gu, (m) => m.replace(/[ \u00a0]/g, ''));
}

const EDGE_CONNECTOR = /^(?:&|and|e|und|et|\+|-|\/)$/i;

function dropEdgeWords(line: OcrLine): { text: string; confidence: number } {
  const words = line.words ?? [];
  if (words.length === 0) return { text: line.text, confidence: line.confidence };
  const bad = (w: { text: string; confidence: number }) => {
    const n = alnumCount(w.text);
    if (WELL_FORMED.test(w.text)) return false;
    return w.confidence < EDGE_WORD_MIN_CONF || (n >= 1 && n <= 2 && w.text.length <= 2 && w.confidence < EDGE_SHORT_WORD_MIN_CONF);
  };
  // parola da tenere anche se poco affidabile: eliminandola resterebbe un collegamento all'estremità
  // ("Pierce & PIERCE"), oppure ripete un'altra parola tenuta nella stessa riga
  const keep = (i: number, next: number) => {
    const w = words[i]!;
    const n = words[next];
    if (n && EDGE_CONNECTOR.test(n.text)) return true;
    const lw = w.text.toLowerCase();
    return /^\p{L}{3,}$/u.test(w.text) && words.some((o, j) => j !== i && !bad(o) && o.text.toLowerCase() === lw);
  };
  let a = 0;
  let b = words.length;
  while (a < b && bad(words[a]!) && !keep(a, a + 1)) a++;
  while (b > a && bad(words[b - 1]!) && !keep(b - 1, b - 2)) b--;
  if (a === b) return { text: '', confidence: 0 };
  let text = line.text.trim();
  for (const w of words.slice(0, a)) {
    if (text.startsWith(w.text)) text = text.slice(w.text.length).trimStart();
  }
  for (const w of words.slice(b).reverse()) {
    if (text.endsWith(w.text)) text = text.slice(0, -w.text.length).trimEnd();
  }
  const kept = words.slice(a, b);
  const chars = kept.reduce((s, w) => s + w.text.length, 0);
  const confidence = a === 0 && b === words.length ? line.confidence : Math.round(kept.reduce((s, w) => s + w.confidence * w.text.length, 0) / Math.max(1, chars));
  return { text, confidence };
}

/**
 * Pulizia di una riga OCR: parole poco affidabili alle estremità, cifre spaziate unite,
 * classificazione come rumore.
 */
export function cleanOcrLine(line: OcrLine): CleanLine {
  const trimmed = dropEdgeWords(line);
  const text = joinSpacedDigits(trimmed.text);
  const tokens = text.split(/\s+/).filter((t) => alnumCount(t) > 0);
  // token di 1–2 caratteri (le cifre pure non contano: "02 12 34 56" è un numero di telefono)
  const short = tokens.filter((t) => t.length <= 2 && !/^\d+$/.test(t)).length;
  // Tesseract assegna spesso confidenze basse a email e siti letti correttamente (un'unica
  // "parola" con @ e punti): una struttura ben formata non è mai rumore per sola confidenza.
  const lowConf = trimmed.confidence < NOISE_LINE_CONF && !WELL_FORMED.test(text);
  const noise = lowConf || alnumCount(text) < 3 || short > tokens.length / 2;
  return { text, confidence: trimmed.confidence, noise };
}
