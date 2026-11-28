import { createScan, DbError, readAllForBackup, scanExists } from './db';
import { FIELD_KEYS, type ImageRecord, type ImageSide, type ScanRecord } from './types';

export const BACKUP_FORMAT = 1;

interface BackupImage {
  side: ImageSide;
  mime: string;
  width: number;
  height: number;
  data: string; // base64
}

interface BackupEntry {
  scan: ScanRecord;
  images: BackupImage[];
}

export interface BackupFile {
  app: 'cardscan';
  format: number;
  exportedAt: string;
  appVersion: string;
  scans: BackupEntry[];
}

export class BackupError extends Error {
  constructor(message: string, readonly technical: string) {
    super(message);
    this.name = 'BackupError';
  }
}

export function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(bin);
}

export function fromBase64(s: string): ArrayBuffer {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

export async function buildBackup(appVersion: string): Promise<BackupFile> {
  const all = await readAllForBackup();
  return {
    app: 'cardscan',
    format: BACKUP_FORMAT,
    exportedAt: new Date().toISOString(),
    appVersion,
    scans: all.map(({ scan, images }) => ({
      scan,
      images: images.map((i) => ({ side: i.side, mime: i.mime, width: i.width, height: i.height, data: toBase64(i.data) })),
    })),
  };
}

export function backupFileName(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `CardScan-backup-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.json`;
}

export async function buildBackupFile(appVersion: string): Promise<{ file: File; count: number }> {
  const backup = await buildBackup(appVersion);
  const file = new File([JSON.stringify(backup)], backupFileName(), { type: 'application/json' });
  return { file, count: backup.scans.length };
}

/* ------------------------------ validazione ------------------------------ */

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function invalid(detail: string): never {
  throw new BackupError('Il file non è un backup CardScan valido.', detail);
}

function validateScan(s: unknown, i: number): ScanRecord {
  if (!isObj(s)) invalid(`scans[${i}].scan non è un oggetto`);
  if (!isStr(s.id) || s.id.length < 8 || s.id.length > 64) invalid(`scans[${i}].scan.id non valido`);
  if (!isNum(s.createdAt) || !isNum(s.updatedAt)) invalid(`scans[${i}] date non valide`);
  if (s.status !== 'completa') invalid(`scans[${i}].status non valido`);
  if (!isObj(s.edited)) invalid(`scans[${i}].edited mancante`);
  const edited = s.edited;
  for (const k of FIELD_KEYS) if (!isStr(edited[k])) invalid(`scans[${i}].edited.${k} non è testo`);
  if (!Array.isArray(s.uncertain) || !s.uncertain.every((u) => (FIELD_KEYS as readonly string[]).includes(u as string))) invalid(`scans[${i}].uncertain non valido`);
  if (s.lastExportedAt !== null && !isNum(s.lastExportedAt)) invalid(`scans[${i}].lastExportedAt non valido`);
  if (!isObj(s.ocr)) invalid(`scans[${i}].ocr mancante`);
  if (typeof s.hasBack !== 'boolean') invalid(`scans[${i}].hasBack non valido`);
  if (s.extracted !== null && !isObj(s.extracted)) invalid(`scans[${i}].extracted non valido`);
  return {
    id: s.id,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    status: 'completa',
    draftStep: null,
    hasBack: s.hasBack,
    ocr: s.ocr as ScanRecord['ocr'],
    extracted: s.extracted as ScanRecord['extracted'],
    edited: Object.fromEntries(FIELD_KEYS.map((k) => [k, edited[k] as string])) as ScanRecord['edited'],
    uncertain: s.uncertain as ScanRecord['uncertain'],
    lastExportedAt: (s.lastExportedAt as number | null) ?? null,
    search: isStr(s.search) ? s.search : '',
  };
}

function validateImage(img: unknown, scanId: string, i: number): ImageRecord {
  if (!isObj(img)) invalid(`immagine ${i} non valida`);
  if (img.side !== 'front' && img.side !== 'back' && img.side !== 'thumb') invalid(`immagine ${i}: lato non valido`);
  if (!isStr(img.mime) || !/^image\/(jpeg|png|webp)$/.test(img.mime)) invalid(`immagine ${i}: MIME non valido`);
  if (!isNum(img.width) || !isNum(img.height) || img.width <= 0 || img.height <= 0) invalid(`immagine ${i}: dimensioni non valide`);
  if (!isStr(img.data) || !/^[A-Za-z0-9+/]*={0,2}$/.test(img.data)) invalid(`immagine ${i}: dati non validi`);
  return { scanId, side: img.side, mime: img.mime, width: img.width, height: img.height, data: fromBase64(img.data) };
}

export function parseBackup(text: string): Array<{ scan: ScanRecord; images: ImageRecord[] }> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new BackupError('Il file non è un backup CardScan valido.', `JSON non valido: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (!isObj(raw) || raw.app !== 'cardscan') invalid('campo app mancante o errato');
  if (!isNum(raw.format)) invalid('campo format mancante');
  if (raw.format > BACKUP_FORMAT) throw new BackupError('Il backup proviene da una versione più recente di CardScan. Aggiorna l\'app e riprova.', `format ${raw.format}`);
  if (!Array.isArray(raw.scans)) invalid('campo scans mancante');
  return raw.scans.map((entry: unknown, i: number) => {
    if (!isObj(entry)) invalid(`scans[${i}] non valido`);
    const scan = validateScan(entry.scan, i);
    if (!Array.isArray(entry.images)) invalid(`scans[${i}].images mancante`);
    return { scan, images: entry.images.map((img: unknown, j: number) => validateImage(img, scan.id, j)) };
  });
}

export interface ImportSummary {
  imported: number;
  skipped: number;
}

/** Unione: gli ID già presenti vengono saltati, nulla viene sovrascritto. */
export async function importBackup(text: string): Promise<ImportSummary> {
  const entries = parseBackup(text);
  let imported = 0;
  let skipped = 0;
  for (const { scan, images } of entries) {
    if (await scanExists(scan.id)) {
      skipped += 1;
      continue;
    }
    try {
      await createScan(scan, images);
      imported += 1;
    } catch (e) {
      if (e instanceof DbError && e.code === 'exists') skipped += 1;
      else throw e;
    }
  }
  return { imported, skipped };
}
