import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { buildSearch, normalizeText } from './normalize';
import type { ImageRecord, ImageSide, ScanRecord } from './types';

export const DB_NAME = 'cardscan';
export const DB_VERSION = 1;
const IMAGE_SIDES: ImageSide[] = ['front', 'back', 'thumb'];

interface Schema extends DBSchema {
  scans: { key: string; value: ScanRecord; indexes: { createdAt: number } };
  images: { key: [string, ImageSide]; value: ImageRecord };
}

export type DbErrorCode = 'quota' | 'open' | 'blocked' | 'notfound' | 'exists' | 'unknown';

export class DbError extends Error {
  constructor(
    message: string,
    readonly code: DbErrorCode,
    readonly technical: string,
  ) {
    super(message);
    this.name = 'DbError';
  }
}

let dbPromise: Promise<IDBPDatabase<Schema>> | null = null;

function errName(e: unknown): string {
  return e && typeof e === 'object' && 'name' in e ? String((e as { name: unknown }).name) : '';
}

function errText(e: unknown): string {
  if (e instanceof Error) return `${e.name}: ${e.message}`;
  return String(e);
}

export function mapDbError(e: unknown): DbError {
  if (e instanceof DbError) return e;
  const name = errName(e);
  if (name === 'QuotaExceededError') {
    return new DbError(
      'Spazio di archiviazione esaurito. Esporta un backup ed elimina alcune scansioni, poi riprova.',
      'quota',
      errText(e),
    );
  }
  return new DbError('Errore dell\'archivio locale.', 'unknown', errText(e));
}

/** Migrazioni esplicite: ogni versione aggiunge solo ciò che le serve. */
function upgrade(db: IDBPDatabase<Schema>, oldVersion: number): void {
  if (oldVersion < 1) {
    const scans = db.createObjectStore('scans', { keyPath: 'id' });
    scans.createIndex('createdAt', 'createdAt');
    db.createObjectStore('images', { keyPath: ['scanId', 'side'] });
  }
}

export function getDb(): Promise<IDBPDatabase<Schema>> {
  if (!dbPromise) {
    const p = openDB<Schema>(DB_NAME, DB_VERSION, {
      upgrade: (db, oldVersion) => upgrade(db, oldVersion),
      blocked: () => {
        // un'altra scheda con una versione precedente tiene aperto il database
      },
      blocking: () => {
        // una versione più recente vuole aggiornare: chiudi la connessione
        closeDb();
      },
      terminated: () => {
        dbPromise = null;
      },
    });
    dbPromise = withTimeout(p).catch((e: unknown) => {
      dbPromise = null;
      if (e instanceof DbError) throw e;
      throw new DbError('Impossibile aprire l\'archivio locale. Chiudi le altre schede di CardScan e riprova.', 'open', errText(e));
    });
    dbPromise.then((db) => {
      db.addEventListener('versionchange', () => closeDb());
    }, () => undefined);
  }
  return dbPromise;
}

