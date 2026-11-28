import type { OcrSideResult } from '../../src/lib/types';

/** Costruisce un risultato OCR da testo: la prima riga può essere più alta. */
export function side(text: string, heights: Record<number, number> = {}): OcrSideResult {
  const rows = text.split('\n').map((t) => t.trim()).filter(Boolean);
  return {
    text: rows.join('\n'),
    confidence: 90,
    lines: rows.map((t, i) => ({ text: t, confidence: 90, height: heights[i] ?? 20 })),
  };
}
