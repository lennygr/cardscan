import { readFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { test as base, expect, type Page } from '@playwright/test';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
// @ts-expect-error modulo JS dei fixture
import { makeCards } from '../fixtures/make-cards.mjs';

export const cardsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'generated');

/** Simula il foglio di condivisione: registra i File condivisi o lancia AbortError. */
export const SHARE_MOCK = `
  window.__shared = [];
  window.__shareMode = 'ok';
  Object.defineProperty(navigator, 'canShare', { configurable: true, value: (d) => !!(d && d.files && d.files.length) });
  Object.defineProperty(navigator, 'share', { configurable: true, value: async (d) => {
    if (window.__shareMode === 'abort') throw new DOMException('annullato', 'AbortError');
    window.__shared.push(d.files[0]);
  }});
`;

type Fixtures = { external: string[]; app: Page };

export const test = base.extend<Fixtures>({
  external: async ({ context }, use) => {
    const blocked: string[] = [];
    await context.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.hostname === 'localhost' || url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
      blocked.push(url.href);
      return route.abort();
    });
    await use(blocked);
    expect(blocked, 'richieste verso domini esterni').toEqual([]);
  },
  app: async ({ page, external }, use) => {
    void external;
    await makeCards();
    await page.addInitScript(SHARE_MOCK);
    await page.goto('./');
    await expect(page.getByRole('heading', { name: 'CardScan' })).toBeVisible();
    await use(page);
  },
});

export { expect, makeCards };

export async function shot(page: Page, name: string, project: string) {
  await page.waitForTimeout(350); // fine delle transizioni CSS
  await page.screenshot({ path: `test-results/screens/${project}-${name}.png`, fullPage: false });
}

/** Esegue una scansione completa e arriva alla revisione. */
export async function scanCard(page: Page, front: string, back: string | null, via: 'gallery' | 'camera' = 'gallery') {
  await page.getByRole('button', { name: 'Nuovo biglietto' }).click();
  await expect(page.getByRole('heading', { name: 'Fotografa il fronte' })).toBeVisible();
  await page.getByTestId(`${via}-front`).setInputFiles(join(cardsDir, front));
  await expect(page.getByAltText('Anteprima del fronte')).toBeVisible();
  await page.getByRole('button', { name: 'Conferma' }).click();
  await expect(page.getByRole('heading', { name: 'Fotografa il retro' })).toBeVisible();
  if (back) {
    await page.getByTestId(`${via}-back`).setInputFiles(join(cardsDir, back));
    await expect(page.getByAltText('Anteprima del retro')).toBeVisible();
    await page.getByRole('button', { name: 'Conferma' }).click();
  } else {
    await page.getByRole('button', { name: 'Salta retro' }).click();
  }
  await expect(page.getByRole('heading', { name: 'Revisione' })).toBeVisible({ timeout: 150_000 });
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
  '.gz': 'application/gzip',
  '.json': 'application/json',
};

/** Server statico minimale di dist/ (spegnibile: offline reale per il service worker). */
export async function startPreview(port: number): Promise<Server> {
  const dist = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'dist');
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    if (!path.startsWith('/cardscan/')) {
      res.writeHead(404).end();
      return;
    }
    let file = normalize(join(dist, path.slice('/cardscan/'.length)));
    if (!file.startsWith(dist)) {
      res.writeHead(403).end();
      return;
    }
    if (path.endsWith('/')) file = join(file, 'index.html');
    readFile(file).then(
      (data) => res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' }).end(data),
      () => res.writeHead(404).end(),
    );
  });
  await new Promise<void>((r) => server.listen(port, 'localhost', r));
  return server;
}

export async function stopPreview(server: Server): Promise<void> {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
}
