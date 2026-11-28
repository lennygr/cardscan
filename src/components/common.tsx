import { useEffect, useRef, useState, type ReactNode } from 'react';
import { getImage } from '../lib/db';
import { copyText, errorDetails, type AppError } from '../lib/errors';
import type { ImageSide } from '../lib/types';
import { IconAlert, IconArchive, IconCheck, IconClose, IconCopy, IconHome } from './Icons';

export function ErrorBox({ error, children }: { error: AppError; children?: ReactNode }) {
  const [copied, setCopied] = useState<'idle' | 'ok' | 'fail'>('idle');
  return (
    <div className="error-box" role="alert">
      <div className="error-head">
        <IconAlert size={22} />
        <p>{error.message}</p>
      </div>
      <div className="error-actions">
        {children}
        <button
          type="button"
          className="btn btn-ghost btn-small"
          onClick={() => {
            void copyText(errorDetails(error)).then((ok) => setCopied(ok ? 'ok' : 'fail'));
          }}
        >
          {copied === 'ok' ? <IconCheck size={18} /> : <IconCopy size={18} />}
          {copied === 'ok' ? 'Copiato' : copied === 'fail' ? 'Copia non riuscita' : 'Copia dettagli'}
        </button>
      </div>
    </div>
  );
}

export function Sheet({ title, message, children, onClose }: { title: string; message?: string; children: ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title" tabIndex={-1} ref={ref} onClick={(e) => e.stopPropagation()}>
        <h2 id="sheet-title">{title}</h2>
        {message && <p className="sheet-msg">{message}</p>}
        <div className="sheet-actions">{children}</div>
      </div>
    </div>
  );
}

/** Foglio mostrato dopo una condivisione riuscita della vCard. */
export function ExportStepsSheet({ title, steps, onClose }: { title: string; steps: string; onClose: () => void }) {
  return (
    <Sheet title={title} message={steps} onClose={onClose}>
      <button type="button" className="btn btn-primary btn-block" onClick={onClose}>
        OK
      </button>
    </Sheet>
  );
}

export type Tab = 'home' | 'archive';

export function TabBar({ active, onSelect }: { active: Tab | null; onSelect: (t: Tab) => void }) {
  return (
    <nav className="tabbar" aria-label="Navigazione principale">
      <button type="button" className={active === 'home' ? 'active' : ''} aria-current={active === 'home' ? 'page' : undefined} onClick={() => onSelect('home')}>
        <IconHome />
        <span>Home</span>
      </button>
      <button type="button" className={active === 'archive' ? 'active' : ''} aria-current={active === 'archive' ? 'page' : undefined} onClick={() => onSelect('archive')}>
        <IconArchive />
        <span>Archivio</span>
      </button>
    </nav>
  );
}

/** Immagine caricata da IndexedDB solo quando serve; l'object URL viene revocato. */
export function StoredImage({ scanId, side, alt, className, onClick }: { scanId: string; side: ImageSide; alt: string; className?: string; onClick?: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    let alive = true;
    let created: string | null = null;
    getImage(scanId, side).then(
      (img) => {
        if (!alive) return;
        if (!img) {
          setMissing(true);
          return;
        }
        created = URL.createObjectURL(new Blob([img.data], { type: img.mime }));
        setUrl(created);
      },
      () => alive && setMissing(true),
    );
    return () => {
      alive = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [scanId, side]);
  if (missing) return <div className={`img-placeholder ${className ?? ''}`} aria-label={`${alt} non disponibile`} />;
  if (!url) return <div className={`img-placeholder loading ${className ?? ''}`} aria-hidden="true" />;
  const img = <img src={url} alt={alt} className={className} decoding="async" />;
  return onClick ? (
    <button type="button" className="img-button" onClick={onClick} aria-label={`Ingrandisci ${alt.toLowerCase()}`}>
      {img}
    </button>
  ) : (
    img
  );
}

export function Lightbox({ scanId, side, onClose }: { scanId: string; side: ImageSide; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="lightbox" role="dialog" aria-modal="true" aria-label="Immagine ingrandita" onClick={onClose}>
      <button type="button" className="icon-btn lightbox-close" aria-label="Chiudi" onClick={onClose}>
        <IconClose />
      </button>
      <div className="lightbox-img" onClick={(e) => e.stopPropagation()}>
        <StoredImage scanId={scanId} side={side} alt={side === 'front' ? 'Fronte' : 'Retro'} />
      </div>
    </div>
  );
}

export function formatDate(ts: number): string {
  return new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(ts);
}

export function formatBytes(n: number): string {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1048576).toFixed(1).replace('.', ',')} MB`;
  return `${(n / 1073741824).toFixed(2).replace('.', ',')} GB`;
}

export function Toast({ text, onDone }: { text: string; onDone: () => void }) {
  useEffect(() => {
    const t = setTimeout(onDone, 4500);
    return () => clearTimeout(t);
  }, [text, onDone]);
  return (
    <div className="toast" role="status">
      <IconCheck size={20} />
      <span>{text}</span>
    </div>
  );
}
