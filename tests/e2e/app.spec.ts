import { join } from 'node:path';
import { cardsDir, expect, makeCards, scanCard, SHARE_MOCK, shot, startPreview, stopPreview, test } from './fixtures';

test('apertura, stato vuoto e navigazione', async ({ app: page }, info) => {
  await expect(page.getByText('I tuoi contatti, senza digitare.')).toBeVisible();
  await expect(page.getByText('Nessun biglietto ancora.')).toBeVisible();
  await expect(page.getByTestId('total-count')).toHaveText('0 scansioni');
  await shot(page, 'home-vuota', info.project.name);
  await page.getByRole('button', { name: 'Archivio' }).click();
  await expect(page.getByRole('heading', { name: 'Archivio', level: 1 })).toBeVisible();
  await expect(page.getByText("L'archivio è vuoto.")).toBeVisible();
  await page.getByRole('button', { name: 'Home' }).click();
  await expect(page.getByRole('button', { name: 'Nuovo biglietto' })).toBeInViewport();
});

test('flusso completo: fronte+retro, OCR, modifica, vCard, persistenza, ricerca, eliminazione', async ({ app: page }, info) => {
  await scanCard(page, 'rossi-front-photo.jpg', 'rossi-back-photo.jpg', 'camera');
  await expect(page.locator('#f-email')).toHaveValue('mario.rossi@acmeimpianti.it');
  await expect(page.locator('#f-firstName')).toHaveValue('Mario');
  await expect(page.locator('#f-lastName')).toHaveValue('Rossi');
  await expect(page.locator('#f-mobile')).toHaveValue('+393331234567');
  await expect(page.locator('#f-city')).toHaveValue('Milano');
  // P.IVA del biglietto sintetico con controllo non valido: riga com'è, da verificare
  await expect(page.locator('#f-notes')).toHaveValue(/P\.IVA 01234567890/);
  await shot(page, 'revisione', info.project.name);

  // modifica
  await page.locator('#f-title').fill('Direttore Commerciale');
  await page.locator('#f-company').fill('ACME Impianti S.r.l. — Milano');
  await page.locator('#f-company').blur();
  await expect(page.getByTestId('save-state')).toHaveText('Modifiche salvate');

  // esportazione: File condiviso intercettato
  await page.getByRole('button', { name: 'Esporta nei Contatti' }).click();
  const steps = page.getByRole('dialog', { name: 'Condivisione completata' });
  await expect(steps).toContainText("Se hai scelto Salva su File: apri l'app File, tocca il file, poi Condividi → Contatti → Crea nuovo contatto.");
  await steps.getByRole('button', { name: 'OK' }).click();
  await expect(steps).toHaveCount(0);
  const shared = await page.evaluate(async () => {
    const f = (window as unknown as { __shared: File[] }).__shared[0]!;
    return { name: f.name, type: f.type, text: await f.text() };
  });
  expect(shared.name).toBe('Mario Rossi.vcf');
  expect(shared.type).toBe('text/vcard');
  expect(shared.text.startsWith('BEGIN:VCARD\r\nVERSION:3.0\r\nN:Rossi;Mario;;;\r\nFN:Mario Rossi\r\n')).toBe(true);
  expect(shared.text).toContain('TITLE:Direttore Commerciale\r\n');
  expect(shared.text).toContain('ORG:ACME Impianti S.r.l. — Milano\r\n');
  expect(shared.text).toContain('EMAIL;TYPE=INTERNET,WORK:mario.rossi@acmeimpianti.it\r\n');
  expect(shared.text).toContain('TEL;TYPE=CELL,VOICE:+393331234567\r\n');
  expect(shared.text.endsWith('END:VCARD\r\n')).toBe(true);

  await page.getByRole('button', { name: 'Fine' }).click();
  await expect(page.getByRole('heading', { name: 'Mario Rossi' })).toBeVisible();
  await expect(page.getByTestId('export-state')).toHaveText(/^Esportato il /);
  // sezione di diagnostica temporanea rimossa
  for (const v of ['A · iframe nascosto', 'B · stessa finestra', 'C · nuova finestra', 'D · URL data:']) {
    await expect(page.getByRole('button', { name: v })).toHaveCount(0);
  }
  await expect(page.getByText('Test esportazione (temporaneo)')).toHaveCount(0);
  // "Testo letto": chiusa per impostazione predefinita, mostra e copia il testo OCR salvato
  const ocrText = page.getByTestId('ocr-text');
  await expect(ocrText).not.toHaveAttribute('open', /.*/);
  await expect(ocrText.locator('pre')).toBeHidden();
  await ocrText.getByText('Testo letto').click();
  await expect(ocrText.locator('pre')).toContainText('Fronte:');
  await expect(ocrText.locator('pre')).toContainText('Retro:');
  await expect(ocrText.locator('pre')).toContainText(/acmeimpianti/);
  await page.evaluate(() => {
    const w = window as unknown as { __copied: string[] };
    w.__copied = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t: string) => void w.__copied.push(t) } });
  });
  await ocrText.getByRole('button', { name: 'Copia' }).click();
  await expect(ocrText.getByRole('button', { name: 'Copiato' })).toBeVisible();
  const copied = await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied);
  expect(copied).toHaveLength(1);
  expect(copied[0]).toBe(await ocrText.locator('pre').textContent());
  await shot(page, 'dettaglio', info.project.name);

  // persistenza dopo il ricaricamento
  await page.reload();
  await expect(page.getByTestId('total-count')).toHaveText('1 scansione');
  await shot(page, 'home-con-dati', info.project.name);
  await page.getByRole('button', { name: 'Archivio' }).click();
  await page.getByRole('searchbox').fill('acmé');
  await expect(page.getByTestId('archive-count')).toHaveText(/^1 di 1/);
  await page.getByRole('searchbox').fill('inesistente');
  await expect(page.getByText('Nessun risultato.')).toBeVisible();
  await page.getByRole('searchbox').fill('ROSSI');
  await shot(page, 'archivio', info.project.name);
  await page.getByRole('button', { name: /Mario Rossi/ }).click();
  await expect(page.getByText('Direttore Commerciale')).toBeVisible();

  // modifica dal dettaglio
  await page.getByRole('button', { name: 'Modifica' }).click();
  await page.locator('#f-firstName').fill('Marco');
  await page.getByRole('button', { name: 'Fine' }).click();
  await expect(page.getByRole('heading', { name: 'Marco Rossi' })).toBeVisible();

  // eliminazione con conferma
  await page.getByRole('button', { name: 'Elimina' }).click();
  await expect(page.getByRole('dialog', { name: 'Eliminare questa scansione?' })).toBeVisible();
  await shot(page, 'conferma-elimina', info.project.name);
  await page.getByRole('dialog').getByRole('button', { name: 'Elimina' }).click();
  await expect(page.getByText("L'archivio è vuoto.")).toBeVisible();
});

