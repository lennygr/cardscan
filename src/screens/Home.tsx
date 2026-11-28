import { useEffect, useState } from 'react';
import type { Nav } from '../App';
import { ErrorBox, formatDate, Sheet, StoredImage } from '../components/common';
import { IconCamera, IconChevronRight, Logo } from '../components/Icons';
import { deleteScan, getDraft, listScans } from '../lib/db';
import { toAppError, type AppError } from '../lib/errors';
import type { ScanRecord } from '../lib/types';

export function ScanRow({ scan, onOpen }: { scan: ScanRecord; onOpen: () => void }) {
  const name = [scan.edited.firstName, scan.edited.lastName].filter(Boolean).join(' ');
  return (
    <li>
      <button type="button" className="scan-row" onClick={onOpen}>
        <StoredImage scanId={scan.id} side="thumb" alt="" className="scan-thumb" />
        <span className="scan-text">
          <span className="scan-name">{name || scan.edited.company || 'Senza nome'}</span>
          {name && scan.edited.company && <span className="scan-company">{scan.edited.company}</span>}
          <span className="scan-date">{formatDate(scan.createdAt)}</span>
        </span>
        <IconChevronRight size={20} />
      </button>
    </li>
  );
}

export function Home({ nav }: { nav: Nav }) {
  const [scans, setScans] = useState<ScanRecord[] | null>(null);
  const [draft, setDraft] = useState<ScanRecord | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const [askDraft, setAskDraft] = useState(false);

  const load = () => {
    setError(null);
    Promise.all([listScans(), getDraft()]).then(
      ([s, d]) => {
        setScans(s);
        setDraft(d ?? null);
      },
      (e: unknown) => setError(toAppError('Apertura archivio', e)),
    );
  };
  useEffect(load, []);

  const discardDraft = (then?: () => void) => {
    if (!draft) return;
    deleteScan(draft.id).then(
      () => {
        setDraft(null);
        setAskDraft(false);
        then?.();
      },
      (e: unknown) => setError(toAppError('Eliminazione bozza', e)),
    );
  };

  return (
    <div className="home">
      <header className="home-hero">
        <Logo size={56} />
        <h1>CardScan</h1>
        <p className="tagline">I tuoi contatti, senza digitare.</p>
      </header>

      {error && (
        <ErrorBox error={error}>
          <button type="button" className="btn btn-small btn-secondary" onClick={load}>
            Riprova
          </button>
        </ErrorBox>
      )}

      {draft && (
        <section className="card draft-card" aria-label="Scansione in sospeso">
          <div>
            <strong>Scansione in sospeso</strong>
            <span className="muted">Iniziata il {formatDate(draft.createdAt)}</span>
          </div>
          <div className="row-actions">
            <button type="button" className="btn btn-small btn-secondary" onClick={() => nav.go({ name: 'scan', resume: draft })}>
              Riprendi
            </button>
            <button type="button" className="btn btn-small btn-danger-ghost" onClick={() => discardDraft()}>
              Scarta
            </button>
          </div>
        </section>
      )}

      {scans && (
        <section className="recent" aria-labelledby="recent-title">
          <div className="section-head">
            <h2 id="recent-title">Recenti</h2>
            <span className="muted" data-testid="total-count">
              {scans.length === 1 ? '1 scansione' : `${scans.length} scansioni`}
            </span>
          </div>
          {scans.length === 0 ? (
            <div className="empty">
              <p>Nessun biglietto ancora.</p>
              <p className="muted">Tocca «Nuovo biglietto» e fotografa il fronte: al resto pensa CardScan.</p>
            </div>
          ) : (
            <ul className="scan-list">
              {scans.slice(0, 5).map((s) => (
                <ScanRow key={s.id} scan={s} onOpen={() => nav.go({ name: 'detail', id: s.id })} />
              ))}
            </ul>
          )}
        </section>
      )}

      <div className="primary-dock">
        <button type="button" className="btn btn-primary btn-large btn-block" onClick={() => (draft ? setAskDraft(true) : nav.go({ name: 'scan' }))}>
          <IconCamera />
          Nuovo biglietto
        </button>
      </div>

      {askDraft && draft && (
        <Sheet title="Scansione in sospeso" message="Hai una scansione non completata. Riprenderla o scartarla per iniziarne una nuova?" onClose={() => setAskDraft(false)}>
          <button type="button" className="btn btn-primary btn-block" onClick={() => nav.go({ name: 'scan', resume: draft })}>
            Riprendi
          </button>
          <button type="button" className="btn btn-danger-ghost btn-block" onClick={() => discardDraft(() => nav.go({ name: 'scan' }))}>
            Scarta e inizia nuova
          </button>
        </Sheet>
      )}
    </div>
  );
}
