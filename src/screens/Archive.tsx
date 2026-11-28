import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import type { Nav } from '../App';
import { ErrorBox, formatBytes, Sheet } from '../components/common';
import { IconDownload, IconSearch, IconShare, IconUpload } from '../components/Icons';
import { buildBackupFile, importBackup, type ImportSummary } from '../lib/backup';
import { listScans, searchScans, storageEstimate } from '../lib/db';
import { APP_VERSION, toAppError, type AppError } from '../lib/errors';
import { shareFile } from '../lib/share';
import { normalizeText } from '../lib/normalize';
import type { ScanRecord } from '../lib/types';
import { ScanRow } from './Home';

export function Archive({ nav }: { nav: Nav }) {
  const [query, setQuery] = useState('');
  const [scans, setScans] = useState<ScanRecord[] | null>(null);
  const [total, setTotal] = useState(0);
  const [usage, setUsage] = useState<{ usage: number; quota: number } | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const [backup, setBackup] = useState<{ file: File; count: number } | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [importing, setImporting] = useState(false);
  const importRef = useRef<HTMLInputElement>(null);
  const seq = useRef(0);

  const refresh = (q: string) => {
    const my = ++seq.current;
    Promise.all([searchScans(q), normalizeText(q) ? listScans() : Promise.resolve(null)]).then(
      ([res, all]) => {
        if (my !== seq.current) return;
        setScans(res);
        setTotal(all ? all.length : res.length);
      },
      (e: unknown) => setError(toAppError('Apertura archivio', e)),
    );
  };
  useEffect(() => {
    refresh(query);
  }, [query]);
  useEffect(() => {
    void storageEstimate().then(setUsage);
  }, [summary]);

  const prepareBackup = async () => {
    setError(null);
    setPreparing(true);
    try {
      setBackup(await buildBackupFile(APP_VERSION));
    } catch (e) {
      setError(toAppError('Preparazione backup', e));
    } finally {
      setPreparing(false);
    }
  };

  const onImport = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setError(null);
    setImporting(true);
    try {
      const res = await importBackup(await f.text());
      setSummary(res);
      refresh(query);
    } catch (err) {
      setError(toAppError('Importazione backup', err));
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="archive">
      <h1 className="page-title">Archivio</h1>
      <div className="search">
        <IconSearch size={20} />
        <input
          type="search"
          placeholder="Cerca per nome, cognome o azienda"
          aria-label="Cerca nell'archivio"
          value={query}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {error && <ErrorBox error={error} />}

      {scans && (
        <>
          <p className="muted small" data-testid="archive-count">
            {query.trim() ? `${scans.length} di ${total}` : total === 1 ? '1 scansione' : `${total} scansioni`}
            {usage && usage.usage > 0 ? ` · ${formatBytes(usage.usage)} usati` : ''}
          </p>
          {scans.length === 0 ? (
            <div className="empty">
              <p>{query.trim() ? 'Nessun risultato.' : 'L\'archivio è vuoto.'}</p>
            </div>
          ) : (
            <ul className="scan-list">
              {scans.map((s) => (
                <ScanRow key={s.id} scan={s} onOpen={() => nav.go({ name: 'detail', id: s.id })} />
              ))}
            </ul>
          )}
        </>
      )}

      <section className="card backup" aria-labelledby="backup-title">
        <h2 id="backup-title">Backup</h2>
        <p className="muted small">L'archivio resta solo su questo dispositivo. Se elimini l'icona dalla schermata Home, va perso: salva un backup su File.</p>
        <div className="btn-pair">
          <button type="button" className="btn btn-secondary" disabled={preparing} onClick={() => void prepareBackup()}>
            <IconDownload size={20} />
            {preparing ? 'Preparazione…' : 'Esporta backup'}
          </button>
          <button type="button" className="btn btn-secondary" disabled={importing} onClick={() => importRef.current?.click()}>
            <IconUpload size={20} />
            {importing ? 'Importazione…' : 'Importa backup'}
          </button>
        </div>
        <input ref={importRef} className="file-input" type="file" accept="application/json,.json" tabIndex={-1} aria-hidden="true" data-testid="backup-input" onChange={(e) => void onImport(e)} />
      </section>

      {backup && (
        <Sheet
          title="Backup pronto"
          message={`${backup.count === 1 ? '1 scansione' : `${backup.count} scansioni`} · ${formatBytes(backup.file.size)}. Scegli «Salva su File» nel foglio di condivisione.`}
          onClose={() => setBackup(null)}
        >
          <button
            type="button"
            className="btn btn-primary btn-block"
            onClick={() => {
              const f = backup.file;
              // sincrono nel gestore del tocco
              shareFile(f).then(
                (o) => {
                  setBackup(null);
                  if (o === 'shared') nav.toast('Condivisione completata — completa il salvataggio nell\'interfaccia di iOS');
                  else if (o === 'downloaded') nav.toast('Backup scaricato');
                },
                (e: unknown) => {
                  setBackup(null);
                  setError(toAppError('Esportazione backup', e));
                },
              );
            }}
          >
            <IconShare size={20} />
            Condividi backup
          </button>
          <button type="button" className="btn btn-secondary btn-block" onClick={() => setBackup(null)}>
            Annulla
          </button>
        </Sheet>
      )}

      {summary && (
        <Sheet title="Importazione completata" message={`Importate ${summary.imported}, saltate ${summary.skipped} (già presenti).`} onClose={() => setSummary(null)}>
          <button type="button" className="btn btn-primary btn-block" onClick={() => setSummary(null)}>
            OK
          </button>
        </Sheet>
      )}
    </div>
  );
}
