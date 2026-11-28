export const APP_VERSION: string = __APP_VERSION__;

export interface AppError {
  /** Messaggio per l'utente, in italiano. */
  message: string;
  /** Operazione in corso (es. "Esportazione vCard"). */
  operation: string;
  /** Messaggio tecnico, senza dati del contatto. */
  technical: string;
}

export function toAppError(operation: string, e: unknown, fallback = 'Si è verificato un errore imprevisto.'): AppError {
  const technicalOf = (x: unknown): string => {
    if (x && typeof x === 'object' && 'technical' in x && typeof (x as { technical: unknown }).technical === 'string') {
      return `${(x as { name?: string }).name ?? 'Error'}: ${(x as { technical: string }).technical}`;
    }
    if (x instanceof Error) return `${x.name}: ${x.message}`;
    return String(x);
  };
  const known = e instanceof Error && ['DbError', 'OcrError', 'ShareError', 'ImageError', 'BackupError'].includes(e.name);
  return { message: known ? (e as Error).message : fallback, operation, technical: technicalOf(e) };
}

export function errorDetails(err: AppError): string {
  return [
    `CardScan ${APP_VERSION}`,
    `Operazione: ${err.operation}`,
    `Errore: ${err.technical}`,
    `Data: ${new Date().toISOString()}`,
    `Browser: ${navigator.userAgent}`,
    `Standalone: ${window.matchMedia?.('(display-mode: standalone)').matches ? 'sì' : 'no'}`,
  ].join('\n');
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // fallback per contesti senza Clipboard API
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    ta.remove();
    return ok;
  }
}
