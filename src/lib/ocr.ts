import { createWorker, OEM, type LoggerMessage, type Worker } from 'tesseract.js';
import { openOcrSource } from './image';
import { OCR_LANGS, OCR_PARAMS, SIDE_TIMEOUT_MS, toSideResult } from './ocr-config';
import { recognizeSource, type Stage } from './ocr-pipeline';
import type { OcrSideResult, Side } from './types';

export type OcrPhase = 'init' | Side;

export interface OcrProgress {
  phase: OcrPhase;
  /** 0..1 */
  progress: number;
  /** true durante i tentativi con rotazione */
  rotating: boolean;
}

export class OcrError extends Error {
  constructor(
    message: string,
    readonly code: 'cancelled' | 'timeout' | 'init' | 'recognize',
    readonly technical: string,
  ) {
    super(message);
    this.name = 'OcrError';
  }
}

const base = import.meta.env.BASE_URL;
const abs = (p: string) => new URL(`${base}tesseract/${p}`, self.location.href).href;

/**
 * Un solo worker per flusso di scansione: creato all'ingresso, facciate
 * elaborate in sequenza, terminato alla fine o con "Annulla".
 */
export class OcrEngine {
  private worker: Worker | null = null;
  private initPromise: Promise<Worker> | null = null;
  private phase: OcrPhase = 'init';
  private rotating = false;
  /** Passaggio corrente (0, 1, 2) sui 3 della pipeline: la barra avanza su tutti. */
  private stageIndex = 0;
  private cancelReject: ((e: OcrError) => void) | null = null;
  private onProgress: (p: OcrProgress) => void = () => undefined;

  setProgressListener(fn: (p: OcrProgress) => void): void {
    this.onProgress = fn;
  }

  private emit(progress: number): void {
    this.onProgress({ phase: this.phase, progress: Math.max(0, Math.min(1, progress)), rotating: this.rotating });
  }

  private logger = (m: LoggerMessage): void => {
    if (m.status === 'recognizing text') {
      if (this.phase !== 'init') this.emit(this.rotating ? m.progress : (this.stageIndex + m.progress) / 3);
    } else if (this.phase === 'init') {
      // caricamento core → lingua → inizializzazione
      const steps: Record<string, number> = {
        'loading tesseract core': 0,
        'initializing tesseract': 0.3,
        'loading language traineddata': 0.4,
        'initializing api': 0.9,
      };
      const start = steps[m.status];
      if (start !== undefined) this.emit(start + m.progress * (m.status === 'loading language traineddata' ? 0.5 : 0.1));
    }
  };

  /** Avvia (una volta) il worker. Sicuro da chiamare più volte. */
  init(): Promise<Worker> {
    if (this.worker) return Promise.resolve(this.worker);
    if (!this.initPromise) {
      this.phase = 'init';
      this.initPromise = createWorker(OCR_LANGS, OEM.LSTM_ONLY, {
        workerPath: abs('worker.min.js'),
        corePath: abs('core/'),
        langPath: abs('lang'),
        workerBlobURL: false,
        cacheMethod: 'none',
        gzip: true,
        logger: this.logger,
        errorHandler: () => undefined,
      })
        .then(async (w) => {
          await w.setParameters(OCR_PARAMS as never);
          this.worker = w;
          return w;
        })
        .catch((e: unknown) => {
          this.initPromise = null;
          throw new OcrError('Impossibile avviare il riconoscimento del testo.', 'init', String(e instanceof Error ? e.message : e));
        });
    }
    return this.initPromise;
  }

  private async recognizeOnce(image: Uint8Array, stage: Stage): Promise<OcrSideResult> {
    const w = await this.init();
    this.stageIndex = stage === 'L' ? 1 : stage === 'M' ? 2 : 0;
    const { data } = await w.recognize(image as never, {}, { text: true, blocks: true });
    return toSideResult(data as never);
  }

  /**
   * Riconosce una facciata con la pipeline (passaggio veloce → ritaglio sul testo → varianti L e M).
   * Se la confidenza del primo passaggio è bassa riprova ruotando di 90° e 270° (biglietti verticali).
   * Timeout complessivo per facciata.
   */
  recognize(image: Blob, side: Side): Promise<OcrSideResult> {
    const work = (async () => {
      await this.init();
      this.phase = side;
      this.rotating = false;
      this.stageIndex = 0;
      this.emit(0);
      const src = await openOcrSource(image);
      try {
        const { result } = await recognizeSource(src, (img, stage) => this.recognizeOnce(img, stage), (r) => {
          this.rotating = r;
          this.emit(0);
        });
        this.emit(1);
        return result;
      } finally {
        src.release();
      }
    })();
    return new Promise<OcrSideResult>((resolve, reject) => {
      const timer = setTimeout(() => {
        void this.terminate();
        reject(new OcrError('La lettura sta richiedendo troppo tempo.', 'timeout', `timeout ${SIDE_TIMEOUT_MS} ms (${side})`));
      }, SIDE_TIMEOUT_MS);
      this.cancelReject = (e) => {
        clearTimeout(timer);
        reject(e);
      };
      work.then(
        (r) => {
          clearTimeout(timer);
          this.cancelReject = null;
          resolve(r);
        },
        (e: unknown) => {
          clearTimeout(timer);
          this.cancelReject = null;
          reject(e instanceof OcrError ? e : new OcrError('Errore durante la lettura del testo.', 'recognize', String(e instanceof Error ? e.message : e)));
        },
      );
    });
  }

  /** "Annulla": termina il worker e interrompe l'elaborazione in corso. */
  cancel(): void {
    const rej = this.cancelReject;
    this.cancelReject = null;
    void this.terminate();
    rej?.(new OcrError('Elaborazione annullata.', 'cancelled', 'cancelled by user'));
  }

  async terminate(): Promise<void> {
    const w = this.worker;
    const p = this.initPromise;
    this.worker = null;
    this.initPromise = null;
    try {
      if (w) await w.terminate();
      else if (p) await p.then((x) => x.terminate()).catch(() => undefined);
    } catch {
      // worker già terminato
    }
  }
}
