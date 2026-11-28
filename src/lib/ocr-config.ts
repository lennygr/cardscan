import type { OcrLine, OcrSideResult } from './types';

/** PSM 3 (segmentazione automatica): nei test mantiene intere le righe di indirizzo, PSM 11 le spezza. */
export const OCR_PSM = '3';
export const OCR_LANGS = 'ita+eng';
/** Sotto questa confidenza media si riprova ruotando di 90° e 270°. */
export const LOW_CONFIDENCE = 60;
export const SIDE_TIMEOUT_MS = 120_000;

export const OCR_PARAMS = {
  tessedit_pageseg_mode: OCR_PSM,
  preserve_interword_spaces: '1',
  user_defined_dpi: '300',
};

interface TLine {
  text: string;
  confidence: number;
  bbox: { y0: number; y1: number };
}
interface TPage {
  text: string;
  confidence: number;
  blocks: Array<{ paragraphs: Array<{ lines: TLine[] }> }> | null;
}

/** Converte il risultato di Tesseract nella struttura dell'app. */
export function toSideResult(page: TPage): OcrSideResult {
  const lines: OcrLine[] = [];
  for (const b of page.blocks ?? []) {
    for (const p of b.paragraphs) {
      for (const l of p.lines) {
        const text = l.text.replace(/\s+$/, '');
        if (text.trim()) lines.push({ text, confidence: Math.round(l.confidence), height: Math.round(l.bbox.y1 - l.bbox.y0) });
      }
    }
  }
  const text = page.text.trim();
  // confidenza media pesata per lunghezza delle righe (0 se nessun testo)
  const totalChars = lines.reduce((s, l) => s + l.text.length, 0);
  const confidence = totalChars > 0 ? Math.round(lines.reduce((s, l) => s + l.confidence * l.text.length, 0) / totalChars) : 0;
  return { text, confidence, lines };
}

/** Punteggio per scegliere tra orientamenti: confidenza, poi quantità di testo. */
export function resultScore(r: OcrSideResult): number {
  const chars = r.lines.reduce((s, l) => s + l.text.replace(/\s/g, '').length, 0);
  return r.confidence * 1000 + Math.min(chars, 999);
}
