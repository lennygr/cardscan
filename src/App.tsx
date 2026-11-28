import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Sheet, TabBar, Toast, type Tab } from './components/common';
import { IconRefresh } from './components/Icons';
import { deleteScan, getDraft } from './lib/db';
import { toAppError, type AppError } from './lib/errors';
import type { ScanRecord } from './lib/types';
import { usePwaUpdate } from './lib/usePwaUpdate';
import { Archive } from './screens/Archive';
import { Detail } from './screens/Detail';
import { Home } from './screens/Home';
import { Review } from './screens/Review';

// OCR ed estrazione (tesseract.js, libphonenumber) caricati solo all'avvio di una scansione
const Scan = lazy(() => import('./screens/Scan').then((m) => ({ default: m.Scan })));

export type Screen =
  | { name: 'home' }
  | { name: 'archive' }
  | { name: 'detail'; id: string }
  | { name: 'scan'; resume?: ScanRecord }
  | { name: 'review'; id: string };

export interface Nav {
  go: (s: Screen) => void;
  toast: (text: string) => void;
}

export function App() {
  const [screen, setScreen] = useState<Screen>({ name: 'home' });
  const [toast, setToast] = useState<string | null>(null);
  const [startupDraft, setStartupDraft] = useState<ScanRecord | null>(null);
  const [draftError, setDraftError] = useState<AppError | null>(null);
  const update = usePwaUpdate();

  // all'avvio: bozza da riprendere (iOS può ricaricare la pagina dopo la fotocamera)
  useEffect(() => {
    getDraft().then(
      (d) => d && setStartupDraft(d),
      () => undefined,
    );
  }, []);

  const go = useCallback((s: Screen) => {
    setScreen(s);
    window.scrollTo(0, 0);
  }, []);
  const nav: Nav = { go, toast: setToast };
  const tab: Tab | null = screen.name === 'home' ? 'home' : screen.name === 'archive' || screen.name === 'detail' ? 'archive' : null;
  const showTabs = screen.name === 'home' || screen.name === 'archive' || screen.name === 'detail';
  // il banner non compare durante scansione e revisione: nessun ricaricamento con dati in corso
  const canOfferUpdate = showTabs;

  return (
    <div className={`app ${showTabs ? 'with-tabs' : ''}`}>
      {update.needRefresh && canOfferUpdate && (
        <div className="update-banner" role="status">
          <span>Nuova versione disponibile</span>
          <button type="button" className="btn btn-small btn-primary" onClick={() => void update.apply()}>
            <IconRefresh size={18} />
            Aggiorna
          </button>
        </div>
      )}
      <main className="screen" key={screen.name + ('id' in screen ? screen.id : '')}>
        {screen.name === 'home' && <Home nav={nav} />}
        {screen.name === 'archive' && <Archive nav={nav} />}
        {screen.name === 'detail' && <Detail nav={nav} id={screen.id} />}
        {screen.name === 'scan' && (
          <Suspense fallback={<div className="loading" aria-busy="true" />}>
            <Scan nav={nav} resume={screen.resume} />
          </Suspense>
        )}
        {screen.name === 'review' && <Review nav={nav} id={screen.id} />}
      </main>
      {showTabs && <TabBar active={tab} onSelect={(t) => go({ name: t })} />}
      {toast && <Toast text={toast} onDone={() => setToast(null)} />}
      {startupDraft && screen.name === 'home' && (
        <Sheet title="Scansione in sospeso" message="Una scansione non è stata completata. Vuoi riprenderla?" onClose={() => setStartupDraft(null)}>
          {draftError && <p className="sheet-error">{draftError.message}</p>}
          <button
            type="button"
            className="btn btn-primary btn-block"
            onClick={() => {
              const d = startupDraft;
              setStartupDraft(null);
              go({ name: 'scan', resume: d });
            }}
          >
            Riprendi
          </button>
          <button
            type="button"
            className="btn btn-danger-ghost btn-block"
            onClick={() => {
              deleteScan(startupDraft.id).then(
                () => {
                  setStartupDraft(null);
                  setScreen({ name: 'home' });
                },
                (e: unknown) => setDraftError(toAppError('Eliminazione bozza', e)),
              );
            }}
          >
            Scarta
          </button>
        </Sheet>
      )}
    </div>
  );
}
