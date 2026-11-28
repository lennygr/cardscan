import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  closeDb,
  createScan,
  DbError,
  deleteScan,
  getDraft,
  getImage,
  getScan,
  listScans,
  putImages,
  searchScans,
  updateScan,
} from '../../src/lib/db';
import { buildBackup, importBackup, parseBackup } from '../../src/lib/backup';
import { emptyContact, type ImageRecord, type ScanRecord } from '../../src/lib/types';

function scan(id: string, p: Partial<ScanRecord['edited']> = {}, extra: Partial<ScanRecord> = {}): ScanRecord {
  return {
    id,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    status: 'completa',
    draftStep: null,
    hasBack: false,
    ocr: { front: { text: 'x', confidence: 80, lines: [] }, back: null },
    extracted: null,
    edited: { ...emptyContact(), ...p },
    uncertain: [],
    lastExportedAt: null,
    search: '',
    ...extra,
  };
}

function img(scanId: string, side: ImageRecord['side'], byte = 1): ImageRecord {
  return { scanId, side, mime: 'image/jpeg', width: 10, height: 5, data: new Uint8Array([byte, 2, 3, 255]).buffer };
}

beforeEach(() => {
  closeDb();
  globalThis.indexedDB = new IDBFactory();
});
afterEach(() => closeDb());

describe('database IndexedDB', () => {
  it('add, lettura e immagini', async () => {
    await createScan(scan('aaaaaaaa-1', { firstName: 'Mario', lastName: 'Rossi' }), [img('aaaaaaaa-1', 'front'), img('aaaaaaaa-1', 'thumb')]);
    const s = await getScan('aaaaaaaa-1');
    expect(s?.edited.firstName).toBe('Mario');
    expect(s?.search).toBe('mario rossi');
    const front = await getImage('aaaaaaaa-1', 'front');
    expect(new Uint8Array(front!.data)).toEqual(new Uint8Array([1, 2, 3, 255]));
  });

  it('nessuna sovrascrittura: add con ID esistente fallisce e lascia intatto il record', async () => {
    await createScan(scan('aaaaaaaa-1', { firstName: 'Mario' }));
    await expect(createScan(scan('aaaaaaaa-1', { firstName: 'Intruso' }))).rejects.toMatchObject({ code: 'exists' });
    expect((await getScan('aaaaaaaa-1'))?.edited.firstName).toBe('Mario');
  });

  it('aggiornamento tocca solo la scansione indicata', async () => {
    await createScan(scan('aaaaaaaa-1', { firstName: 'Mario' }));
    await createScan(scan('bbbbbbbb-2', { firstName: 'Laura' }));
    const created = (await getScan('aaaaaaaa-1'))!.createdAt;
    const u = await updateScan('aaaaaaaa-1', { edited: { ...emptyContact(), firstName: 'Mario', company: 'Acme' } });
    expect(u.search).toBe('mario acme');
    expect(u.createdAt).toBe(created);
    expect((await getScan('bbbbbbbb-2'))?.edited.firstName).toBe('Laura');
    await expect(updateScan('zzzzzzzz-9', { status: 'completa' })).rejects.toMatchObject({ code: 'notfound' });
    expect(await getScan('zzzzzzzz-9')).toBeUndefined();
    await expect(putImages('zzzzzzzz-9', [img('zzzzzzzz-9', 'front')])).rejects.toMatchObject({ code: 'notfound' });
  });

  it('eliminazione a cascata (scansione + immagini) senza toccare le altre', async () => {
    await createScan(scan('aaaaaaaa-1'), [img('aaaaaaaa-1', 'front'), img('aaaaaaaa-1', 'back'), img('aaaaaaaa-1', 'thumb')]);
    await createScan(scan('bbbbbbbb-2'), [img('bbbbbbbb-2', 'front')]);
    await deleteScan('aaaaaaaa-1');
    expect(await getScan('aaaaaaaa-1')).toBeUndefined();
    for (const side of ['front', 'back', 'thumb'] as const) expect(await getImage('aaaaaaaa-1', side)).toBeUndefined();
    expect(await getScan('bbbbbbbb-2')).toBeDefined();
    expect(await getImage('bbbbbbbb-2', 'front')).toBeDefined();
  });

  it('ricerca senza maiuscole e accenti; elenco ordinato; bozze escluse', async () => {
    await createScan(scan('aaaaaaaa-1', { firstName: 'Niccolò', lastName: 'Bianchi' }, { createdAt: 1 }));
    await createScan(scan('bbbbbbbb-2', { company: 'Società Élite S.r.l.' }, { createdAt: 2 }));
    await createScan(scan('cccccccc-3', { firstName: 'Bozza' }, { createdAt: 3, status: 'bozza', draftStep: 'back' }));
    expect((await listScans()).map((s) => s.id)).toEqual(['bbbbbbbb-2', 'aaaaaaaa-1']);
    expect((await searchScans('NICCOLO')).map((s) => s.id)).toEqual(['aaaaaaaa-1']);
    expect((await searchScans('societa elite')).map((s) => s.id)).toEqual(['bbbbbbbb-2']);
    expect((await searchScans('bozza')).length).toBe(0);
    expect((await searchScans('')).length).toBe(2);
    expect((await getDraft())?.id).toBe('cccccccc-3');
  });

  it('persistenza dopo la riapertura', async () => {
    await createScan(scan('aaaaaaaa-1', { lastName: 'Verdi' }), [img('aaaaaaaa-1', 'front')]);
    closeDb();
    expect((await getScan('aaaaaaaa-1'))?.edited.lastName).toBe('Verdi');
    expect(await getImage('aaaaaaaa-1', 'front')).toBeDefined();
  });

  it('QuotaExceededError simulato → DbError "quota" e nessun record parziale', async () => {
    const proto = IDBObjectStore.prototype;
    const original = proto.put;
    proto.put = function () {
      throw new DOMException('Quota superata', 'QuotaExceededError');
    };
    try {
      const err = await createScan(scan('aaaaaaaa-1'), [img('aaaaaaaa-1', 'front')]).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(DbError);
      expect((err as DbError).code).toBe('quota');
      expect((err as DbError).message).toMatch(/backup/);
    } finally {
      proto.put = original;
    }
    // la transazione è stata annullata: nessuna scansione parziale
    expect(await getScan('aaaaaaaa-1')).toBeUndefined();
  });
});

