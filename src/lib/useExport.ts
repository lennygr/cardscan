import { useCallback, useEffect, useState } from 'react';
import { updateScan } from './db';
import { toAppError, type AppError } from './errors';
import { shareFile } from './share';

export const SHARE_SUCCESS = 'Condivisione completata';
/** Passaggi verificati sull'iPhone (il foglio di condivisione non mostra l'app Contatti). */
export const SHARE_STEPS = 'Se hai scelto Salva su File: apri l\'app File, tocca il file, poi Condividi → Contatti → Crea nuovo contatto.';
export const DOWNLOAD_DONE = 'File .vcf scaricato — aprilo per aggiungere il contatto';

/** Esportazione vCard: run() va chiamato in modo sincrono nel gestore del tocco. */
export function useExport() {
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  /** Foglio con i passaggi dopo una condivisione riuscita. */
  const [steps, setSteps] = useState(false);

  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(null), 6000);
    return () => clearTimeout(t);
  }, [message]);

  const run = useCallback((file: File, scanId: string, after?: () => Promise<void>) => {
    setError(null);
    setMessage(null);
    setSteps(false);
    shareFile(file)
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
      .catch((e: unknown) => setError(toAppError('Esportazione vCard', e, 'Esportazione non riuscita.')));
  }, []);

  return { run, message, error, steps, closeSteps: () => setSteps(false) };
}
