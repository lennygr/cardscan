// Controlli sul build: URL esterni, file OCR nel precache, manifest valido.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const dist = new URL('../dist/', import.meta.url).pathname;
const errors = [];
const files = [];
const walk = (d) => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else files.push(p);
  }
};
walk(dist);

// 1) nessun URL esterno nel bundle (esclusi i namespace XML/SVG e gli esempi nei commenti di licenza)
const ALLOWED = [/^http:\/\/www\.w3\.org\//, /^https?:\/\/(www\.)?w3\.org\//];
// workbox-*.js (runtime generato da workbox-build) contiene solo il link testuale
// "bit.ly/wb-precache" in un messaggio d'errore: non è mai richiesto.
const RUNTIME_EXCEPTIONS = { 'workbox-': [/^https:\/\/bit\.ly\/wb-precache$/] };
const textFiles = files.filter((f) => /\.(js|css|html|webmanifest|json)$/.test(f));
for (const f of textFiles) {
  const src = readFileSync(f, 'utf8');
  for (const m of src.matchAll(/https?:\/\/[^\s"'`)<>\\]+/g)) {
    const exc = Object.entries(RUNTIME_EXCEPTIONS).find(([prefix]) => relative(dist, f).startsWith(prefix))?.[1] ?? [];
    if (!ALLOWED.some((r) => r.test(m[0])) && !exc.some((r) => r.test(m[0]))) errors.push(`URL esterno in ${relative(dist, f)}: ${m[0]}`);
  }
}

// 2) precache: ogni file OCR deve esserci
const sw = readFileSync(join(dist, 'sw.js'), 'utf8');
const ocrFiles = files.filter((f) => f.includes('/tesseract/')).map((f) => relative(dist, f));
for (const f of ocrFiles) if (!sw.includes(`"${f}"`)) errors.push(`File OCR assente dal precache: ${f}`);
// route vCard nel service worker, esclusa dal fallback di navigazione
if (!sw.includes('denylist:[/\\/vcard\\//]')) errors.push('sw.js: route vcard non esclusa dal fallback di navigazione');
if (!sw.includes('text/vcard; charset=utf-8')) errors.push('sw.js: gestore della route vcard assente');
const precached = [...sw.matchAll(/url:"([^"]+)"/g)].map((m) => m[1]);
const total = precached.reduce((s, u) => s + statSync(join(dist, u)).size, 0);

// 3) manifest
const manifest = JSON.parse(readFileSync(join(dist, 'manifest.webmanifest'), 'utf8'));
const need = { name: 'CardScan', short_name: 'CardScan', lang: 'it', display: 'standalone', orientation: 'portrait' };
for (const [k, v] of Object.entries(need)) if (manifest[k] !== v) errors.push(`manifest.${k} = ${manifest[k]} (atteso ${v})`);
for (const k of ['start_url', 'scope']) if (!manifest[k] || /^https?:/.test(manifest[k])) errors.push(`manifest.${k} non relativo`);
const sizes = manifest.icons.map((i) => `${i.sizes}${i.purpose === 'maskable' ? 'm' : ''}`);
for (const s of ['192x192', '512x512', '512x512m']) if (!sizes.includes(s)) errors.push(`icona ${s} mancante`);
for (const i of manifest.icons) statSync(join(dist, i.src));
const html = readFileSync(join(dist, 'index.html'), 'utf8');
for (const needle of ['viewport-fit=cover', 'apple-touch-icon', 'apple-mobile-web-app-capable', 'mobile-web-app-capable', 'apple-mobile-web-app-title', 'apple-mobile-web-app-status-bar-style', 'theme-color', 'manifest.webmanifest'])
  if (!html.includes(needle)) errors.push(`index.html: manca ${needle}`);

console.log(`[check] file OCR nel precache: ${ocrFiles.length} (${ocrFiles.join(', ')})`);
console.log(`[check] precache: ${precached.length} voci, ${(total / 1048576).toFixed(1)} MB`);
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log('[check] OK: nessun URL esterno nel bundle, manifest valido');
