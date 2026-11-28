import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import type { Nav } from '../App';
import { ErrorBox } from '../components/common';
import { IconCamera, IconCheck, IconClose, IconPhotos, IconRefresh, IconSkip } from '../components/Icons';
import { createScan, deleteImage, getImage, getScan, putImages, updateScan } from '../lib/db';
import { toAppError, type AppError } from '../lib/errors';
import { extractContact } from '../lib/extract';
import { processBlob, type EncodedImage, type ProcessedImage } from '../lib/image';
import { OcrEngine, OcrError, type OcrProgress } from '../lib/ocr';
import { emptyContact, FIELD_KEYS, type ImageRecord, type ImageSide, type OcrSideResult, type ScanRecord, type Side } from '../lib/types';

type Step = Side | 'process' | 'failed';

interface Pending {
  side: Side;
  processed: ProcessedImage;
  url: string;
}

async function toRecord(scanId: string, side: ImageSide, img: EncodedImage): Promise<ImageRecord> {
  return { scanId, side, data: await img.blob.arrayBuffer(), mime: img.blob.type || 'image/jpeg', width: img.width, height: img.height };
}

function newDraft(id: string): ScanRecord {
  const now = Date.now();
  return {
    id,
    createdAt: now,
    updatedAt: now,
    status: 'bozza',
    draftStep: 'back',
    hasBack: false,
    ocr: { front: null, back: null },
    extracted: null,
    edited: emptyContact(),
    uncertain: [],
    lastExportedAt: null,
    search: '',
  };
}

const STEPS: Array<{ key: string; label: string }> = [
  { key: 'front', label: 'Fronte' },
  { key: 'back', label: 'Retro' },
  { key: 'process', label: 'Lettura' },
];

