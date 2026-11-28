import { useEffect, useMemo, useRef, useState, type HTMLInputTypeAttribute } from 'react';
import type { Nav } from '../App';
import { ErrorBox, ExportStepsSheet, formatDate, Lightbox, StoredImage } from '../components/common';
import { IconAlert, IconCheck, IconShare } from '../components/Icons';
import { getScan, updateScan } from '../lib/db';
import { toAppError, type AppError } from '../lib/errors';
import { SHARE_STEPS, SHARE_SUCCESS, useExport } from '../lib/useExport';
import type { ContactData, FieldKey, ScanRecord, Side } from '../lib/types';
import { buildVCardFile, canExport } from '../lib/vcard';

interface FieldDef {
  key: FieldKey;
  label: string;
  type?: HTMLInputTypeAttribute;
  inputMode?: 'text' | 'tel' | 'email' | 'url' | 'numeric';
  autoComplete?: string;
  plain?: boolean; // niente autocapitalizzazione/autocorrezione
  multiline?: boolean;
}

const GROUPS: Array<{ title: string; fields: FieldDef[] }> = [
  {
    title: 'Persona',
    fields: [
      { key: 'firstName', label: 'Nome', autoComplete: 'off' },
      { key: 'lastName', label: 'Cognome', autoComplete: 'off' },
      { key: 'title', label: 'Ruolo', autoComplete: 'off' },
    ],
  },
  { title: 'Azienda', fields: [{ key: 'company', label: 'Azienda', autoComplete: 'off' }] },
  {
    title: 'Contatti',
    fields: [
      { key: 'mobile', label: 'Cellulare', type: 'tel', inputMode: 'tel', plain: true, autoComplete: 'off' },
      { key: 'phone', label: 'Telefono', type: 'tel', inputMode: 'tel', plain: true, autoComplete: 'off' },
      { key: 'email', label: 'Email', type: 'email', inputMode: 'email', plain: true, autoComplete: 'off' },
      { key: 'website', label: 'Sito web', type: 'url', inputMode: 'url', plain: true, autoComplete: 'off' },
    ],
  },
  {
    title: 'Indirizzo',
    fields: [
      { key: 'street', label: 'Via e civico', autoComplete: 'off' },
      { key: 'postalCode', label: 'CAP', inputMode: 'numeric', plain: true, autoComplete: 'off' },
      { key: 'city', label: 'Città', autoComplete: 'off' },
      { key: 'province', label: 'Provincia', autoComplete: 'off' },
      { key: 'country', label: 'Paese', autoComplete: 'off' },
    ],
  },
  { title: 'Note', fields: [{ key: 'notes', label: 'Note', multiline: true }] },
];

