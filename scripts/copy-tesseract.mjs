// Copia in public/tesseract/ i file necessari all'OCR locale (self-hosting).
// Usato anche dai test OCR in Node. Nessuna dipendenza esterna.
import { copyFileSync, mkdirSync, existsSync, readdirSync, readFileSync, statSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'tesseract');
const coreOut = join(out, 'core');
const langOut = join(out, 'lang');

const pkgDir = (name) => dirname(require.resolve(`${name}/package.json`));
const tessDir = pkgDir('tesseract.js');
const coreDir = pkgDir('tesseract.js-core');

rmSync(out, { recursive: true, force: true });
mkdirSync(coreOut, { recursive: true });
mkdirSync(langOut, { recursive: true });

const copies = [[join(tessDir, 'dist', 'worker.min.js'), join(out, 'worker.min.js')]];

// L'app usa sempre OEM LSTM_ONLY: tesseract.js carica solo le varianti "-lstm"
// (relaxedsimd / simd / base, scelta a runtime). I file .wasm.js includono il wasm.
const coreFiles = readdirSync(coreDir).filter((f) => /^tesseract-core.*-lstm\.wasm\.js$/.test(f) || f === 'tesseract-core-lstm.wasm.js');
const unique = [...new Set(coreFiles)];
if (unique.length < 3) throw new Error(`File core LSTM mancanti in ${coreDir}: ${unique.join(', ')}`);
for (const f of unique) copies.push([join(coreDir, f), join(coreOut, f)]);

for (const lang of ['ita', 'eng']) {
  copies.push([join(pkgDir(`@tesseract.js-data/${lang}`), '4.0.0_best_int', `${lang}.traineddata.gz`), join(langOut, `${lang}.traineddata.gz`)]);
}

let total = 0;
for (const [src, dst] of copies) {
  if (!existsSync(src)) throw new Error(`File mancante: ${src}`);
  copyFileSync(src, dst);
  total += statSync(dst).size;
}
// Il worker contiene come valori predefiniti URL del CDN jsdelivr: l'app passa sempre
// corePath e langPath locali, quindi li rimuoviamo per escludere ogni richiesta esterna.
const workerFile = join(out, 'worker.min.js');
const stripped = readFileSync(workerFile, 'utf8').replace(/https?:\/\/[^\s"'`)<>\\${}]+/g, '');
writeFileSync(workerFile, stripped);
console.log(`[tesseract] copiati ${copies.length} file in public/tesseract (${(total / 1048576).toFixed(1)} MB)`);