function withTimeout<T>(p: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(
      () => reject(new DbError('L\'archivio è bloccato da un\'altra scheda di CardScan. Chiudila e riprova.', 'blocked', 'open timeout (blocked)')),
      8000,
    );
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

export function closeDb(): void {
  const p = dbPromise;
  dbPromise = null;
  p?.then((db) => db.close(), () => undefined);
}

/**
 * Esegue un'operazione; su UnknownError o InvalidStateError (tipici di WebKit
 * dopo il ritorno dal background) riapre il database e riprova una sola volta.
 */
async function run<T>(op: (db: IDBPDatabase<Schema>) => Promise<T>): Promise<T> {
  try {
    return await op(await getDb());
  } catch (e) {
    const name = errName(e);
    if (name === 'UnknownError' || name === 'InvalidStateError') {
      closeDb();
      try {
        return await op(await getDb());
      } catch (e2) {
        throw mapDbError(e2);
      }
    }
    throw mapDbError(e);
  }
}

let persistRequested = false;
async function requestPersist(): Promise<void> {
  if (persistRequested) return;
  persistRequested = true;
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {
    // persist() è solo una richiesta: il rifiuto non impedisce il salvataggio
  }
}

export function withSearch(scan: ScanRecord): ScanRecord {
  return { ...scan, search: buildSearch(scan.edited.firstName, scan.edited.lastName, scan.edited.company) };
}

/** Crea una nuova scansione con add(): non può sovrascrivere scansioni esistenti. */
export async function createScan(scan: ScanRecord, images: ImageRecord[] = []): Promise<void> {
  await run(async (db) => {
    const tx = db.transaction(['scans', 'images'], 'readwrite');
    const done = tx.done;
    try {
      await tx.objectStore('scans').add(withSearch(scan));
      for (const img of images) {
        if (img.scanId !== scan.id) throw new DbError('Immagine non associata alla scansione.', 'unknown', 'scanId mismatch');
        await tx.objectStore('images').put(img);
      }
    } catch (e) {
      try {
        tx.abort();
      } catch {
        // transazione già chiusa
      }
      await done.catch(() => undefined);
      if (errName(e) === 'ConstraintError') throw new DbError('Scansione già presente.', 'exists', errText(e));
      throw e;
    }
    await done;
  });
  void requestPersist();
}

/** Aggiorna solo la scansione indicata (deve esistere). */
export async function updateScan(id: string, patch: Partial<Omit<ScanRecord, 'id' | 'createdAt'>>): Promise<ScanRecord> {
  return run(async (db) => {
    const tx = db.transaction('scans', 'readwrite');
    const current = await tx.store.get(id);
    if (!current) {
      tx.abort();
      await tx.done.catch(() => undefined);
      throw new DbError('Scansione non trovata.', 'notfound', `scan ${id} not found`);
    }
    const next = withSearch({ ...current, ...patch, id: current.id, createdAt: current.createdAt, updatedAt: Date.now() });
    await tx.store.put(next);
    await tx.done;
    return next;
  });
}

/** Salva un'immagine della scansione in uso (la scansione deve esistere). */
export async function putImages(scanId: string, images: ImageRecord[]): Promise<void> {
  await run(async (db) => {
    const tx = db.transaction(['scans', 'images'], 'readwrite');
    const exists = await tx.objectStore('scans').getKey(scanId);
    if (!exists) {
      tx.abort();
      await tx.done.catch(() => undefined);
      throw new DbError('Scansione non trovata.', 'notfound', `scan ${scanId} not found`);
    }
    for (const img of images) {
      if (img.scanId !== scanId) throw new DbError('Immagine non associata alla scansione.', 'unknown', 'scanId mismatch');
      await tx.objectStore('images').put(img);
    }
    await tx.done;
  });
}

export async function deleteImage(scanId: string, side: ImageSide): Promise<void> {
  await run((db) => db.delete('images', [scanId, side]));
}

export async function getScan(id: string): Promise<ScanRecord | undefined> {
  return run((db) => db.get('scans', id));
}

export async function getImage(scanId: string, side: ImageSide): Promise<ImageRecord | undefined> {
  return run((db) => db.get('images', [scanId, side]));
}

/** Scansioni complete, dalla più recente (solo metadati, nessuna immagine). */
export async function listScans(): Promise<ScanRecord[]> {
  return run(async (db) => {
    const all = await db.getAllFromIndex('scans', 'createdAt');
    return all.filter((s) => s.status === 'completa').reverse();
  });
}

export async function getDraft(): Promise<ScanRecord | undefined> {
  return run(async (db) => {
    const all = await db.getAllFromIndex('scans', 'createdAt');
    return all.filter((s) => s.status === 'bozza').pop();
  });
}

export async function searchScans(query: string): Promise<ScanRecord[]> {
  const q = normalizeText(query);
  const all = await listScans();
  if (!q) return all;
  const terms = q.split(' ');
  return all.filter((s) => terms.every((t) => s.search.includes(t)));
}

/** Elimina scansione e immagini nella stessa transazione. */
export async function deleteScan(id: string): Promise<void> {
  await run(async (db) => {
    const tx = db.transaction(['scans', 'images'], 'readwrite');
    await tx.objectStore('scans').delete(id);
    for (const side of IMAGE_SIDES) await tx.objectStore('images').delete([id, side]);
    await tx.done;
  });
}

export async function storageEstimate(): Promise<{ usage: number; quota: number } | null> {
  try {
    if (!navigator.storage?.estimate) return null;
    const e = await navigator.storage.estimate();
    return { usage: e.usage ?? 0, quota: e.quota ?? 0 };
  } catch {
    return null;
  }
}

/** Esportazione interna per il backup: tutte le scansioni complete con immagini. */
export async function readAllForBackup(): Promise<Array<{ scan: ScanRecord; images: ImageRecord[] }>> {
  return run(async (db) => {
    const tx = db.transaction(['scans', 'images'], 'readonly');
    const scans = (await tx.objectStore('scans').getAll()).filter((s) => s.status === 'completa');
    const out: Array<{ scan: ScanRecord; images: ImageRecord[] }> = [];
    for (const scan of scans) {
      const images: ImageRecord[] = [];
      for (const side of IMAGE_SIDES) {
        const img = await tx.objectStore('images').get([scan.id, side]);
        if (img) images.push(img);
      }
      out.push({ scan, images });
    }
    await tx.done;
    return out;
  });
}

export async function scanExists(id: string): Promise<boolean> {
  return run(async (db) => (await db.getKey('scans', id)) !== undefined);
}