export function Review({ nav, id }: { nav: Nav; id: string }) {
  const [scan, setScan] = useState<ScanRecord | null>(null);
  const [edited, setEdited] = useState<ContactData | null>(null);
  const [uncertain, setUncertain] = useState<FieldKey[]>([]);
  const [loadError, setLoadError] = useState<AppError | null>(null);
  const [saveError, setSaveError] = useState<AppError | null>(null);
  const [saveState, setSaveState] = useState<'saved' | 'saving'>('saved');
  const [typing, setTyping] = useState(false);
  const [zoom, setZoom] = useState<Side | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef<{ edited: ContactData; uncertain: FieldKey[] } | null>(null);
  const exporter = useExport();

  useEffect(() => {
    getScan(id).then(
      (s) => {
        if (!s) {
          setLoadError({ message: 'Scansione non trovata.', operation: 'Apertura revisione', technical: `scan ${id} not found` });
          return;
        }
        setScan(s);
        setEdited(s.edited);
        setUncertain(s.uncertain);
      },
      (e: unknown) => setLoadError(toAppError('Apertura revisione', e)),
    );
  }, [id]);

  const flush = async () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = null;
    const data = latest.current;
    if (!data) return;
    latest.current = null;
    try {
      const s = await updateScan(id, { edited: data.edited, uncertain: data.uncertain });
      setScan(s);
      setSaveError(null);
      setSaveState(latest.current ? 'saving' : 'saved');
    } catch (e) {
      latest.current = latest.current ?? data;
      setSaveError(toAppError('Salvataggio modifiche', e));
    }
  };

  // salva le modifiche in sospeso uscendo dalla schermata o mandando l'app in background
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') void flush();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      void flush();
    };
  }, []);

  const change = (key: FieldKey, value: string) => {
    if (!edited) return;
    const next = { ...edited, [key]: value };
    const nextUnc = uncertain.filter((k) => k !== key); // il segnale scompare alla modifica
    setEdited(next);
    setUncertain(nextUnc);
    latest.current = { edited: next, uncertain: nextUnc };
    setSaveState('saving');
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => void flush(), 400);
  };

  // File vCard pronto prima del tocco (Safari richiede navigator.share senza await precedenti)
  const file = useMemo(() => (edited && canExport(edited) ? buildVCardFile(edited) : null), [edited]);

  // durante la digitazione: barra inferiore nascosta e campo attivo visibile sopra la tastiera
  useEffect(() => {
    const onIn = (e: FocusEvent) => {
      const t = e.target as HTMLElement;
      if (t.matches('input, textarea')) setTyping(true);
    };
    const onOut = () => setTimeout(() => setTyping(document.activeElement?.matches('input, textarea') ?? false), 50);
    const vv = window.visualViewport;
    const onResize = () => {
      const el = document.activeElement as HTMLElement | null;
      if (el?.matches('input, textarea')) el.scrollIntoView({ block: 'center', behavior: 'auto' });
    };
    document.addEventListener('focusin', onIn);
    document.addEventListener('focusout', onOut);
    vv?.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('focusin', onIn);
      document.removeEventListener('focusout', onOut);
      vv?.removeEventListener('resize', onResize);
    };
  }, []);

  if (loadError) {
    return (
      <div className="review">
        <ErrorBox error={loadError}>
          <button type="button" className="btn btn-small btn-secondary" onClick={() => nav.go({ name: 'home' })}>
            Torna alla Home
          </button>
        </ErrorBox>
      </div>
    );
  }
  if (!scan || !edited) return <div className="review loading" aria-busy="true" />;

  const done = async () => {
    await flush();
    nav.go({ name: 'detail', id });
  };

  return (
    <div className={`review ${typing ? 'typing' : ''}`}>
      <header className="topbar">
        <span className="topbar-spacer" />
        <h1 className="topbar-title">Revisione</h1>
        <button type="button" className="btn btn-ghost btn-small" onClick={() => void done()}>
          Fine
        </button>
      </header>
      <p className="muted small center review-tip">Per un campo mancante puoi usare anche la scansione del testo di iOS dal menu del campo.</p>

      <div className="thumbs">
        <StoredImage scanId={id} side="front" alt="Fronte" className="thumb-img" onClick={() => setZoom('front')} />
        {scan.hasBack && <StoredImage scanId={id} side="back" alt="Retro" className="thumb-img" onClick={() => setZoom('back')} />}
      </div>

      {!scan.extracted && <p className="hint">Nessun dato riconosciuto: compila i campi a mano.</p>}
      {uncertain.length > 0 && (
        <p className="hint warn">
          <IconAlert size={18} />
          {uncertain.length === 1 ? '1 campo da verificare' : `${uncertain.length} campi da verificare`}
        </p>
      )}
      <p className="save-state muted small" aria-live="polite" data-testid="save-state">
        {saveState === 'saving' ? 'Salvataggio…' : 'Modifiche salvate'}
      </p>
      {saveError && <ErrorBox error={saveError} />}

      <form className="fields" onSubmit={(e) => e.preventDefault()} noValidate>
        {GROUPS.map((g) => (
          <fieldset key={g.title} className="field-group">
            <legend>{g.title}</legend>
            {g.fields.map((f) => {
              const isUnc = uncertain.includes(f.key);
              const common = {
                id: `f-${f.key}`,
                name: f.key,
                value: edited[f.key],
                'aria-describedby': isUnc ? `u-${f.key}` : undefined,
                autoComplete: f.autoComplete ?? 'off',
                autoCapitalize: f.plain ? 'off' : 'sentences',
                autoCorrect: f.plain ? 'off' : 'on',
                spellCheck: !f.plain,
              } as const;
              return (
                <div key={f.key} className={`field ${isUnc ? 'uncertain' : ''}`}>
                  <label htmlFor={`f-${f.key}`}>
                    {f.label}
                    {isUnc && (
                      <span className="badge-warn" id={`u-${f.key}`}>
                        Da verificare
                      </span>
                    )}
                  </label>
                  {f.multiline ? (
                    <textarea {...common} rows={Math.max(3, edited.notes.split('\n').length + 1)} onChange={(e) => change(f.key, e.target.value)} />
                  ) : (
                    <input {...common} type={f.type ?? 'text'} inputMode={f.inputMode} enterKeyHint="next" onChange={(e) => change(f.key, e.target.value)} />
                  )}
                </div>
              );
            })}
          </fieldset>
        ))}
      </form>

      {scan.lastExportedAt && <p className="muted small center">Esportato il {formatDate(scan.lastExportedAt)}</p>}
      {exporter.error && <ErrorBox error={exporter.error} />}

      <div className="action-dock review-dock">
        {!file && <p className="muted small center">Inserisci almeno nome, cognome o azienda per esportare.</p>}
        <button
          type="button"
          className="btn btn-primary btn-large btn-block"
          disabled={!file}
          onClick={() => {
            if (!file) return;
            // sincrono: nessun await prima di navigator.share
            exporter.run(file, id, async () => {
              await flush();
              const s = await getScan(id);
              if (s) setScan(s);
            });
          }}
        >
          <IconShare size={20} />
          Esporta nei Contatti
        </button>
      </div>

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
