export type ShareOutcome = 'shared' | 'cancelled' | 'downloaded';

export class ShareError extends Error {
  constructor(message: string, readonly technical: string) {
    super(message);
    this.name = 'ShareError';
  }
}

export function isStandalone(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches === true;
}

export function canShareFile(file: File): boolean {
  try {
    return typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

function download(file: File): void {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/**
 * Da chiamare in modo sincrono nel gestore del tocco, con il File già pronto:
 * nessun await prima di navigator.share (Safari richiede l'attivazione dell'utente).
 */
export function shareFile(file: File): Promise<ShareOutcome> {
  if (canShareFile(file)) {
    return navigator.share({ files: [file] }).then(
      () => 'shared' as const,
      (e: unknown) => {
        const name = e instanceof Error || e instanceof DOMException ? e.name : '';
        if (name === 'AbortError') return 'cancelled' as const;
        throw new ShareError(
          name === 'NotAllowedError' ? 'Condivisione non consentita. Tocca di nuovo il pulsante.' : 'Condivisione non riuscita.',
          `${name}: ${e instanceof Error ? e.message : String(e)}`,
        );
      },
    );
  }
  if (!isStandalone()) {
    download(file);
    return Promise.resolve('downloaded');
  }
  return Promise.reject(
    new ShareError('La condivisione dei file non è disponibile su questo dispositivo.', `navigator.share/canShare(files) non supportati; standalone; file ${file.type}`),
  );
}
