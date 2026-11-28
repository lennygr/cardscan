// Script di sviluppo: genera le icone PNG reali da assets/icon.svg (Chromium di Playwright).
// Uso: npm run icons
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const svg = readFileSync(new URL('../assets/icon.svg', import.meta.url), 'utf8');
const targets = [
  ['public/icons/apple-touch-icon-180.png', 180, 1],
  ['public/icons/icon-192.png', 192, 1],
  ['public/icons/icon-512.png', 512, 1],
  // maskable: contenuto ridotto all'80% (zona sicura), sfondo a tutto campo
  ['public/icons/icon-512-maskable.png', 512, 0.8],
];
const browser = await chromium.launch();
const page = await browser.newPage();
for (const [file, size, scale] of targets) {
  await page.setViewportSize({ width: size, height: size });
  const inner = Math.round(size * scale);
  await page.setContent(`<html><body style="margin:0;background:#1C2B4A;width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center">
    <div style="width:${inner}px;height:${inner}px">${svg.replace('<svg ', `<svg width="${inner}" height="${inner}" `)}</div></body></html>`);
  writeFileSync(file, await page.screenshot({ type: 'png', omitBackground: false }));
  console.log(file);
}
writeFileSync('public/icons/icon.svg', svg);
await browser.close();