test('Salta retro, campo incerto, annullamento condivisione', async ({ app: page }) => {
  await scanCard(page, 'smith-front-photo.jpg', null);
  await expect(page.locator('#f-email')).toHaveValue('john.smith@northwind.co.uk');
  // indirizzo estero → incerto, il segnale scompare alla modifica
  const street = page.locator('.field', { has: page.locator('#f-street') });
  await expect(street.getByText('Da verificare')).toBeVisible();
  await page.locator('#f-street').fill('221B Baker Street');
  await expect(street.getByText('Da verificare')).toHaveCount(0);
  // durante la digitazione la barra con "Esporta" è nascosta
  await expect(page.getByRole('button', { name: 'Esporta nei Contatti' })).toBeHidden();
  await page.locator('#f-street').blur();
  await page.evaluate(() => ((window as unknown as { __shareMode: string }).__shareMode = 'abort'));
  await page.getByRole('button', { name: 'Esporta nei Contatti' }).click();
  await page.waitForTimeout(500);
  await expect(page.getByText(/Condivisione completata/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Fine' }).click();
  await expect(page.getByTestId('export-state')).toHaveText('Non ancora esportato');
});

test('senza Web Share (browser, non standalone): download del .vcf', async ({ page, external }) => {
  void external;
  await page.goto('./');
  await scanCard(page, 'deluca-front.png', null);
  await expect(page.locator('#f-lastName')).toHaveValue('De Luca');
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Esporta nei Contatti' }).click();
  const d = await dl;
  expect(d.suggestedFilename()).toBe('Giovanni De Luca.vcf');
  await expect(page.getByText(/File \.vcf scaricato/)).toBeVisible();
  await page.getByRole('button', { name: 'Fine' }).click();
  // lastExportedAt registrato solo a condivisione riuscita
  await expect(page.getByTestId('export-state')).toHaveText('Non ancora esportato');
});

test('file non valido: messaggio chiaro e Copia dettagli', async ({ app: page }, info) => {
  await page.getByRole('button', { name: 'Nuovo biglietto' }).click();
  await page.getByTestId('gallery-front').setInputFiles(join(cardsDir, 'not-an-image.txt'));
  await expect(page.getByText("Il file scelto non è un'immagine.")).toBeVisible();
  await page.getByTestId('gallery-front').setInputFiles(join(cardsDir, 'broken.jpg'));
  await expect(page.getByText(/Impossibile leggere l'immagine|Impossibile usare questa immagine/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Copia dettagli' })).toBeVisible();
  await shot(page, 'errore-file', info.project.name);
  // stato invariato: si può ancora scattare
  await expect(page.getByRole('button', { name: 'Scatta' })).toBeEnabled();
});

test('bozza ripresa dopo il ricaricamento della pagina', async ({ app: page }, info) => {
  await page.getByRole('button', { name: 'Nuovo biglietto' }).click();
  await page.getByTestId('camera-front').setInputFiles(join(cardsDir, 'vertical-front-photo.jpg'));
  await page.getByRole('button', { name: 'Conferma' }).click();
  await expect(page.getByRole('heading', { name: 'Fotografa il retro' })).toBeVisible();
  await page.reload(); // come iOS al ritorno dalla fotocamera
  await expect(page.getByRole('dialog', { name: 'Scansione in sospeso' })).toBeVisible();
  await shot(page, 'bozza', info.project.name);
  await page.getByRole('dialog').getByRole('button', { name: 'Riprendi' }).click();
  await expect(page.getByRole('heading', { name: 'Fotografa il retro' })).toBeVisible();
  await shot(page, 'scansione-retro', info.project.name);
  await page.getByRole('button', { name: 'Salta retro' }).click();
  await expect(page.getByRole('heading', { name: 'Revisione' })).toBeVisible({ timeout: 150_000 });
  await expect(page.locator('#f-email')).toHaveValue('chiara.russo@orion.it');
});

test('backup: esportazione e reimportazione con ID già presenti saltati', async ({ app: page }) => {
  await scanCard(page, 'bianchi-front.png', null);
  await page.getByRole('button', { name: 'Fine' }).click();
  await page.getByRole('button', { name: 'Archivio' }).first().click();
  await page.getByRole('button', { name: 'Esporta backup' }).click();
  await page.getByRole('button', { name: 'Condividi backup' }).click();
  const backup = await page.evaluate(async () => {
    const f = (window as unknown as { __shared: File[] }).__shared[0]!;
    return { name: f.name, text: await f.text() };
  });
  expect(backup.name).toMatch(/^CardScan-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const parsed = JSON.parse(backup.text);
  expect(parsed.app).toBe('cardscan');
  expect(parsed.scans).toHaveLength(1);
  expect(parsed.scans[0].images.length).toBeGreaterThanOrEqual(2);
  const buf = Buffer.from(backup.text);
  // stesso file: tutto saltato
  await page.getByTestId('backup-input').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: buf });
  await expect(page.getByText('Importate 0, saltate 1 (già presenti).')).toBeVisible();
  await page.getByRole('button', { name: 'OK' }).click();
  // dopo l'eliminazione: reimportata
  await page.getByRole('button', { name: /Bianchi/ }).click();
  await page.getByRole('button', { name: 'Elimina' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Elimina' }).click();
  await expect(page.getByText("L'archivio è vuoto.")).toBeVisible();
  await page.getByTestId('backup-input').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: buf });
  await expect(page.getByText('Importate 1, saltate 0 (già presenti).')).toBeVisible();
  await page.getByRole('button', { name: 'OK' }).click();
  await expect(page.getByTestId('archive-count')).toHaveText(/^1 scansione/);
});

