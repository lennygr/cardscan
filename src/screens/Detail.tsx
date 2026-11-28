import { useEffect, useState } from 'react';
import type { Nav } from '../App';
import { ErrorBox, ExportStepsSheet, formatDate, Lightbox, Sheet, StoredImage } from '../components/common';
import { IconCheck, IconChevronLeft, IconCopy, IconEdit, IconShare, IconTrash } from '../components/Icons';
import { deleteScan, getScan } from '../lib/db';
import { copyText, toAppError, type AppError } from '../lib/errors';
import type { FieldKey, ScanRecord, Side } from '../lib/types';
import { SHARE_STEPS, SHARE_SUCCESS, useExport } from '../lib/useExport';
import { canExport, fullName } from '../lib/vcard';

const ROWS: Array<{ key: FieldKey; label: string }> = [
  { key: 'title', label: 'Ruolo' },
  { key: 'company', label: 'Azienda' },
  { key: 'mobile', label: 'Cellulare' },
  { key: 'phone', label: 'Telefono' },
  { key: 'email', label: 'Email' },
  { key: 'website', label: 'Sito web' },
  { key: 'notes', label: 'Note' },
];

export function Detail({ nav, id }: { nav: Nav; id: string }) {
  const [scan, setScan] = useState<ScanRecord | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [zoom, setZoom] = useState<Side | null>(null);
  const exporter = useExport();

  const load = () =>
    getScan(id).then(
      (s) => (s ? setScan(s) : setError({ message: 'Scansione non trovata.', operation: 'Apertura dettaglio', technical: `scan ${id} not found` })),
      (e: unknown) => setError(toAppError('Apertura dettaglio', e)),
    );
  useEffect(() => {
    void load();
  }, [id]);

  const exportable = Boolean(scan && canExport(scan.edited));

  if (error && !scan) {
    return (
      <div className="detail">
        <ErrorBox error={error}>
          <button type="button" className="btn btn-small btn-secondary" onClick={() => nav.go({ name: 'archive' })}>
            Torna all'Archivio
          </button>
        </ErrorBox>
      </div>
    );
  }
  if (!scan) return <div className="detail loading" aria-busy="true" />;

  const c = scan.edited;
  const address = [c.street, [c.postalCode, c.city, c.province ? `(${c.province})` : ''].filter(Boolean).join(' '), c.country].filter(Boolean).join('\n');
  const title = fullName(c) || 'Senza nome';

  return (
    <div className="detail">
      <header className="topbar">
        <button type="button" className="btn btn-ghost btn-small" onClick={() => nav.go({ name: 'archive' })}>
          <IconChevronLeft size={20} />
          Archivio
        </button>
        <span className="topbar-spacer" />
        <button type="button" className="btn btn-ghost btn-small" onClick={() => nav.go({ name: 'review', id })}>
          <IconEdit size={20} />
          Modifica
        </button>
      </header>

      <h1 className="detail-title">{title}</h1>
      <p className="muted center small">Scansionato il {formatDate(scan.createdAt)}</p>

      <div className="thumbs">
        <StoredImage scanId={id} side="front" alt="Fronte" className="thumb-img" onClick={() => setZoom('front')} />
        {scan.hasBack && <StoredImage scanId={id} side="back" alt="Retro" className="thumb-img" onClick={() => setZoom('back')} />}
      </div>

      <dl className="data-list card">
        {ROWS.filter((r) => c[r.key].trim()).map((r) => (
          <div key={r.key} className="data-row">
            <dt>{r.label}</dt>
            <dd>{c[r.key]}</dd>
          </div>
        ))}
        {address && (
          <div className="data-row">
            <dt>Indirizzo</dt>
            <dd>{address}</dd>
          </div>
        )}
        {!ROWS.some((r) => c[r.key].trim()) && !address && <p className="muted">Nessun dato oltre al nome.</p>}
      </dl>

      <p className="muted small center" data-testid="export-state">
        {scan.lastExportedAt ? `Esportato il ${formatDate(scan.lastExportedAt)}` : 'Non ancora esportato'}
      </p>
      {exporter.error && <ErrorBox error={exporter.error} />}
      {error && <ErrorBox error={error} />}

      <div className="detail-actions">
        <button
          type="button"
          className="btn btn-primary btn-large btn-block"
          disabled={!exportable}
          onClick={() => exportable && exporter.run(c, id, async () => void (await load()))}
        >
          <IconShare size={20} />
          {scan.lastExportedAt ? 'Esporta di nuovo' : 'Esporta nei Contatti'}
        </button>
        <button type="button" className="btn btn-danger-ghost btn-block" onClick={() => setConfirmDelete(true)}>
          <IconTrash size={20} />
          Elimina
        </button>
      </div>

      {confirmDelete && (
        <Sheet title="Eliminare questa scansione?" message="Foto e dati verranno eliminati da questo dispositivo. I contatti già esportati restano nell'app Contatti." onClose={() => setConfirmDelete(false)}>
          <button
            type="button"
            className="btn btn-danger btn-block"
            onClick={() => {
              deleteScan(id).then(
                () => {
                  nav.toast('Scansione eliminata');
                  nav.go({ name: 'archive' });
                },
                (e: unknown) => {
                  setConfirmDelete(false);
                  setError(toAppError('Eliminazione scansione', e));
                },
              );
            }}
          >
            Elimina
          </button>
          <button type="button" className="btn btn-secondary btn-block" onClick={() => setConfirmDelete(false)}>
            Annulla
          </button>
        </Sheet>
      )}
      <OcrText scan={scan} />

      {zoom && <Lightbox scanId={id} side={zoom} onClose={() => setZoom(null)} />}
      {exporter.steps && <ExportStepsSheet title={SHARE_SUCCESS} steps={SHARE_STEPS} onClose={exporter.closeSteps} />}
      {exporter.message && (
        <div className="toast" role="status">
          <IconCheck size={20} />
          <span>{exporter.message}</span>
        </div>
      )}
    </div>
  );
}

/** Testo OCR grezzo salvato (fronte e retro): per diagnosticare i problemi di lettura. */
function OcrText({ scan }: { scan: ScanRecord }) {
  const [copied, setCopied] = useState<'idle' | 'ok' | 'fail'>('idle');
  const parts = ([
    ['Fronte', scan.ocr.front?.text ?? ''],
    ['Retro', scan.ocr.back?.text ?? ''],
  ] as Array<[string, string]>).filter(([, t]) => t.trim());
  const all = parts.map(([l, t]) => `${l}:\n${t.trim()}`).join('\n\n');
  return (
    <details className="card ocr-text" data-testid="ocr-text">
      <summary>Testo letto</summary>
      {parts.length === 0 ? (
        <p className="muted small">Nessun testo letto salvato.</p>
      ) : (
        <>
          <pre>{all}</pre>
          <button type="button" className="btn btn-secondary btn-small" onClick={() => void copyText(all).then((ok) => setCopied(ok ? 'ok' : 'fail'))}>
            {copied === 'ok' ? <IconCheck size={18} /> : <IconCopy size={18} />}
            {copied === 'ok' ? 'Copiato' : copied === 'fail' ? 'Copia non riuscita' : 'Copia'}
          </button>
        </>
      )}
    </details>
  );
}
