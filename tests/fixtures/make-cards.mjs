// Genera immagini sintetiche di biglietti (PNG "scansione" e JPEG "foto") con Playwright.
// Uso: node tests/fixtures/make-cards.mjs  → tests/fixtures/generated/
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { cards, cardHtml, photoHtml } from './cards.mjs';

const out = join(dirname(fileURLToPath(import.meta.url)), 'generated');

export async function makeCards({ force = false } = {}) {
  if (!force && existsSync(join(out, 'broken.jpg')) && existsSync(join(out, 'girasole-front-photo.rgba.gz'))) return out;
  mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  for (const c of cards) {
    for (const sideName of ['front', 'back']) {
      const content = c[sideName];
      if (!content) continue;
      await page.setViewportSize({ width: 1200, height: 1200 });
      await page.setContent(cardHtml(content, c.font, { vertical: c.vertical }));
      await page.evaluate(() => document.fonts.ready);
      const png = await page.locator('#card').screenshot({ type: 'png' });
      writeFileSync(join(out, `${c.id}-${sideName}.png`), png);
      // "foto": biglietto su sfondo, leggermente ruotato, JPEG
      const dataUrl = `data:image/png;base64,${png.toString('base64')}`;
      await page.setViewportSize({ width: 3100, height: 3100 });
      await page.setContent(photoHtml(dataUrl, { vertical: c.vertical, rotate: c.vertical ? 2 : -3, textured: c.textured }));
      await page.waitForFunction(() => [...document.images].every((i) => i.complete));
      const jpg = await page.locator('#bg').screenshot({ type: 'jpeg', quality: 85 });
      writeFileSync(join(out, `${c.id}-${sideName}-photo.jpg`), jpg);
    }
  }
  // biglietto verticale fotografato in orizzontale (testo ruotato di 90°)
  await page.setViewportSize({ width: 1200, height: 1200 });
  const vc = cards.find((c) => c.vertical);
  await page.setContent(cardHtml(vc.front, vc.font, { vertical: true }).replace('<body>', '<body style="width:1050px;height:600px;overflow:hidden"><div style="transform:rotate(-90deg) translate(-600px,0);transform-origin:0 0;width:600px">').replace('</body>', '</div></body>'));
  await page.evaluate(() => document.fonts.ready);
  writeFileSync(join(out, 'vertical-rotated.png'), await page.screenshot({ type: 'png', clip: { x: 0, y: 0, width: 1050, height: 600 } }));
  // copie ridimensionate in scala di grigi (stessa preparazione dell'app) per calibrare il lato lungo OCR
  await page.setViewportSize({ width: 800, height: 600 });
  await page.setContent('<html><body></body></html>');
  for (const c of cards) {
    const src = readFileSync(join(out, `${c.id}-front-photo.jpg`)).toString('base64');
    for (const size of [1600, 2000, 2400]) {
      const b64 = await page.evaluate(
        async ({ src, size }) => {
          const img = new Image();
          img.src = `data:image/jpeg;base64,${src}`;
          await img.decode();
          const scale = Math.min(1, size / Math.max(img.naturalWidth, img.naturalHeight));
          const cv = document.createElement('canvas');
          cv.width = Math.floor(img.naturalWidth * scale);
          cv.height = Math.floor(img.naturalHeight * scale);
          const ctx = cv.getContext('2d');
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, cv.width, cv.height);
          const d = ctx.getImageData(0, 0, cv.width, cv.height);
          const hist = new Uint32Array(256);
          for (let i = 0; i < d.data.length; i += 4) {
            const y = ((d.data[i] * 299 + d.data[i + 1] * 587 + d.data[i + 2] * 114) / 1000) | 0;
            d.data[i] = y;
            hist[y]++;
          }
          const n = d.data.length / 4;
          let acc = 0, lo = 0, hi = 255;
          for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= n * 0.01) { lo = v; break; } }
          acc = 0;
          for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= n * 0.99) { hi = v; break; } }
          const k = 255 / Math.max(1, hi - lo);
          for (let i = 0; i < d.data.length; i += 4) {
            const v = Math.max(0, Math.min(255, Math.round((d.data[i] - lo) * k)));
            d.data[i] = d.data[i + 1] = d.data[i + 2] = v;
          }
          ctx.putImageData(d, 0, 0);
          return cv.toDataURL('image/png').split(',')[1];
        },
        { src, size },
      );
      writeFileSync(join(out, `${c.id}-front-s${size}.png`), Buffer.from(b64, 'base64'));
    }
  }
  // pixel RGBA decodificati dal browser (come nell'app), per la pipeline OCR nei test Node:
  // intestazione di 8 byte (larghezza, altezza uint32 LE) + RGBA, compressi con gzip
  for (const f of readdirSync(out).filter((n) => /-photo\.jpg$|^vertical-rotated\.png$/.test(n))) {
    const mime = f.endsWith('.png') ? 'image/png' : 'image/jpeg';
    const src = readFileSync(join(out, f)).toString('base64');
    const { w, h, b64 } = await page.evaluate(
      async ({ src, mime }) => {
        const img = new Image();
        img.src = `data:${mime};base64,${src}`;
        await img.decode();
        const cv = document.createElement('canvas');
        cv.width = img.naturalWidth;
        cv.height = img.naturalHeight;
        const ctx = cv.getContext('2d');
        ctx.drawImage(img, 0, 0);
        const d = ctx.getImageData(0, 0, cv.width, cv.height).data;
        let bin = '';
        for (let i = 0; i < d.length; i += 0x8000) bin += String.fromCharCode.apply(null, d.subarray(i, i + 0x8000));
        return { w: cv.width, h: cv.height, b64: btoa(bin) };
      },
      { src, mime },
    );
    const head = Buffer.alloc(8);
    head.writeUInt32LE(w, 0);
    head.writeUInt32LE(h, 4);
    writeFileSync(join(out, f.replace(/\.(jpg|png)$/, '.rgba.gz')), gzipSync(Buffer.concat([head, Buffer.from(b64, 'base64')]), { level: 1 }));
  }
  // file non immagine per i test di validazione
  writeFileSync(join(out, 'not-an-image.txt'), 'testo');
  writeFileSync(join(out, 'broken.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x01, 0x02]));
  await browser.close();
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  makeCards({ force: true }).then(() => console.log(`Biglietti generati in ${out}`));
}