describe('backup', () => {
  it('esporta e reimporta; ID già presenti saltati, nessuna sovrascrittura', async () => {
    await createScan(scan('aaaaaaaa-1', { firstName: 'Mario' }, { lastExportedAt: 123 }), [img('aaaaaaaa-1', 'front', 7), img('aaaaaaaa-1', 'thumb')]);
    await createScan(scan('bbbbbbbb-2', { company: 'Orion' }));
    await createScan(scan('cccccccc-3', {}, { status: 'bozza', draftStep: 'back' }));
    const backup = await buildBackup('1.0.0');
    expect(backup.scans.length).toBe(2); // le bozze non entrano nel backup
    const json = JSON.stringify(backup);

    // database nuovo: tutto importato
    closeDb();
    globalThis.indexedDB = new IDBFactory();
    await createScan(scan('aaaaaaaa-1', { firstName: 'Locale' }));
    const summary = await importBackup(json);
    expect(summary).toEqual({ imported: 1, skipped: 1 });
    expect((await getScan('aaaaaaaa-1'))?.edited.firstName).toBe('Locale');
    expect((await getScan('bbbbbbbb-2'))?.edited.company).toBe('Orion');

    // seconda importazione: tutto saltato
    expect(await importBackup(json)).toEqual({ imported: 0, skipped: 2 });

    // dati immagine integri
    closeDb();
    globalThis.indexedDB = new IDBFactory();
    await importBackup(json);
    const front = await getImage('aaaaaaaa-1', 'front');
    expect(new Uint8Array(front!.data)).toEqual(new Uint8Array([7, 2, 3, 255]));
    expect((await getScan('aaaaaaaa-1'))?.lastExportedAt).toBe(123);
  });

  it('valida lo schema', () => {
    expect(() => parseBackup('non json')).toThrow(/non è un backup/);
    expect(() => parseBackup('{"app":"altro","format":1,"scans":[]}')).toThrow(/non è un backup/);
    expect(() => parseBackup('{"app":"cardscan","format":99,"scans":[]}')).toThrow(/più recente/);
    expect(() => parseBackup('{"app":"cardscan","format":1,"scans":[{"scan":{"id":"x"},"images":[]}]}')).toThrow();
    expect(parseBackup('{"app":"cardscan","format":1,"scans":[]}')).toEqual([]);
  });
});