test('service worker attivo, ricaricamento e OCR offline (server spento)', async ({ page }, info) => {
  // Server dedicato: spegnerlo rende l'app davvero offline, senza routing di Playwright
  // (che in WebKit intercetta le navigazioni prima del service worker).
  const port = 4200 + info.config.projects.findIndex((p) => p.name === info.project.name);
  const server = await startPreview(port);
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  try {
    await page.addInitScript(SHARE_MOCK);
    await page.goto(`http://localhost:${port}/cardscan/`);
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
    await page.reload(); // la pagina passa sotto il controllo del service worker
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 30_000 }).toBe(true);
    await expect
      .poll(
        () =>
          page.evaluate(async () => {
            let n = 0;
            for (const k of await caches.keys()) n += (await (await caches.open(k)).keys()).filter((r) => r.url.includes('/tesseract/')).length;
            return n;
          }),
        { timeout: 60_000 },
      )
      .toBe(6);
  } finally {
    await stopPreview(server);
  }
  // server spento: ricaricamento e OCR completo dalla cache del service worker
  await page.reload();
  await expect(page.getByText('I tuoi contatti, senza digitare.')).toBeVisible();
  await scanCard(page, 'rossi-front.png', null);
  await expect(page.locator('#f-email')).toHaveValue('mario.rossi@acmeimpianti.it');
  await shot(page, 'offline-revisione', info.project.name);
  // route vCard del service worker, offline: risposta generata dal parametro d
  const vcard = 'BEGIN:VCARD\r\nVERSION:3.0\r\nN:Rossi;Niccolò;;;\r\nFN:Niccolò Rossi\r\nEND:VCARD\r\n';
  const res = await page.evaluate(async (text) => {
    const bytes = new TextEncoder().encode(text);
    const d = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const r = await fetch(`/cardscan/vcard/${encodeURIComponent('Niccolò Rossi.vcf')}?d=${d}`);
    return { status: r.status, type: r.headers.get('Content-Type'), disp: r.headers.get('Content-Disposition'), text: await r.text() };
  }, vcard);
  expect(res).toEqual({
    status: 200,
    type: 'text/vcard; charset=utf-8',
    disp: `inline; filename="Niccolo Rossi.vcf"; filename*=UTF-8''Niccol%C3%B2%20Rossi.vcf`,
    text: vcard,
  });
  expect(requests.filter((u) => !u.startsWith(`http://localhost:${port}/`) && !u.startsWith('blob:') && !u.startsWith('data:'))).toEqual([]);
});

