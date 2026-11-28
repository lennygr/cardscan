import { useEffect, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';

/**
 * Service worker con registerType "prompt": l'aggiornamento si applica solo
 * quando l'utente tocca "Aggiorna". Controllo con registration.update()
 * quando l'app torna in primo piano.
 */
export function usePwaUpdate(): { needRefresh: boolean; apply: () => Promise<void> } {
  const [needRefresh, setNeedRefresh] = useState(false);
  const updater = useRef<((reload?: boolean) => Promise<void>) | null>(null);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    let registration: ServiceWorkerRegistration | undefined;
    const onVisible = () => {
      if (document.visibilityState === 'visible') registration?.update().catch(() => undefined);
    };
    updater.current = registerSW({
      immediate: true,
      onNeedRefresh: () => setNeedRefresh(true),
      onRegisteredSW: (_url, reg) => {
        registration = reg;
      },
      onRegisterError: () => undefined,
    });
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  return {
    needRefresh,
    apply: async () => {
      await updater.current?.(true);
    },
  };
}
