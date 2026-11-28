import { useCallback, useEffect, useState } from 'react';
import { updateScan } from './db';
import { toAppError, type AppError } from './errors';
import { shareFile } from './share';
import type { ContactData } from './types';
import { buildVCard, buildVCardFile, vcardFileName } from './vcard';
import { vcardRouteUrl } from './vcard-route';

export const SHARE_SUCCESS = 'Condivisione completata';
/** Passaggi verificati sull'iPhone (il foglio di condivisione non mostra l'app Contatti). */
export const SHARE_STEPS = 'Se hai scelto Salva su File: apri l\'app File, tocca il file, poi Condividi → Contatti → Crea nuovo contatto.';
export const DOWNLOAD_DONE = 'File .vcf scaricato — aprilo per aggiungere il contatto';
/** Dopo l'apertura della scheda del contatto (metodo verificato sull'iPhone). */
export const CARD_OPENED = 'Nella scheda del contatto tocca Condividi, poi Contatti.';

let frame: HTMLIFrameElement | null = null;

/** Apre la vCard servita dal service worker in un iframe nascosto: iOS mostra la scheda del contatto. */
function openInFrame(url: string): void {
  frame?.remove(); // un solo iframe alla volta
  const f = document.createElement('iframe');
  f.style.display = 'none';
  f.setAttribute('aria-hidden', 'true');
  f.dataset.testid = 'vcard-frame';
  f.src = url;
  document.body.appendChild(f);
  frame = f;
  setTimeout(() => {
    if (frame === f) {
      f.remove();
      frame = null;
    }
  }, 60_000);
}

/** Esportazione vCard: run() va chiamato in modo sincrono nel gestore del tocco. */
export function useExport() {
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  /** Foglio con i passaggi dopo una condivisione riuscita (solo percorso di riserva). */
  const [steps, setSteps] = useState(false);

  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(null), 6000);
    return () => clearTimeout(t);
  }, [message]);

  const run = useCallback((contact: ContactData, scanId: string, after?: () => Promise<void>) => {
    setError(null);
    setMessage(null);
    setSteps(false);
    const fail = (e: unknown) => setError(toAppError('Esportazione vCard', e, 'Esportazione non riuscita.'));
    if (navigator.serviceWorker?.controller) {
      try {
        openInFrame(vcardRouteUrl(new URL(import.meta.env.BASE_URL, location.href).href, vcardFileName(contact), buildVCard(contact)));
      } catch (e) {
        fail(e);
        return;
      }
      setMessage(CARD_OPENED);
      updateScan(scanId, { lastExportedAt: Date.now() })
        .then(() => after?.())
        .catch(fail);
      return;
    }
    // riserva senza service worker attivo: condivisione del file
    shareFile(buildVCardFile(contact))
      .then(async (outcome) => {
        if (outcome === 'cancelled') return; // AbortError: nessun messaggio di successo
        if (outcome === 'shared') {
          await updateScan(scanId, { lastExportedAt: Date.now() });
          setSteps(true);
        } else {
          setMessage(DOWNLOAD_DONE);
        }
        await after?.();
      })
      .catch(fail);
  }, []);

  return { run, message, error, steps, closeSteps: () => setSteps(false) };
}
