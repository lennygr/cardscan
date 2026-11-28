export const FIELD_KEYS = [
  'firstName',
  'lastName',
  'company',
  'title',
  'phone',
  'mobile',
  'email',
  'website',
  'street',
  'postalCode',
  'city',
  'province',
  'country',
  'notes',
] as const;

export type FieldKey = (typeof FIELD_KEYS)[number];

export interface ExtractedField {
  value: string;
  uncertain: boolean;
  /** Riga OCR da cui proviene il valore (null se assente). */
  source: string | null;
}

export type Extracted = Record<FieldKey, ExtractedField>;
export type ContactData = Record<FieldKey, string>;

export interface BBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface OcrWord {
  text: string;
  confidence: number;
  bbox: BBox;
}

export interface OcrLine {
  text: string;
  confidence: number;
  /** Altezza della bbox in pixel (segnale debole per l'azienda). */
  height: number;
  /** Riquadro della riga nell'immagine elaborata (assente nei dati precedenti). */
  bbox?: BBox;
  /** Parole della riga con confidenza e riquadro (assenti nei dati precedenti). */
  words?: OcrWord[];
}

export interface OcrSideResult {
  text: string;
  confidence: number;
  lines: OcrLine[];
}

export type Side = 'front' | 'back';
export type ImageSide = Side | 'thumb';
export type ScanStatus = 'bozza' | 'completa';
/** Passo raggiunto da una bozza (per la ripresa dopo un ricaricamento). */
export type DraftStep = 'back' | 'process';

export interface ScanRecord {
  id: string;
  createdAt: number;
  updatedAt: number;
  status: ScanStatus;
  draftStep: DraftStep | null;
  hasBack: boolean;
  ocr: { front: OcrSideResult | null; back: OcrSideResult | null };
  extracted: Extracted | null;
  edited: ContactData;
  uncertain: FieldKey[];
  lastExportedAt: number | null;
  /** Nome, cognome e azienda normalizzati (minuscolo, senza accenti). */
  search: string;
}

export interface ImageRecord {
  scanId: string;
  side: ImageSide;
  data: ArrayBuffer;
  mime: string;
  width: number;
  height: number;
}

export function emptyContact(): ContactData {
  return Object.fromEntries(FIELD_KEYS.map((k) => [k, ''])) as ContactData;
}

export function emptyExtracted(): Extracted {
  return Object.fromEntries(FIELD_KEYS.map((k) => [k, { value: '', uncertain: false, source: null }])) as Extracted;
}