export function Scan({ nav, resume }: { nav: Nav; resume?: ScanRecord }) {
  const [scanId, setScanId] = useState<string | null>(resume?.id ?? null);
  const [step, setStep] = useState<Step>(resume ? (resume.draftStep === 'process' ? 'process' : 'back') : 'front');
  const [hasBack, setHasBack] = useState<boolean>(resume?.hasBack ?? false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const [failure, setFailure] = useState<AppError | null>(null);
  const [progress, setProgress] = useState<OcrProgress | null>(null);
  const engine = useRef<OcrEngine | null>(null);
  const ocrBlobs = useRef<Partial<Record<Side, Blob>>>({});
  const runId = useRef(0);
  const camRef = useRef<HTMLInputElement>(null);
  const galRef = useRef<HTMLInputElement>(null);

  // un solo worker per flusso: creato all'ingresso, terminato all'uscita
  useEffect(() => {
    const e = new OcrEngine();
    engine.current = e;
    e.setProgressListener(setProgress);
    e.init().catch(() => undefined); // l'errore riemerge al momento della lettura
    return () => {
      runId.current += 1;
      e.cancel();
      engine.current = null;
    };
  }, []);

  useEffect(
    () => () => {
      if (pending) URL.revokeObjectURL(pending.url);
    },
    [pending],
  );

  const onFile = async (e: ChangeEvent<HTMLInputElement>, side: Side) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // lo stesso file si può riselezionare
    if (!file) return; // annullamento o permesso negato: stato invariato
    setError(null);
    setBusy('Preparazione dell\'immagine…');
    try {
      const processed = await processBlob(file);
      setPending({ side, processed, url: URL.createObjectURL(processed.archive.blob) });
    } catch (err) {
      setError(toAppError('Lettura immagine', err, 'Impossibile usare questa immagine. Prova con un\'altra foto.'));
    } finally {
      setBusy(null);
    }
  };

  const confirm = async () => {
    if (!pending) return;
    setBusy('Salvataggio…');
    setError(null);
    try {
      const { side, processed } = pending;
      if (side === 'front') {
        if (!scanId) {
          const id = crypto.randomUUID();
          await createScan(newDraft(id), [await toRecord(id, 'front', processed.archive), await toRecord(id, 'thumb', processed.thumb)]);
          setScanId(id);
        } else {
          await putImages(scanId, [await toRecord(scanId, 'front', processed.archive), await toRecord(scanId, 'thumb', processed.thumb)]);
          await updateScan(scanId, { draftStep: 'back' });
        }
        ocrBlobs.current.front = processed.ocr.blob;
        setStep('back');
      } else if (scanId) {
        await putImages(scanId, [await toRecord(scanId, 'back', processed.archive)]);
        await updateScan(scanId, { hasBack: true, draftStep: 'process' });
        ocrBlobs.current.back = processed.ocr.blob;
        setHasBack(true);
        setStep('process');
      }
      setPending(null);
    } catch (err) {
      setError(toAppError('Salvataggio bozza', err));
    } finally {
      setBusy(null);
    }
  };

  const skipBack = async () => {
    if (!scanId) return;
    setBusy('Salvataggio…');
    setError(null);
    try {
      await deleteImage(scanId, 'back');
      await updateScan(scanId, { hasBack: false, draftStep: 'process' });
      delete ocrBlobs.current.back;
      setHasBack(false);
      setStep('process');
    } catch (err) {
      setError(toAppError('Salvataggio bozza', err));
    } finally {
      setBusy(null);
    }
  };

  /** Copia OCR: in memoria, oppure ricavata dalla copia d'archivio dopo un ricaricamento. */
  const ocrBlob = async (id: string, side: Side): Promise<Blob> => {
    const mem = ocrBlobs.current[side];
    if (mem) return mem;
    const img = await getImage(id, side);
    if (!img) throw new OcrError('Immagine non trovata: rifai la foto.', 'recognize', `missing image ${side}`);
    const p = await processBlob(new Blob([img.data], { type: img.mime }), { ocrOnly: true });
    ocrBlobs.current[side] = p.ocr.blob;
    return p.ocr.blob;
  };

  const runOcr = useCallback(async () => {
    const id = scanId;
    const e = engine.current;
    if (!id || !e) return;
    const my = ++runId.current;
    setFailure(null);
    setProgress({ phase: 'init', progress: 0, rotating: false });
    try {
      const scan = await getScan(id);
      const back = scan?.hasBack ?? hasBack;
      const front: OcrSideResult = await e.recognize(await ocrBlob(id, 'front'), 'front');
      if (my !== runId.current) return;
      const backRes: OcrSideResult | null = back ? await e.recognize(await ocrBlob(id, 'back'), 'back') : null;
      if (my !== runId.current) return;
      void e.terminate(); // elaborazione finita: libera la memoria del worker
      const hasText = (front.text + (backRes?.text ?? '')).replace(/[^\p{L}\p{N}]/gu, '').length >= 3;
      if (!hasText) {
        throw new OcrError('Nessun testo riconosciuto. Prova una foto più nitida e ben illuminata.', 'recognize', `no text (conf ${front.confidence})`);
      }
      const extracted = extractContact(front, backRes);
      const edited = Object.fromEntries(FIELD_KEYS.map((k) => [k, extracted[k].value])) as ScanRecord['edited'];
      await updateScan(id, {
        status: 'completa',
        draftStep: null,
        ocr: { front, back: backRes },
        extracted,
        edited,
        uncertain: FIELD_KEYS.filter((k) => extracted[k].uncertain && extracted[k].value),
      });
      if (my !== runId.current) return;
      nav.go({ name: 'review', id });
    } catch (err) {
      if (my !== runId.current) return;
      setFailure(toAppError('Riconoscimento testo', err, 'Lettura del testo non riuscita.'));
      setStep('failed');
    }
  }, [scanId, hasBack]);

  useEffect(() => {
    if (step === 'process') void runOcr();
  }, [step, runOcr]);

  const fillManually = async () => {
    if (!scanId) return;
    try {
      await updateScan(scanId, { status: 'completa', draftStep: null, ocr: { front: null, back: null }, extracted: null, edited: emptyContact(), uncertain: [] });
      nav.go({ name: 'review', id: scanId });
    } catch (err) {
      setFailure(toAppError('Salvataggio scansione', err));
    }
  };

  const close = () => {
    runId.current += 1;
    engine.current?.cancel();
    if (scanId) nav.toast('Bozza salvata: puoi riprenderla dalla Home.');
    nav.go({ name: 'home' });
  };

  const side: Side | null = step === 'front' || step === 'back' ? step : null;
  const activeIdx = step === 'front' ? 0 : step === 'back' ? 1 : 2;

  return (
    <div className="scan">
      <header className="topbar">
        <button type="button" className="btn btn-ghost btn-small" onClick={close}>
          <IconClose size={20} />
          Chiudi
        </button>
        <h1 className="topbar-title">Nuovo biglietto</h1>
        <span className="topbar-spacer" />
      </header>

      <ol className="stepper" aria-label="Passi della scansione">
        {STEPS.map((s, i) => (
          <li key={s.key} className={i === activeIdx ? 'current' : i < activeIdx ? 'done' : ''} aria-current={i === activeIdx ? 'step' : undefined}>
            <span className="step-dot">{i < activeIdx ? <IconCheck size={14} /> : i + 1}</span>
            {s.label}
          </li>
        ))}
      </ol>

      {side && (
        <section className="capture" aria-labelledby="capture-title">
          <h2 id="capture-title">{side === 'front' ? 'Fotografa il fronte' : 'Fotografa il retro'}</h2>
          <p className="muted">{pending ? 'Controlla che il testo sia leggibile.' : 'Inquadra il biglietto da vicino, su uno sfondo uniforme e con buona luce.'}</p>
          <div className={`frame ${pending ? 'has-preview' : ''}`}>
            {pending ? <img src={pending.url} alt={side === 'front' ? 'Anteprima del fronte' : 'Anteprima del retro'} /> : <div className="frame-guide" aria-hidden="true" />}
            {busy && (
              <div className="frame-busy" role="status">
                <span className="spinner" aria-hidden="true" />
                {busy}
              </div>
            )}
          </div>

          {error && <ErrorBox error={error} />}

          <input
            ref={camRef}
            className="file-input"
            type="file"
            accept="image/*"
            capture="environment"
            tabIndex={-1}
            aria-hidden="true"
            data-testid={`camera-${side}`}
            onChange={(e) => void onFile(e, side)}
          />
          <input
            ref={galRef}
            className="file-input"
            type="file"
            accept="image/*"
            tabIndex={-1}
            aria-hidden="true"
            data-testid={`gallery-${side}`}
            onChange={(e) => void onFile(e, side)}
          />

          <div className="action-dock">
            {pending ? (
              <div className="btn-pair">
                <button type="button" className="btn btn-secondary btn-large" disabled={!!busy} onClick={() => setPending(null)}>
                  <IconRefresh size={20} />
                  Rifai
                </button>
                <button type="button" className="btn btn-primary btn-large" disabled={!!busy} onClick={() => void confirm()}>
                  <IconCheck size={20} />
                  Conferma
                </button>
              </div>
            ) : (
              <>
                <div className="btn-pair">
                  <button type="button" className="btn btn-secondary btn-large" disabled={!!busy} onClick={() => galRef.current?.click()}>
                    <IconPhotos size={20} />
                    Galleria
                  </button>
                  <button type="button" className="btn btn-primary btn-large" disabled={!!busy} onClick={() => camRef.current?.click()}>
                    <IconCamera size={20} />
                    Scatta
                  </button>
                </div>
                {side === 'back' && (
                  <button type="button" className="btn btn-ghost btn-block" disabled={!!busy} onClick={() => void skipBack()}>
                    <IconSkip size={20} />
                    Salta retro
                  </button>
                )}
              </>
            )}
          </div>
        </section>
      )}

      {step === 'process' && <Processing progress={progress} hasBack={hasBack} onCancel={() => engine.current?.cancel()} />}

      {step === 'failed' && failure && (
        <section className="failed">
          <ErrorBox error={failure} />
          <div className="action-dock stacked">
            <button type="button" className="btn btn-primary btn-large btn-block" onClick={() => setStep('process')}>
              <IconRefresh size={20} />
              Riprova
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-large btn-block"
              onClick={() => {
                ocrBlobs.current = {};
                setStep('front');
              }}
            >
              <IconCamera size={20} />
              Rifai foto
            </button>
            <button type="button" className="btn btn-ghost btn-block" onClick={() => void fillManually()}>
              Compila a mano
            </button>
          </div>
        </section>
      )}
    </div>
  );
}

