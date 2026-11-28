import { useEffect, useMemo, useState } from 'react';
import type { Nav } from '../App';
import { ErrorBox, ExportStepsSheet, formatDate, Lightbox, Sheet, StoredImage } from '../components/common';
import { IconCheck, IconChevronLeft, IconEdit, IconShare, IconTrash } from '../components/Icons';
import { deleteScan, getScan } from '../lib/db';
import { toAppError, type AppError } from '../lib/errors';
import type { ContactData, FieldKey, ScanRecord, Side } from '../lib/types';
import { SHARE_STEPS, SHARE_SUCCESS, useExport } from '../lib/useExport';
import { buildVCard, buildVCardFile, canExport, fullName, vcardFileName } from '../lib/vcard';
import { vcardRouteUrl } from '../lib/vcard-route';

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

  const file = useMemo(() => (scan && canExport(scan.edited) ? buildVCardFile(scan.edited) : null), [scan]);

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
          disabled={!file}
          onClick={() => file && exporter.run(file, id, async () => void (await load()))}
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
      {/* TEMPORANEO: rimuovere ExportTest dopo il test su iPhone */}
      {file && <ExportTest contact={c} onFallback={() => exporter.run(file, id, async () => void (await load()))} />}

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

/* ======================================================================
 * TEMPORANEO — "Test esportazione": diagnostica del metodo diretto
 * (vCard servita dal service worker o come URL data:). RIMUOVERE QUESTA
 * SEZIONE (componente, uso in Detail, stili .diag) DOPO IL TEST SU IPHONE,
 * quando l'utente avrà indicato quale variante funziona.
 * ====================================================================== */
type Variant = 'A' | 'B' | 'C' | 'D';
const WHITE_WARNING = "Se l'app resta bianca, chiudila dal multitasking e riaprila: i dati sono salvati.";

function ExportTest({ contact, onFallback }: { contact: ContactData; onFallback: () => void }) {
  const [confirm, setConfirm] = useState<'B' | 'D' | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const vcard = buildVCard(contact);
  const routeUrl = () => vcardRouteUrl(new URL(import.meta.env.BASE_URL, location.href).href, vcardFileName(contact), vcard);
  const hasController = () => Boolean(navigator.serviceWorker?.controller);

  // deve restare sincrono nel gestore del tocco (window.open, navigazioni)
  const run = (v: Variant) => {
    setNote(null);
    if (v !== 'D' && !hasController()) {
      setNote(`${v}: service worker non attivo, usata la condivisione del file.`);
      onFallback();
      return;
    }
    if (v === 'A') {
      const f = document.createElement('iframe');
      f.style.display = 'none';
      f.setAttribute('aria-hidden', 'true');
      f.src = routeUrl();
      document.body.appendChild(f);
      setTimeout(() => f.remove(), 60_000);
      setNote('A: iframe creato.');
    } else if (v === 'B') {
      location.assign(routeUrl());
    } else if (v === 'C') {
      const w = window.open(routeUrl(), '_blank');
      setNote(w ? 'C: finestra aperta.' : 'C: window.open ha restituito null (bloccato).');
    } else {
      location.assign(`data:text/vcard;charset=utf-8,${encodeURIComponent(vcard)}`);
    }
  };

  return (
    <section className="card diag" aria-labelledby="diag-title" data-testid="export-test">
      <h2 id="diag-title">Test esportazione (temporaneo)</h2>
      <p className="muted small">Prova ogni variante e annota cosa succede.</p>
      <button type="button" className="btn btn-secondary btn-block" onClick={() => run('A')}>
        A · iframe nascosto
      </button>
      <button type="button" className="btn btn-secondary btn-block" onClick={() => setConfirm('B')}>
        B · stessa finestra
      </button>
      <button type="button" className="btn btn-secondary btn-block" onClick={() => run('C')}>
        C · nuova finestra
      </button>
      <button type="button" className="btn btn-secondary btn-block" onClick={() => setConfirm('D')}>
        D · URL data:
      </button>
      {note && (
        <p className="muted small" role="status">
          {note}
        </p>
      )}
      {confirm && (
        <Sheet title={`Test ${confirm}`} message={WHITE_WARNING} onClose={() => setConfirm(null)}>
          <button
            type="button"
            className="btn btn-primary btn-block"
            onClick={() => {
              const v = confirm;
              setConfirm(null);
              run(v);
            }}
          >
            Continua
          </button>
          <button type="button" className="btn btn-secondary btn-block" onClick={() => setConfirm(null)}>
            Annulla
          </button>
        </Sheet>
      )}
    </section>
  );
}
