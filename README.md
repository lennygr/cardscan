# CardScan

Web app (PWA) per iPhone: fotografi un biglietto da visita, il testo viene letto **sul dispositivo** (Tesseract.js, italiano + inglese), controlli i dati e li esporti come vCard nell'app Contatti. Nessun backend, nessun account, nessuna richiesta verso domini esterni; dopo il primo avvio funziona offline, OCR incluso.

## Pubblicazione (GitHub Pages)

1. Unisci la pull request in `main`.
2. Una sola volta: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Il workflow `.github/workflows/deploy.yml` esegue test e build e pubblica `dist/`.
4. URL atteso: **https://lennygr.github.io/cardscan/**

Il base path è `/cardscan/` (`vite.config.ts`): se rinomini il repository, aggiornalo.

## Installazione su iPhone

1. Apri l'URL in **Safari** e attendi il caricamento completo (scarica ~16 MB per l'OCR offline).
2. Tocca **Condividi → Aggiungi alla schermata Home**.
3. Avvia CardScan dall'icona. L'archivio dell'app installata è separato da quello di Safari.

> L'archivio vive solo sul dispositivo: eliminando l'icona dalla Home viene cancellato. Usa **Archivio → Esporta backup** e salva il file su File.

## Sviluppo

```bash
npm ci
npm run dev          # copia i file OCR in public/tesseract e avvia Vite
npm test             # unit test (estrazione, vCard, ridimensionamento, DB, backup)
npm run test:ocr     # OCR reale in Node su biglietti sintetici
npm run build        # tsc + build + controlli sul bundle
npm run test:e2e     # Playwright (Chromium + WebKit, 3 viewport) su vite preview
npm run icons        # rigenera le icone PNG da assets/icon.svg
```

## Checklist di verifica su iPhone

Da eseguire sul dispositivo reale (non verificabile in automatico):

1. Installazione sulla Home e avvio standalone, con icona e nome corretti.
2. Scatta, Galleria, annullamento, Rifai, Salta retro.
3. Ripresa della bozza se la pagina si ricarica dopo la fotocamera.
4. OCR su almeno 5 biglietti reali: tempi e accuratezza.
5. Esportazione: il foglio di condivisione di iOS non mostra Contatti; percorso verificato: **Salva su File** → app File → tocco sul .vcf → Condividi → Contatti → **Crea nuovo contatto**. Nel Dettaglio, la sezione temporanea **Test esportazione** (A iframe, B stessa finestra, C nuova finestra, D URL `data:`) prova l'apertura diretta della vCard servita dal service worker (`vcard/<nome>.vcf?d=…`): da rimuovere dopo il test.
6. Persistenza dopo la chiusura dell'app e il riavvio dell'iPhone.
7. Funzionamento in modalità aereo, OCR incluso.
8. Banner di aggiornamento dopo un nuovo deploy.
9. Backup salvato su File e reimportato.
10. Safe area, tastiera, uso con una mano.

In caso di errore, il pulsante **Copia dettagli** copia versione, operazione e messaggio tecnico (senza dati del contatto) da incollare in una segnalazione.