function Processing({ progress, hasBack, onCancel }: { progress: OcrProgress | null; hasBack: boolean; onCancel: () => void }) {
  const p = progress ?? { phase: 'init' as const, progress: 0, rotating: false };
  const weights = hasBack ? { init: [0, 0.2], front: [0.2, 0.4], back: [0.6, 0.4] } : { init: [0, 0.2], front: [0.2, 0.8], back: [1, 0] };
  const [start, span] = weights[p.phase];
  const overall = Math.round((start! + span! * p.progress) * 100);
  const label = p.phase === 'init' ? 'Preparazione del riconoscimento…' : p.phase === 'front' ? 'Lettura del fronte…' : 'Lettura del retro…';
  return (
    <section className="processing" aria-live="polite">
      <div className="processing-card">
        <span className="spinner large" aria-hidden="true" />
        <h2>{label}</h2>
        {p.rotating && <p className="muted">Testo poco leggibile: provo a ruotare l'immagine.</p>}
        <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={overall} aria-label="Avanzamento">
          <div className="progress-bar" style={{ width: `${overall}%` }} />
        </div>
        <p className="muted small">Tutto avviene sul tuo iPhone: le foto non lasciano il dispositivo.</p>
      </div>
      <div className="action-dock">
        <button type="button" className="btn btn-secondary btn-large btn-block" onClick={onCancel}>
          Annulla
        </button>
      </div>
    </section>
  );
}