test('service worker attivo: "Esporta nei Contatti" apre la vCard in un solo iframe nascosto', async ({ page }, info) => {
  await makeCards();
  const port = 4220 + info.config.projects.findIndex((p) => p.name === info.project.name);
  const server = await startPreview(port);
  try {
    await page.addInitScript(SHARE_MOCK);
    await page.goto(`http://localhost:${port}/cardscan/`);
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
    await page.reload();
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 30_000 }).toBe(true);
    await scanCard(page, 'deluca-front.png', null);
    await expect(page.locator('#f-lastName')).toHaveValue('De Luca');
    const exportBtn = page.getByRole('button', { name: 'Esporta nei Contatti' });
    await exportBtn.click();
    await expect(page.getByText('Nella scheda del contatto tocca Condividi, poi Contatti.')).toBeVisible();
    await exportBtn.click(); // secondo tocco: gli iframe non si accumulano
    const frames = page.locator('iframe');
    await expect(frames).toHaveCount(1);
    const src = (await frames.first().getAttribute('src'))!;
    expect(src.startsWith(`http://localhost:${port}/cardscan/vcard/Giovanni%20De%20Luca.vcf?d=`)).toBe(true);
    expect(await frames.first().getAttribute('aria-hidden')).toBe('true');
    await expect(frames.first()).toBeHidden();
    const res = await page.evaluate(async (u) => {
      const r = await fetch(u);
      return { status: r.status, type: r.headers.get('Content-Type'), text: await r.text() };
    }, src);
    expect(res.status).toBe(200);
    expect(res.type).toBe('text/vcard; charset=utf-8');
    expect(res.text.startsWith('BEGIN:VCARD\r\nVERSION:3.0\r\nN:De Luca;Giovanni;;;\r\nFN:Giovanni De Luca\r\n')).toBe(true);
    expect(res.text.endsWith('END:VCARD\r\n')).toBe(true);
    // nessuna condivisione di file né foglio "Salva su File" nel percorso principale
    expect(await page.evaluate(() => (window as unknown as { __shared: File[] }).__shared.length)).toBe(0);
    await expect(page.getByRole('dialog', { name: 'Condivisione completata' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Fine' }).click();
    await expect(page.getByTestId('export-state')).toHaveText(/^Esportato il /);
  } finally {
    await stopPreview(server);
  }
});
