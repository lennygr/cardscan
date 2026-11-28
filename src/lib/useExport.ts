import { useCallback, useEffect, useState } from 'react';
import { updateScan } from './db';
import { toAppError, type AppError } from './errors';
import { shareFile } from './share';

export const SHARE_SUCCESS = 'Condivisione completata — completa il salvataggio nell\'interfaccia di iOS';
export const DOWNLOAD_DONE = 'File .vcf scaricato — aprilo per aggiungere il contatto';

/** Esportazione vCard: run() va chiamato in modo sincrono nel gestore del tocco. */
export function useExport() {
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<AppError | null>(null);

  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(null), 6000);
    return () => clearTimeout(t);
  }, [message]);

  const run = useCallback((file: File, scanId: string, after?: () => Promise<void>) => {
    setError(null);
    setMessage(null);
    shareFile(file)
      .then(async (outcome) => {
        if (outcome === 'cancelled') return; // AbortError: nessun messaggio di successo
        if (outcome === 'shared') {
          await updateScan(scanId, { lastExportedAt: Date.now() });
          setMessage(SHARE_SUCCESS);
        } else {
          setMessage(DOWNLOAD_DONE);
        }
        await after?.();
      })
      .catch((e: unknown) => setError(toAppError('Esportazione vCard', e, 'Esportazione non riuscita.')));
  }, []);

  return { run, message, error };
}
