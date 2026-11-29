import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js/max';
import FIRST_NAMES_LIST from './first-names.json';
import { alnumKey, normalizeText } from './normalize';
import { cleanOcrLine } from './ocr-clean';
import { emptyExtracted, type BBox, type Extracted, type FieldKey, type OcrSideResult } from './types';

/* ------------------------------------------------------------------ */
/* Dati di riferimento                                                 */
/* ------------------------------------------------------------------ */

const PROVINCES = new Set(
  (
    'AG AL AN AO AP AQ AR AT AV BA BG BI BL BN BO BR BS BT BZ CA CB CE CH CL CN CO CR CS CT CZ EN FC FE FG FI FM FR GE GO GR IM IS KR LC LE LI LO LT LU MB MC ME MI MN MO MS MT NA NO NU OR PA PC PD PE PG PI PN PO PR PT PU PV PZ RA RC RE RG RI RM RN RO SA SI SO SP SR SS SU SV TA TE TN TO TP TR TS TV UD VA VB VC VE VI VR VT VV'
  ).split(' '),
);

const COUNTRIES: Record<string, string> = {
  italia: 'Italia',
  italy: 'Italy',
  germany: 'Germany',
  germania: 'Germania',
  deutschland: 'Deutschland',
  france: 'France',
  francia: 'Francia',
  spain: 'Spain',
  spagna: 'Spagna',
  espana: 'España',
  switzerland: 'Switzerland',
  svizzera: 'Svizzera',
  schweiz: 'Schweiz',
  suisse: 'Suisse',
  austria: 'Austria',
  osterreich: 'Österreich',
  'united kingdom': 'United Kingdom',
  uk: 'UK',
  'regno unito': 'Regno Unito',
  england: 'England',
  usa: 'USA',
  'united states': 'United States',
  'stati uniti': 'Stati Uniti',
  netherlands: 'Netherlands',
  'paesi bassi': 'Paesi Bassi',
  olanda: 'Olanda',
  belgium: 'Belgium',
  belgio: 'Belgio',
  portugal: 'Portugal',
  portogallo: 'Portogallo',
  'san marino': 'San Marino',
  slovenia: 'Slovenia',
  croatia: 'Croatia',
  croazia: 'Croazia',
  poland: 'Poland',
  polonia: 'Polonia',
  ireland: 'Ireland',
  irlanda: 'Irlanda',
  greece: 'Greece',
  grecia: 'Grecia',
};

/** Regione telefonica (ISO) per i paesi riconosciuti, per chiave normalizzata. */
const COUNTRY_REGION: Record<string, CountryCode> = {
  italia: 'IT', italy: 'IT', germany: 'DE', germania: 'DE', deutschland: 'DE', france: 'FR', francia: 'FR',
  spain: 'ES', spagna: 'ES', espana: 'ES', switzerland: 'CH', svizzera: 'CH', schweiz: 'CH', suisse: 'CH',
  austria: 'AT', osterreich: 'AT', 'united kingdom': 'GB', uk: 'GB', 'regno unito': 'GB', england: 'GB',
  usa: 'US', 'united states': 'US', 'stati uniti': 'US', netherlands: 'NL', 'paesi bassi': 'NL', olanda: 'NL',
  belgium: 'BE', belgio: 'BE', portugal: 'PT', portogallo: 'PT', 'san marino': 'SM', slovenia: 'SI',
  croatia: 'HR', croazia: 'HR', poland: 'PL', polonia: 'PL', ireland: 'IE', irlanda: 'IE', greece: 'GR', grecia: 'GR',
};

const US_STATES = new Set(
  'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' '),
);

/** Nomi di battesimo comuni (minuscolo, senza accenti): pacchetto npm "human-names" (MIT) + nomi italiani. */
const FIRST_NAMES = new Set<string>(FIRST_NAMES_LIST as string[]);

/** Congiunzioni: mai token autonomi di un nome di persona. */
const CONJUNCTIONS = new Set(['and', 'e', '&', 'und', 'et', 'of', 'for']);

/** Parole aziendali: mai parte di un nome di persona. */
const COMPANY_WORDS = new Set(
  (
    'mergers acquisitions group gruppo holding holdings services service servizi solutions consulting partners associates associati international studio agenzia agency distribuzione giocattoli commerciale srl spa company corporation corp industries industrie industria systems technologies technology trading logistics logistica impianti costruzioni edilizia immobiliare assicurazioni bank banca capital ventures enterprises global'
  ).split(' '),
);

const TLDS = new Set(
  (
    'it com net org eu info biz io co me tv de fr es ch at uk be nl pt pl ie gr se no dk fi cz sk hu ro si hr sm va lu li us ca au nz jp cn in br mx ar ru tr il za ae shop store online site tech app dev cloud studio design agency email digital srl group'
  ).split(' '),
);

const PARTICLES = new Set(['de', 'di', 'da', 'del', 'della', 'dello', 'dei', 'degli', 'delle', 'dal', 'dalla', 'lo', 'la', 'van', 'von', 'der', 'den', 'du', 'le', "d'", 'mc', 'mac']);

const LEGAL_FORM =
  /(?:^|[\s,(])(s\.\s?r\.\s?l\.(?:\s?s\.?)?|srls?\b|s\.\s?p\.\s?a\.?|spa\b|s\.\s?n\.\s?c\.?|snc\b|s\.\s?a\.\s?s\.?|sas\b|soc\.?\s*coop\.?(?:\s*a\s*r\.?\s*l\.?)?|societ[aà] cooperativa|ltd\.?|limited\b|gmbh\b|inc\.?(?=$|[\s,.])|llc\b|s\.a\.(?=$|[\s,])|s\.l\.(?=$|[\s,])|b\.v\.?(?=$|[\s,])|bv\b|ag\b|sagl\b|plc\b|onlus\b)/i;

const ROLE_WORDS = [
  'titolare',
  'amministratore',
  'amministratore delegato',
  'ceo',
  'cto',
  'cfo',
  'coo',
  'direttore',
  'direttrice',
  'director',
  'responsabile',
  'manager',
  'area manager',
  'sales',
  'commerciale',
  'agente',
  'buyer',
  'account',
  'marketing',
  'founder',
  'co-founder',
  'cofounder',
  'fondatore',
  'fondatrice',
  'owner',
  'ufficio acquisti',
  'acquisti',
  'presidente',
  'president',
  'vice president',
  'consulente',
  'consultant',
  'ingegnere',
  'engineer',
  'architetto',
  'architect',
  'avvocato',
  'geometra',
  'dottore',
  'socio',
  'partner',
  'head of',
  'specialist',
  'tecnico',
  'segreteria',
  'assistente',
  'assistant',
  'project',
  'developer',
  'designer',
  'export',
  'product',
  'officer',
  'executive',
  'coordinatore',
  'coordinatrice',
  'supervisor',
  'rappresentante',
  'chef',
  'geschäftsführer',
  'geschaftsfuhrer',
  'leiter',
  'directeur',
  'gerente',
  'business developer',
  'key account',
];
const ROLE_RE = new RegExp(
  `(?:^|[^\\p{L}])(${ROLE_WORDS.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?=$|[^\\p{L}])`,
  'iu',
);

/** Righe da mandare direttamente nelle note (dati fiscali, social). */
const NOTE_RE =
  /\b(p\.?\s?iva|partita\s+iva|c\.?\s?f\.?(?=\s|:|$)|cod(?:ice)?\.?\s*fisc(?:ale)?|vat(?:\s*(?:no|number|id))?|r\.?e\.?a\.?(?=\s|:|$)|cap\.?\s*soc(?:iale)?|c\.?c\.?i\.?a\.?a\.?|ust-?id|siret|linkedin|instagram|facebook|twitter|tiktok|youtube|skype|whatsapp|pec)\b/i;

const NOT_PHONE_LABEL =
  /(p\.?\s?iva|partita\s+iva|c\.?\s?f\.?|cod(?:ice)?\.?\s*fisc(?:ale)?|vat|r\.?e\.?a\.?|cap\.?\s*soc(?:iale)?|c\.?c\.?i\.?a\.?a\.?|ust-?id|iban|siret|reg\.?|n\.?\s*iscr)[\s.:n°]*$/i;

/* Dati fiscali: etichette, comprese le varianti prodotte dall'OCR ("C.F.ePI", "C.F.ePl", "CEePl"). */
const FISCAL_COMBINED = /(?<![\p{L}])c\.?\s?[fe]\.?\s*(?:e|ed|\/|-|&)?\s*p\.?\s?(?:[il1|]va|[il1|]\.?(?:\s?va)?)(?![\p{L}])/iu;
const FISCAL_PIVA = /(?<![\p{L}])(?:p\.?\s?[il1|]va|partita\s+iva|p\.\s?[il1|]\.|pi(?=[\s.:]*(?:it)?\s*\d{11})|vat(?:\s*(?:no|number|id|reg)\.?)?)(?![\p{L}])/iu;
const FISCAL_CF = /(?<![\p{L}])(?:c\.\s?f\.?|cf(?=[\s.:]|$)|cod(?:ice)?\.?\s*fisc(?:ale)?\.?)(?![\p{L}])/iu;
/** Numero fiscale italiano: P.IVA (11 cifre, eventuale prefisso IT) o codice fiscale personale (16 caratteri). */
const FISCAL_NUMBER = /(?<![A-Z0-9])(IT)?\s?(\d{11}|[A-Z]{6}\d{2}[A-Z]\d{2}[A-Z]\d{3}[A-Z])(?![A-Z0-9])/i;

/**
 * Confusioni OCR tipiche nelle righe fiscali: O al posto di 0 dentro le sequenze di cifre,
 * 1, l o | al posto di I nel prefisso paese ("1T", "lT" → "IT").
 */
export function fixFiscalOcr(text: string): string {
  return text.replace(/(?<=\d[oO]*)[oO](?=[oO]*\d)/g, '0').replace(/(?<![\p{L}\d])[1l|]T(?=\s?\d)/gu, 'IT');
}

/** Controllo di validità della Partita IVA italiana (cifra di controllo, algoritmo di Luhn). */
export function isValidPartitaIva(s: string): boolean {
  if (!/^\d{11}$/.test(s) || /^0{11}$/.test(s)) return false;
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    let d = Number(s[i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return (10 - (sum % 10)) % 10 === Number(s[10]);
}

type FiscalKind = 'combined' | 'piva' | 'cf';
const FISCAL_LABEL: Record<FiscalKind, string> = { combined: 'C.F./P.IVA', piva: 'P.IVA', cf: 'C.F.' };

function findFiscalLabel(text: string): { kind: FiscalKind; end: number } | null {
  for (const [kind, re] of [
    ['combined', FISCAL_COMBINED],
    ['piva', FISCAL_PIVA],
    ['cf', FISCAL_CF],
  ] as const) {
    const m = re.exec(text);
    if (m) return { kind, end: m.index + m[0].length };
  }
  return null;
}

/** Distanza di Levenshtein. */
export function levenshtein(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length]!;
}

/**
 * Una riga OCR (anche di rumore) conferma l'etichetta del dominio se, ridotta alle sole lettere
 * minuscole, ne è una sottostringa di almeno 5 lettere o ha similarità di Levenshtein ≥ 0,6.
 */
export function confirmsDomain(text: string, label: string): boolean {
  const letters = normalizeText(text).replace(/[^a-z]/g, '');
  if (letters.length < 3 || !label) return false;
  if (letters.length >= 5 && label.includes(letters)) return true;
  return 1 - levenshtein(letters, label) / Math.max(letters.length, label.length) >= 0.6;
}

/** "di <Nome> <Cognome> & C. sas|snc": coda della ragione sociale. */
const RAGIONE_SOCIALE = /^[dD]i\s+(\p{Lu}[\p{L}'’]+(?:\s+\p{Lu}[\p{L}'’]+){1,2})\s*&\s*[cC]\.?\s*([sS]\.?\s?[aA]\.?\s?[sS]\.?|[sS]\.?\s?[nN]\.?\s?[cC]\.?)(?![\p{L}])/u;

const STREET_SUFFIX = /^(scala|sc\.|int\.?|interno|piano|p\.|bis|ter)$/i;
const CIVIC = /^\d+[a-z]?(?:\/[a-z0-9]{1,3})?[,.]?$/i;

/**
 * Dopo il numero civico (112, 112/a, 45b) tiene solo i suffissi noti (scala, int., piano, bis...)
 * e scarta il resto (rumore OCR). Un numero seguito da una parola è parte del nome ("Via 4 Novembre 12").
 */
export function trimStreet(street: string): string {
  const toks = street.split(' ');
  for (let i = 1; i < toks.length; i++) {
    if (!CIVIC.test(toks[i]!)) continue;
    const after = toks.slice(i + 1);
    if (after.some((w) => /^\p{L}{3,}[,.]?$/u.test(w) && !STREET_SUFFIX.test(w))) continue;
    const kept: string[] = [];
    for (let j = 0; j < after.length; j++) {
      if (!STREET_SUFFIX.test(after[j]!)) break;
      kept.push(after[j]!);
      const next = after[j + 1];
      if (next && /^[\p{L}\p{N}]{1,3}$/u.test(next) && !STREET_SUFFIX.test(next)) {
        kept.push(next);
        j++;
      }
    }
    return [...toks.slice(0, i + 1), ...kept].join(' ').replace(/[,.]$/, '');
  }
  return street;
}

const STREET_IT =
  /^(via|v\.(?=\s)|viale|v\.le|piazza|piazzale|p\.?\s?za|p\.zza|p\.le|corso|c\.so|largo|vicolo|v\.lo|strada|str\.|località|localita|loc\.|contrada|c\.da|s\.s\.|s\.p\.|ss\s?\d|sp\s?\d|frazione|fraz\.|borgo|lungomare|lungotevere|galleria|traversa|vico|salita|calle|campo|zona industriale|z\.i\.)(?=\s|\.|$)/i;

const STREET_FOREIGN =
  /\b(street|st\.|avenue|ave\.?|road|rd\.|boulevard|blvd\.?|lane|drive|way|square|place|rue|chemin|calle|avenida|plaza|rua|laan)\b|\p{L}(straße|strasse|str\.|weg|platz|allee|gasse|straat)(?![\p{L}])|\b(straße|strasse|weg|platz|allee|gasse)\b/iu;

const LABEL_PREFIX =
  /^(e-?mail|mail|e|email|web|website|sito|www|url|tel(?:efono)?|t|ph(?:one)?|cell(?:ulare)?|mob(?:ile)?|m|fax|f|uff(?:icio)?|office|centralino|indirizzo|address|sede(?:\s+legale|\s+operativa)?|head\s*office|pec(?![a-z]))\s*[.:]?\s*/i;

/* ------------------------------------------------------------------ */
/* Struttura di lavoro                                                 */
/* ------------------------------------------------------------------ */

interface Seg {
  text: string;
  /** Riga OCR originale (per "riga di origine"). */
  origin: string;
  index: number;
  height: number;
  bbox?: BBox;
  used: boolean;
}

interface PhoneHit {
  raw: string;
  label: 'mobile' | 'phone' | 'fax' | 'telex' | null;
  origin: string;
  index: number;
}

const EMAIL_RE = /[A-Za-z0-9](?:[A-Za-z0-9._%+-]{0,62}[A-Za-z0-9])?@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,24}(?![A-Za-z0-9-])/g;
const URL_RE = /(?:https?:\/\/)?(?:www\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.([a-z]{2,12})(?:\/[^\s,;]*)?/gi;
const PHONE_RE = /(?:\+|00)?\(?\d[\d\s./()-]{4,}\d/g;
const PHONE_LABEL_RE =
  /(telex|tlx|tx|cell(?:ulare)?|mob(?:ile)?|m|tel(?:efono)?(?:\s*\/\s*fax)?|t|ph(?:one)?|uff(?:icio)?|office|centralino|fax|f)\s*[.:]?\s*(?:\(\+?\d+\)\s*)?$/i;

function cleanLine(s: string): string {
  return s
    .replace(/[​ ]/g, ' ')
    .replace(/[“”«»]/g, '"')
    .replace(/[‘’`´]/g, "'")
    .replace(/^[\s|•·*>\-–—_~=]+/, '')
    .replace(/[\s|•·*<\-–—_~=]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function hasMeaning(s: string): boolean {
  return (s.match(/[\p{L}\p{N}]/gu) ?? []).length >= 2;
}

interface NoiseLine {
  text: string;
  index: number;
  used: boolean;
}

function collectSegments(front: OcrSideResult | null, back: OcrSideResult | null): { segs: Seg[]; noise: NoiseLine[] } {
  const segs: Seg[] = [];
  const noise: NoiseLine[] = [];
  /** Chiave alfanumerica → lato in cui è comparsa. */
  const seen = new Map<string, OcrSideResult>();
  let index = 0;
  for (const side of [front, back]) {
    if (!side) continue;
    const lines = side.lines.length > 0 ? side.lines : side.text.split(/\r?\n/).map((text) => ({ text, confidence: side.confidence, height: 0, bbox: undefined as BBox | undefined }));
    for (const line of lines) {
      const clean = cleanOcrLine(line);
      const origin = cleanLine(clean.text);
      if (clean.noise) {
        // rumore: mai nei campi né nelle Note, solo come conferma dell'insegna
        if (origin) noise.push({ text: origin, index: index++, used: false });
        continue;
      }
      if (!hasMeaning(origin)) continue;
      const key = alnumKey(origin);
      // scarta solo righe ripetute tra fronte e retro o righe identiche lunghe (≥ 8 caratteri alfanumerici),
      // mai frammenti brevi dello stesso lato ("Pierce &" / "PIERCE")
      const prev = seen.get(key);
      if (prev && (prev !== side || key.length >= 8)) continue;
      if (!prev) seen.set(key, side);
      const parts = origin.split(/\s+[|•·]\s+|\s{3,}/).map(cleanLine).filter(hasMeaning);
      for (const text of parts) segs.push({ text, origin, index, height: line.height, bbox: line.bbox, used: false });
      index += 1;
    }
  }
  return { segs, noise };
}

/** Testo residuo dopo l'estrazione di un token: torna disponibile se significativo. */
function residual(text: string): string {
  let r = text;
  for (let i = 0; i < 3; i++) r = r.replace(LABEL_PREFIX, '');
  r = r.replace(/\s*[-–,;:|/]\s*$/, '').replace(/^\s*[-–,;:|/]\s*/, '');
  return cleanLine(r);
}

/* ------------------------------------------------------------------ */
/* Email e sito                                                        */
/* ------------------------------------------------------------------ */

const EMAIL_LABEL_WORDS = new Set(['e', 'email', 'mail', 'm', 'posta']);

/** Corregge solo gli spazi attorno a "@" e "." nella zona dell'indirizzo email. */
export function fixEmailSpacing(s: string): string {
  if (!s.includes('@')) return s;
  let out = s.replace(/\s*@\s*/g, '@');
  // dominio: "acme . it" -> "acme.it"
  out = out.replace(/@([A-Za-z0-9-]+(?:\s*\.\s*[A-Za-z0-9-]+)+)/g, (_m, dom: string) => '@' + dom.replace(/\s*\.\s*/g, '.'));
  // parte locale: "mario . rossi@" -> "mario.rossi@" (non unisce etichette come "E. info@")
  out = out.replace(/([A-Za-z0-9_+-]+)\s*\.\s+([A-Za-z0-9._+-]+@)|([A-Za-z0-9_+-]+)\s+\.\s*([A-Za-z0-9._+-]+@)/g, (m, a1, b1, a2, b2) => {
    const a = (a1 ?? a2) as string;
    const b = (b1 ?? b2) as string;
    if (EMAIL_LABEL_WORDS.has(a.toLowerCase())) return m;
    return `${a}.${b}`;
  });
  return out;
}

function domainLabel(host: string): string {
  const parts = host.toLowerCase().replace(/^www\./, '').split('.');
  parts.pop(); // TLD
  if (parts.length > 1 && ['co', 'com'].includes(parts[parts.length - 1] ?? '')) parts.pop();
  return (parts.pop() ?? '').replace(/[^a-z0-9]/g, '');
}

/** Etichetta del dominio con trattini e underscore ("rossi-impianti"). */
function domainRawLabel(host: string): string {
  const parts = host.toLowerCase().replace(/^www\./, '').split('.');
  parts.pop();
  if (parts.length > 1 && ['co', 'com'].includes(parts[parts.length - 1] ?? '')) parts.pop();
  return (parts.pop() ?? '').replace(/[^a-z0-9_-]/g, '');
}

/** "rossi-impianti" → "Rossi Impianti", "mondobimbi" → "Mondobimbi". */
export function companyFromLabel(label: string): string {
  return label
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

const PEC_DOMAIN = /pec\.|legalmail/i;

const GENERIC_DOMAINS = new Set(['gmail', 'yahoo', 'hotmail', 'outlook', 'libero', 'virgilio', 'alice', 'tiscali', 'icloud', 'me', 'live', 'fastwebnet', 'tin', 'email', 'pec', 'legalmail', 'aruba', 'gmx', 'web', 'protonmail']);

/* ------------------------------------------------------------------ */
/* Nomi                                                                */
/* ------------------------------------------------------------------ */

function titleCase(word: string): string {
  if (word.length <= 1) return word.toUpperCase();
  // conserva maiuscole interne (McDonald, D'Amico), converte solo le parole tutte maiuscole
  if (word === word.toUpperCase()) {
    return word
      .toLowerCase()
      .replace(/(^|['\-])(\p{L})/gu, (_m, p: string, c: string) => p + c.toUpperCase());
  }
  return word;
}

const NAME_WORD = /^(?:\p{Lu}[\p{L}'’-]*\.?|\p{Lu}\.|d'\p{Lu}[\p{L}]*|(?:de|di|da|del|della|dello|dei|degli|lo|la|van|von|der|den|du|le)|\p{Lu}[\p{L}]*'\p{Lu}[\p{L}]*)$/u;

function wordKey(w: string): string {
  return normalizeText(w).replace(/[^a-z&'-]/g, '');
}

/** Congiunzione autonoma o parola aziendale (mai in un nome di persona). */
function isCompanyOrConjunction(w: string): boolean {
  const k = wordKey(w);
  return CONJUNCTIONS.has(k) || COMPANY_WORDS.has(k);
}

/** Nome di battesimo presente nel dizionario. */
function isFirstName(w: string): boolean {
  const k = wordKey(w);
  return k.replace(/[^a-z]/g, '').length > 1 && FIRST_NAMES.has(k);
}

function hasFirstName(text: string): boolean {
  return stripHonorifics(text).split(' ').some(isFirstName);
}

function isPersonShaped(text: string): boolean {
  if (/\d|@|\//.test(text)) return false;
  if (LEGAL_FORM.test(text) || ROLE_RE.test(text) || NOTE_RE.test(text)) return false;
  if (STREET_IT.test(text)) return false;
  const words = stripHonorifics(text).split(' ').filter(Boolean);
  if (words.length < 2 || words.length > 4) return false;
  if (words.some(isCompanyOrConjunction)) return false;
  if (!words.every((w) => NAME_WORD.test(w))) return false;
  if (PARTICLES.has(words[0]!.toLowerCase())) return false;
  const lettersOnly = words.filter((w) => w.replace(/[.'’-]/g, '').length > 1);
  if (lettersOnly.length < 2) return false;
  if (normalizeText(text) in COUNTRIES) return false;
  return true;
}

interface NameSplit {
  first: string[];
  last: string[];
  certain: boolean;
  emailMatch: boolean;
}

function emailTokens(local: string): string[] {
  return local
    .toLowerCase()
    .split(/[._-]+/)
    .map((t) => t.replace(/[^a-z]/g, ''))
    .filter(Boolean);
}

/** Verifica se le parole (prima/seconda parte) corrispondono ai token dell'email. */
function matchEmail(first: string[], last: string[], tokens: string[]): boolean {
  if (tokens.length < 2 && tokens.length !== 1) return false;
  for (const f of keyVariants(first.join(''))) {
    for (const l of keyVariants(last.join(''))) {
      if (matchEmailKeys(f, l, tokens)) return true;
    }
  }
  return false;
}

/** Varianti della chiave con traslitterazione tedesca (ü → ue) per il confronto con l'email. */
function keyVariants(s: string): string[] {
  const a = alnumKey(s);
  const b = alnumKey(s.replace(/ä/gi, 'ae').replace(/ö/gi, 'oe').replace(/ü/gi, 'ue').replace(/ß/g, 'ss'));
  return a === b ? [a] : [a, b];
}

function matchEmailKeys(f: string, l: string, tokens: string[]): boolean {
  if (!f || !l) return false;
  if (tokens.length === 1) {
    const t = tokens[0]!;
    return t === f + l || t === l + f || t === f[0] + l || t === l + f[0];
  }
  const [a, b] = [tokens[0]!, tokens[tokens.length - 1]!];
  const eq = (tok: string, part: string) => tok === part || (tok.length === 1 && tok === part[0]);
  return (eq(a, f) && eq(b, l) && !(a.length === 1 && b.length === 1)) || (eq(a, l) && eq(b, f) && !(a.length === 1 && b.length === 1));
}

function emailScore(text: string, tokens: string[]): number {
  if (tokens.length === 0) return 0;
  const words = text.split(' ').flatMap((w) => keyVariants(w)).filter(Boolean);
  let score = 0;
  for (const t of tokens) {
    if (t.length > 1 && words.includes(t)) score += 1;
  }
  const joined = words.join('');
  if (tokens.length === 1 && tokens[0]!.length > 3 && joined.includes(tokens[0]!.slice(1))) score += 1;
  return score;
}

const HONORIFIC = /^(dr|dott|dott\.ssa|dottssa|ing|avv|arch|geom|prof|prof\.ssa|rag|sig|sig\.ra|sig\.na|mr|mrs|ms|mme|herr|frau)\.?$/i;

/** Rimuove titoli di cortesia/professionali in testa ("Dr.", "Ing.", "Dott.ssa"). */
export function stripHonorifics(text: string): string {
  const words = text.split(' ').filter(Boolean);
  while (words.length > 2 && HONORIFIC.test(words[0]!)) words.shift();
  return words.join(' ');
}

export function splitName(text: string, emailLocal: string | null): NameSplit {
  const words = stripHonorifics(text).split(' ').filter(Boolean);
  const tokens = emailLocal ? emailTokens(emailLocal) : [];
  // 1) disambiguazione con l'email
  if (tokens.length > 0) {
    for (let k = 1; k < words.length; k++) {
      const a = words.slice(0, k);
      const b = words.slice(k);
      if (matchEmail(a, b, tokens)) {
        // l'ordine dell'email (nome.cognome / iniziale.cognome / cognome.iniziale) decide
        const tA = tokens[0]!;
        const tB = tokens[tokens.length - 1]!;
        const aKey = keyVariants(a.join('')).find((k) => tokens.some((t) => t === k || t.includes(k) || t === k[0])) ?? alnumKey(a.join(''));
        const bKey = keyVariants(b.join('')).find((k) => tokens.some((t) => t === k || t.includes(k) || t === k[0])) ?? alnumKey(b.join(''));
        const firstIsA =
          tokens.length === 1
            ? tokens[0] === aKey + bKey || tokens[0] === aKey[0] + bKey
            : tA.length === 1
              ? tA === aKey[0] && tB === bKey
              : tB.length === 1
                ? tB === aKey[0]
                : tA === aKey;
        return firstIsA ? { first: a, last: b, certain: true, emailMatch: true } : { first: b, last: a, certain: true, emailMatch: true };
      }
    }
  }
  // 2) dizionario: il token presente nell'elenco dei nomi è il nome, anche se viene per secondo
  const form = splitByForm(words);
  const dict = words.map(isFirstName);
  const k = dict.indexOf(false);
  const j = dict.indexOf(true);
  let byDict: { first: string[]; last: string[] } | null = null;
  if (k > 0 && dict.slice(k).every((v) => !v)) byDict = { first: words.slice(0, k), last: words.slice(k) };
  else if (j > 0 && dict.slice(j).every(Boolean)) byDict = { first: words.slice(j), last: words.slice(0, j) };
  if (byDict) {
    const same = byDict.first.join(' ') === form.first.join(' ') && byDict.last.join(' ') === form.last.join(' ');
    return same ? form : { ...byDict, certain: false, emailMatch: false };
  }
  return form;
}

/** Divisione per forma: maiuscole, particelle, posizione. */
function splitByForm(words: string[]): NameSplit {
  // convenzione "ROSSI Mario": la parola tutta maiuscola è il cognome
  const isUpper = (w: string) => w.replace(/[^\p{L}]/gu, '').length > 1 && w === w.toUpperCase();
  const upper = words.map(isUpper);
  if (upper.some(Boolean) && !upper.every(Boolean)) {
    return {
      first: words.filter((_, i) => !upper[i]),
      last: words.filter((_, i) => upper[i]),
      certain: true,
      emailMatch: false,
    };
  }
  // 3) particelle: il cognome inizia dalla prima particella (non in prima posizione)
  const pIdx = words.findIndex((w, i) => i > 0 && i < words.length - 1 && PARTICLES.has(w.toLowerCase().replace(/’/g, "'")));
  if (pIdx > 0) return { first: words.slice(0, pIdx), last: words.slice(pIdx), certain: true, emailMatch: false };
  const dIdx = words.findIndex((w, i) => i > 0 && /^d['’]/i.test(w));
  if (dIdx > 0) return { first: words.slice(0, dIdx), last: words.slice(dIdx), certain: true, emailMatch: false };
  // 4) prima parola = nome, resto = cognome (incerto)
  return { first: words.slice(0, 1), last: words.slice(1), certain: false, emailMatch: false };
}

/* ------------------------------------------------------------------ */
/* Telefoni                                                            */
/* ------------------------------------------------------------------ */

function labelKind(label: string): PhoneHit['label'] {
  const l = label.toLowerCase().replace(/[.:\s]/g, '');
  if (/^(cell|cellulare|mob|mobile|m)/.test(l)) return 'mobile';
  if (/^(fax|f)$/.test(l)) return 'fax';
  if (/^(telex|tlx|tx)$/.test(l)) return 'telex';
  if (/^(tel|telefono|t|ph|phone|uff|ufficio|office|centralino)/.test(l)) return 'phone';
  return null;
}

function digitsOf(s: string): string {
  return s.replace(/\D/g, '');
}

function findPhones(seg: Seg): { hits: PhoneHit[]; rest: string } | null {
  const hits: PhoneHit[] = [];
  let rest = seg.text;
  let lastEnd = 0;
  const text = seg.text;
  PHONE_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  const removals: Array<[number, number]> = [];
  while ((m = PHONE_RE.exec(text))) {
    const raw = m[0].trim();
    const digits = digitsOf(raw);
    if (digits.length < 5 || digits.length > 16) continue;
    const before = text.slice(lastEnd, m.index);
    if (NOT_PHONE_LABEL.test(text.slice(0, m.index))) continue;
    // CAP + città (es. "20121 Milano") e ZIP+4 non sono telefoni
    if (/^\d{5}(?:-\d{4})?$/.test(raw)) continue;
    const lm = before.match(PHONE_LABEL_RE);
    // etichetta di un solo carattere ("M", "T", "F") solo se isolata
    let label: PhoneHit['label'] = null;
    let labelStart = m.index;
    if (lm) {
      const prevChar = before[before.length - lm[0].length - 1];
      if (lm[1]!.length > 1 || prevChar === undefined || /[\s,;|/(]/.test(prevChar)) {
        label = labelKind(lm[1]!);
        labelStart = m.index - lm[0].length;
      }
    }
    // meno di 7 cifre: telefono solo con etichetta telefonica esplicita (o telex)
    const explicit = label !== null && /^(tel|telefono|cell|cellulare|mob|mobile|ph|phone)/i.test(lm![1]!);
    if (label !== 'telex' && digits.length < 7 && !(explicit && digits.length >= 6)) continue;
    // numeri multipli separati da " - " o " / " nello stesso match
    const pieces = digits.length > 13 && /\s[-/–]\s|\s{2,}/.test(raw) ? raw.split(/\s[-/–]\s|\s{2,}/) : [raw];
    for (const p of pieces) {
      if (digitsOf(p).length >= (label === 'telex' ? 5 : 6)) hits.push({ raw: p.trim(), label, origin: seg.origin, index: seg.index });
    }
    removals.push([labelStart, m.index + m[0].length]);
    lastEnd = m.index + m[0].length;
  }
  if (hits.length === 0) return null;
  for (const [s, e] of removals.reverse()) rest = rest.slice(0, s) + ' ' + rest.slice(e);
  return { hits, rest: residual(rest) };
}

interface ParsedPhone {
  value: string;
  valid: boolean;
  type: string | undefined;
}

/**
 * Prima regione IT; poi la regione dedotta dal biglietto; senza paese, un numero a 10 cifre in formato
 * NANP è trattato come US (incerto). Un numero non valido ma di lunghezza plausibile per la regione dedotta
 * viene salvato in E.164, incerto.
 */
export function parsePhone(raw: string, region: CountryCode | null = null): ParsedPhone {
  let cleaned = raw.replace(/\(0\)/g, '').replace(/[^\d+]/g, '');
  if (cleaned.startsWith('00')) cleaned = '+' + cleaned.slice(2);
  const pn = parsePhoneNumberFromString(cleaned, 'IT');
  if (pn && pn.isValid()) return { value: pn.number, valid: true, type: pn.getType() };
  let r: CountryCode | null = region && region !== 'IT' ? region : null;
  let guessed = false;
  if (!r && !region && !cleaned.startsWith('+') && /^[2-9]\d{2}[2-9]\d{6}$/.test(cleaned)) {
    r = 'US';
    guessed = true;
  }
  if (r) {
    const p2 = parsePhoneNumberFromString(cleaned, r);
    if (p2 && p2.isValid()) return { value: p2.number, valid: !guessed, type: p2.getType() };
    if (p2 && p2.isPossible()) return { value: p2.number, valid: false, type: undefined };
  }
  return { value: raw.trim(), valid: false, type: undefined };
}

/** Regione del biglietto dall'indirizzo: sigla di stato USA ("N.Y.", ", NY 10001"), "USA" o nome di paese. */
function detectRegion(texts: string[]): CountryCode | null {
  for (const t of texts) {
    for (const m of t.matchAll(/(?<![\p{L}.])((?:\p{Lu}\.){2})(?=[\s,]|$)/gu)) {
      if (US_STATES.has(m[1]!.replace(/\./g, ''))) return 'US';
    }
    const us = /,\s*([A-Z]{2})\s+\d{5}(?:-\d{4})?(?!\d)/.exec(t);
    if (us && US_STATES.has(us[1]!)) return 'US';
    const c = findCountry(t);
    if (c) {
      const r = COUNTRY_REGION[normalizeText(c.country)];
      if (r) return r;
    }
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Indirizzo                                                           */
/* ------------------------------------------------------------------ */

interface AddressParts {
  street?: string;
  postalCode?: string;
  city?: string;
  province?: string;
  country?: string;
  uncertain: boolean;
  /** Incertezza per singolo campo (prevale su uncertain). */
  fieldUncertain?: Partial<Record<'street' | 'postalCode', boolean>>;
  /** Indirizzo in stile USA (lo ZIP può stare sulla riga successiva). */
  us?: boolean;
}

const US_SUFFIXES = ['street', 'st', 'avenue', 'ave', 'place', 'pl', 'road', 'rd', 'boulevard', 'blvd', 'lane', 'ln', 'drive', 'dr', 'way', 'square', 'sq', 'plaza', 'court', 'ct'];
const US_SUFFIX_FULL = ['street', 'avenue', 'place', 'road', 'boulevard', 'lane', 'drive', 'square', 'plaza', 'court'];
const US_CITY_STATE = /^(\p{L}[\p{L} .'-]*?),?\s+((?:\p{Lu}\.\s?){2}|\p{Lu}{2})(?:,?\s+(\d{5,6}(?:-\d{4})?))?$/u;

/**
 * Indirizzo USA/UK: "<numero> <via> <suffisso>[, ]<Città>, <STATO> <ZIP>", solo via, oppure "Città, STATO [ZIP]".
 * Suffisso a distanza di Levenshtein 1 accettato (via incerta); ZIP di 6 cifre tenuto com'è, incerto.
 */
export function parseUsAddress(text: string): AddressParts | null {
  const toks = text.split(/\s+/).filter(Boolean);
  let street: string | undefined;
  let fuzzy = false;
  let rest = text;
  if (/^\d+[A-Za-z]?$/.test(toks[0] ?? '')) {
    const norm = (w: string) => w.toLowerCase().replace(/[.,]+$/, '');
    let idx = -1;
    for (let i = 2; i < Math.min(toks.length, 8) && idx < 0; i++) if (US_SUFFIXES.includes(norm(toks[i]!))) idx = i;
    let canonical = '';
    if (idx < 0) {
      for (let i = 2; i < Math.min(toks.length, 8) && idx < 0; i++) {
        const w = norm(toks[i]!);
        const s = w.length >= 4 ? US_SUFFIX_FULL.find((x) => levenshtein(w, x) === 1) : undefined;
        if (s) {
          idx = i;
          canonical = s.charAt(0).toUpperCase() + s.slice(1);
        }
      }
      fuzzy = idx >= 0;
    }
    if (idx < 0) return null;
    const words = toks.slice(0, idx + 1);
    if (canonical) words[idx] = canonical;
    street = words.join(' ').replace(/,$/, '');
    rest = toks.slice(idx + 1).join(' ').replace(/^,\s*/, '');
    if (!rest) return fuzzy ? { street, uncertain: true, us: true } : null;
  } else if (!text.includes(',')) return null;
  const m = US_CITY_STATE.exec(rest.replace(/,\s*$/, ''));
  if (!m) return null;
  const state = m[2]!.replace(/[.\s]/g, '');
  if (!US_STATES.has(state)) return null;
  const zip = m[3];
  const city = titleCaseCity(m[1]!.trim());
  return {
    street,
    city,
    province: state,
    postalCode: zip,
    uncertain: !street,
    fieldUncertain: { street: fuzzy, postalCode: zip ? /^\d{6}$/.test(zip) : undefined },
    us: true,
  };
}

function findCountry(text: string): { country: string; rest: string } | null {
  const parts = text.split(/\s*[-–,/]\s*|\s+(?=\()/);
  for (const p of parts) {
    const key = normalizeText(p.replace(/[()]/g, ''));
    if (COUNTRIES[key]) {
      const rest = cleanLine(text.replace(p, ' ').replace(/[,–-]\s*$/, ''));
      return { country: COUNTRIES[key]!, rest };
    }
  }
  return null;
}

/** Come parseCapCityStrict, ignorando fino a 2 token spuri finali ("27100 Pavia (PV) i"). */
function parseCapCity(text: string): AddressParts | null {
  let t = text;
  for (let k = 0; k <= 2; k++) {
    const r = parseCapCityStrict(t);
    if (r) return r;
    const m = t.match(/^(.*\S)\s+(\S+)$/);
    if (!m || !/^\d{5}/.test(t) || (m[2]!.replace(/[^\p{L}\p{N}]/gu, '').length > 2 && /\p{L}{3}/u.test(m[2]!))) return null;
    t = m[1]!;
  }
  return null;
}

function parseCapCityStrict(text: string): AddressParts | null {
  // "20121 Milano (MI)", "I-20121 Milano MI", "20121 - Milano - MI"
  const m = text.match(/^(?:(?:I|IT)\s?-\s?)?(\d{5})\s*[-–]?\s*([\p{L}' .]+?)\s*(?:\(\s*([A-Za-z]{2})\s*\)|[-–]\s*([A-Z]{2})|\s([A-Z]{2}))?\s*$/u);
  if (m) {
    const prov = (m[3] ?? m[4] ?? m[5] ?? '').toUpperCase();
    const city = titleCaseCity(m[2]!.trim());
    if (!city) return null;
    if (prov) return { postalCode: m[1], city, province: prov, uncertain: !PROVINCES.has(prov) };
    return { postalCode: m[1], city, uncertain: true };
  }
  // USA: "New York, NY 10001"
  const us = text.match(/^([\p{L} .'-]+),\s*([A-Z]{2})\s+(\d{5}(?:-\d{4})?)$/u);
  if (us) return { city: us[1]!.trim(), province: us[2], postalCode: us[3], uncertain: true };
  // UK: "London EC1A 1BB"
  const uk = text.match(/^([\p{L} .'-]+?)\s+([A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2})$/u);
  if (uk) return { city: uk[1]!.trim(), postalCode: uk[2], uncertain: true };
  // Città seguita da CAP (es. "Paris 75001")
  return null;
}

function titleCaseCity(s: string): string {
  const t = s.replace(/\s+/g, ' ').trim();
  if (t !== t.toUpperCase()) return t;
  return t.split(' ').map(titleCase).join(' ');
}

function parseAddressSeg(text: string): AddressParts | null {
  let t = text.replace(/^(indirizzo|address|sede(?:\s+legale|\s+operativa)?|head\s*office|ufficio)\s*[.:]?\s*/i, '');
  const parts: AddressParts = { uncertain: false };
  const c = findCountry(t);
  if (c && c.rest !== t) {
    parts.country = c.country;
    t = c.rest;
  }
  const usAddr = parseUsAddress(t);
  if (usAddr) return { ...usAddr, country: parts.country };
  const capMatch = t.match(/(?:^|[\s,–-])((?:I|IT)\s?-\s?)?\d{5}\b/);
  if (capMatch && capMatch.index !== undefined) {
    const start = capMatch.index + (capMatch[0].match(/^[\s,–-]/) ? 1 : 0);
    const before = cleanLine(t.slice(0, start).replace(/[,\s–-]+$/, ''));
    const after = t.slice(start);
    const cc = parseCapCity(after);
    if (cc) {
      if (before) {
        if (STREET_IT.test(before) || (/\d/.test(before) && STREET_FOREIGN.test(before))) {
          parts.street = STREET_IT.test(before) ? trimStreet(before) : before;
          if (!STREET_IT.test(before)) cc.uncertain = true;
        } else if (/\d/.test(before)) {
          parts.street = before;
          cc.uncertain = true;
        } else if (before.replace(/[^\p{L}]/gu, '').length > 2) return null; // altrimenti rumore iniziale, ignorato
      }
      return { ...parts, ...cc, uncertain: parts.uncertain || cc.uncertain, country: parts.country };
    }
  }
  if (STREET_IT.test(t)) {
    // "Via Roma, 12" o "Via Roma 12 - 20121 Milano" già gestito sopra
    return { ...parts, street: trimStreet(cleanLine(t)), uncertain: !/\d/.test(t) };
  }
  if (/^\d+[a-z]?\s+\p{L}/u.test(t) && STREET_FOREIGN.test(t)) return { ...parts, street: t, uncertain: true };
  if (/\p{L}\s+\d+[a-z]?$/u.test(t) && STREET_FOREIGN.test(t)) return { ...parts, street: t, uncertain: true };
  const cc = parseCapCity(t);
  if (cc && (cc.province || /^(?:I|IT)?\s?-?\s?\d{5}/.test(t))) return { ...parts, ...cc, country: parts.country };
  if (cc && (cc.postalCode?.match(/[A-Z]/) || cc.province)) return { ...parts, ...cc, country: parts.country };
  return null;
}

/* ------------------------------------------------------------------ */
/* Funzione principale                                                 */
/* ------------------------------------------------------------------ */

export function extractContact(front: OcrSideResult | null, back: OcrSideResult | null): Extracted {
  const out = emptyExtracted();
  const notes: string[] = [];
  const { segs, noise } = collectSegments(front, back);

  const set = (key: FieldKey, value: string, source: string | null, uncertain = false) => {
    out[key] = { value, uncertain, source };
  };
  const addSeg = (text: string, like: Seg) => {
    if (hasMeaning(text) && text.length >= 2) segs.push({ ...like, text, used: false });
  };

  /* --- dati fiscali: etichetta e numero, anche su due righe --- */
  let notesUncertain = false;
  for (const seg of segs) {
    if (seg.used) continue;
    const fixed = fixFiscalOcr(seg.text);
    const label = findFiscalLabel(fixed);
    if (!label) continue;
    const after = fixed.slice(label.end);
    const num = FISCAL_NUMBER.exec(after);
    if (num) {
      seg.used = true;
      if (/^\d{11}$/.test(num[2]!) && !isValidPartitaIva(num[2]!)) {
        // controllo fallito: riga com'è, nelle Note, da verificare (mai telefono)
        notes.push(seg.text);
        notesUncertain = true;
        continue;
      }
      notes.push(`${FISCAL_LABEL[label.kind]}: ${num[1] ? 'IT' : ''}${num[2]!.toUpperCase()}`);
      const rest = residual(after.slice(num.index + num[0].length));
      // eventuale seconda etichetta sulla stessa riga ("P.IVA … C.F. …")
      if (findFiscalLabel(rest)) addSeg(rest, seg);
      continue;
    }
    // etichetta senza numero: il numero può stare sulla riga successiva
    const next = segs.find((x) => !x.used && x.index === seg.index + 1);
    const prefixIT = /(?<![A-Z])IT\s*$/i.test(after.trim()) || /^[\s.:]*IT[\s.:]*$/i.test(after);
    const nextText = next ? fixFiscalOcr(next.text) : '';
    if (next && /^(?:IT)?[\s.\d]{6,}$/i.test(nextText.trim())) {
      seg.used = true;
      next.used = true;
      const n = FISCAL_NUMBER.exec(nextText.replace(/[\s.]/g, ''));
      const it = prefixIT || Boolean(n?.[1]);
      if (!n || (/^\d{11}$/.test(n[2]!) && !isValidPartitaIva(n[2]!))) {
        notes.push(seg.text, next.text);
        notesUncertain = true;
        continue;
      }
      notes.push(`${FISCAL_LABEL[label.kind]}: ${it ? 'IT' : ''}${n[2]!}`);
      continue;
    }
    if (/\d{6,}/.test(after.replace(/[\s.]/g, ''))) {
      // numero non nel formato atteso: riga com'è, nelle Note, da verificare (mai telefono)
      seg.used = true;
      notes.push(seg.text);
      notesUncertain = true;
    }
  }
  // numero con prefisso IT o 11 cifre con controllo P.IVA valido e senza etichetta telefonica
  for (const seg of segs) {
    if (seg.used) continue;
    const it = /(?<![A-Z0-9])IT\s?(\d{11})(?!\d)/i.exec(seg.text);
    const plain = /(?<![\d+])(\d{11})(?!\d)/.exec(seg.text);
    const plainOk = plain && isValidPartitaIva(plain[1]!) && !PHONE_LABEL_RE.test(seg.text.slice(0, plain.index).trim()) && !/^0{2}|^\+/.test(plain[1]!);
    const m = it ?? (plainOk ? plain : null);
    if (!m) continue;
    seg.used = true;
    notes.push(`P.IVA: ${it ? 'IT' : ''}${m[1]}`);
    addSeg(residual(seg.text.slice(0, m.index) + ' ' + seg.text.slice(m.index + m[0].length)), seg);
  }

  /* --- email (le PEC vanno nelle Note, mai come email principale) --- */
  const emails: Array<{ value: string; origin: string }> = [];
  const pecs: string[] = [];
  for (const seg of [...segs]) {
    if (seg.used) continue;
    const fixed = fixEmailSpacing(seg.text);
    const found = fixed.match(EMAIL_RE);
    if (!found) continue;
    seg.used = true;
    const pecLabel = /(?<![\p{L}])pec(?![\p{L}])/iu.test(fixed.replace(EMAIL_RE, ' '));
    for (const e of found) {
      const value = e.toLowerCase();
      const domain = value.split('@')[1] ?? '';
      if (pecLabel || /(^|\.)pec\.|legalmail/.test(domain)) pecs.push(value);
      else emails.push({ value, origin: seg.origin });
    }
    let rest = fixed;
    for (const e of found) rest = rest.replace(e, ' ');
    addSeg(residual(rest), seg);
  }
  if (emails[0]) set('email', emails[0].value, emails[0].origin);
  for (const e of emails.slice(1)) notes.push(`Email: ${e.value}`);
  for (const p of pecs) notes.push(`PEC: ${p}`);

  /* --- sito --- */
  const sites: Array<{ value: string; origin: string }> = [];
  for (const seg of [...segs]) {
    if (seg.used) continue;
    URL_RE.lastIndex = 0;
    const found: string[] = [];
    let m: RegExpExecArray | null;
    while ((m = URL_RE.exec(seg.text))) {
      const full = m[0];
      const tld = (m[1] ?? '').toLowerCase();
      const explicit = /^(https?:\/\/|www\.)/i.test(full);
      const prev = seg.text[m.index - 1];
      if (prev && /[@\w.]/.test(prev)) continue;
      if (!explicit && !TLDS.has(tld)) continue;
      if (!explicit && /^\p{Lu}/u.test(full) && full.split('.').length === 2 && full.length < 6) continue;
      // escludi forme giuridiche e abbreviazioni ("S.r.l.", "P.za")
      if (!explicit && /^[a-z]\.[a-z]/i.test(full)) continue;
      found.push(full.replace(/[.,;]+$/, ''));
    }
    if (found.length === 0) continue;
    seg.used = true;
    for (const f of found) sites.push({ value: f, origin: seg.origin });
    let rest = seg.text;
    for (const f of found) rest = rest.replace(f, ' ');
    addSeg(residual(rest), seg);
  }
  if (sites[0]) set('website', sites[0].value, sites[0].origin);
  for (const s of sites.slice(1)) notes.push(`Web: ${s.value}`);

  /* --- righe da note (P.IVA, social...) prima dei telefoni --- */
  for (const seg of segs) {
    if (!seg.used && NOTE_RE.test(seg.text)) {
      seg.used = true;
      notes.push(seg.text);
    }
  }

  /* --- telefoni --- */
  const cardRegion = detectRegion(segs.map((s) => s.text));
  const hits: PhoneHit[] = [];
  for (const seg of [...segs]) {
    if (seg.used) continue;
    // riga indirizzo con CAP: non cercare telefoni
    if (STREET_IT.test(seg.text) && !/(tel|cell|fax|ph|mob)/i.test(seg.text)) continue;
    const r = findPhones(seg);
    if (!r) continue;
    seg.used = true;
    hits.push(...r.hits);
    addSeg(r.rest, seg);
  }
  const phoneNotes: string[] = [];
  const assign = (hit: PhoneHit, target: 'phone' | 'mobile', forceUncertain: boolean) => {
    const p = parsePhone(hit.raw, cardRegion);
    if (!out[target].value) {
      set(target, p.value, hit.origin, forceUncertain || !p.valid);
      return true;
    }
    phoneNotes.push(`${target === 'mobile' ? 'Cellulare' : 'Tel'}: ${p.value}`);
    return false;
  };
  for (const h of hits) {
    if (h.label === 'fax') phoneNotes.push(`Fax: ${parsePhone(h.raw, cardRegion).value}`);
    else if (h.label === 'telex') phoneNotes.push(`Telex: ${h.raw}`);
    else if (h.label === 'mobile') assign(h, 'mobile', false);
    else if (h.label === 'phone') assign(h, 'phone', false);
  }
  for (const h of hits) {
    if (h.label !== null) continue;
    const p = parsePhone(h.raw, cardRegion);
    if (p.valid && p.type === 'MOBILE') assign(h, 'mobile', false);
    else if (p.valid && (p.type === 'FIXED_LINE' || p.type === 'FIXED_LINE_OR_MOBILE')) assign(h, 'phone', false);
    else assign(h, 'phone', true);
  }

  /* --- indirizzo --- */
  let addressDone = false;
  let addressLines = 0;
  for (const seg of segs) {
    if (seg.used) continue;
    const a = parseAddressSeg(seg.text);
    if (!a) {
      // paese su riga a sé
      const ckey = normalizeText(seg.text.replace(/[()]/g, ''));
      if (COUNTRIES[ckey] && !out.country.value) {
        seg.used = true;
        set('country', COUNTRIES[ckey]!, seg.origin);
      }
      continue;
    }
    const isNewAddress = (a.street && out.street.value) || (a.postalCode && out.postalCode.value);
    if (addressDone || isNewAddress) {
      seg.used = true;
      notes.push(seg.text);
      continue;
    }
    seg.used = true;
    addressLines += 1;
    if (a.street) set('street', a.street, seg.origin, a.fieldUncertain?.street ?? a.uncertain);
    if (a.postalCode) set('postalCode', a.postalCode, seg.origin, a.fieldUncertain?.postalCode ?? a.uncertain);
    if (a.city) set('city', a.city, seg.origin, a.uncertain);
    if (a.province) set('province', a.province, seg.origin, a.uncertain);
    if (a.country) set('country', a.country, seg.origin);
    if (a.us && a.province && !out.postalCode.value) {
      // ZIP sulla riga successiva
      const zipSeg = segs.find((x) => !x.used && x.index === seg.index + 1 && /^\d{5}(?:-\d{4})?$|^\d{6}$/.test(x.text));
      if (zipSeg) {
        zipSeg.used = true;
        set('postalCode', zipSeg.text, zipSeg.origin, /^\d{6}$/.test(zipSeg.text));
      }
    }
    if (out.street.value && out.postalCode.value) addressDone = true;
    if (addressLines >= 3) addressDone = true;
  }

  /* --- ragione sociale "di <Nome> <Cognome> & C. sas" --- */
  let ragione: { text: string; first: string; last: string; origin: string } | null = null;
  for (const seg of segs) {
    if (seg.used) continue;
    const m = RAGIONE_SOCIALE.exec(seg.text);
    if (!m) continue;
    seg.used = true;
    const words = m[1]!.split(/\s+/);
    ragione = { text: m[0].trim(), first: titleCase(words[0]!), last: words.slice(1).map(titleCase).join(' '), origin: seg.origin };
    break;
  }

  /* --- azienda, persona, ruolo --- */
  const emailLocal = out.email.value ? out.email.value.split('@')[0]! : null;
  const domains = new Set<string>();
  /** Etichette con trattini, per chiave: per il formato dell'azienda. */
  const rawLabels = new Map<string, string>();
  const emailHost = out.email.value.split('@')[1] ?? '';
  const siteHost = out.website.value.replace(/^https?:\/\//i, '').split('/')[0] ?? '';
  for (const v of [emailHost, siteHost]) {
    const d = domainLabel(v);
    if (d.length >= 3 && !GENERIC_DOMAINS.has(d) && !PEC_DOMAIN.test(v)) {
      domains.add(d);
      if (!rawLabels.has(d)) rawLabels.set(d, domainRawLabel(v));
    }
  }
  // una riga che inizia con "di " non è mai l'azienda da sola
  const free = () => segs.filter((s) => !s.used);
  const freeCompany = () => free().filter((s) => !/^di\s/i.test(s.text));
  const matchesDomain = (text: string) => {
    const k = alnumKey(text);
    if (k.length < 3) return false;
    for (const d of domains) {
      if (k.includes(d) || (k.length >= 4 && d.includes(k))) return true;
    }
    return false;
  };

  // persona
  const tokens = emailLocal ? emailTokens(emailLocal) : [];
  const personCands = free().filter((s) => isPersonShaped(s.text));
  const roleSegs = free().filter((s) => ROLE_RE.test(s.text) && !/@|\d{4,}/.test(s.text) && s.text.split(' ').length <= 8);
  const hOverlap = (a: Seg, b: Seg) => {
    if (!a.bbox || !b.bbox) return true;
    const ov = Math.min(a.bbox.x1, b.bbox.x1) - Math.max(a.bbox.x0, b.bbox.x0);
    return ov >= 0.5 * Math.min(a.bbox.x1 - a.bbox.x0, b.bbox.x1 - b.bbox.x0);
  };
  const nearRole = (c: Seg) => roleSegs.some((r) => r !== c && Math.abs(r.index - c.index) === 1 && hOverlap(r, c));
  const maxHeight = Math.max(0, ...personCands.map((c) => c.height));
  const tallest = maxHeight > 0 && personCands.filter((c) => c.height === maxHeight).length === 1;
  let person: Seg | null = null;
  let personScore = -Infinity;
  for (const c of personCands) {
    // email > dizionario dei nomi > vicinanza al ruolo > altezza del testo
    const sc =
      emailScore(c.text, tokens) * 10 +
      (hasFirstName(c.text) ? 5 : 0) +
      (nearRole(c) ? 2 : 0) +
      (tallest && c.height === maxHeight ? 1 : 0) +
      (matchesDomain(c.text) ? -3 : 0);
    if (sc > personScore) {
      person = c;
      personScore = sc;
    }
  }
  if (person && matchesDomain(person.text) && emailScore(person.text, tokens) === 0 && personCands.length === 1) {
    // es. "Rossi Impianti" con dominio rossiimpianti.it: è l'azienda
    person = null;
  }
  if (person) {
    person.used = true;
    const split = splitName(person.text, emailLocal);
    const multipleCandidates = personCands.length > 1 && !split.emailMatch;
    const unc = !split.certain || multipleCandidates;
    set('firstName', split.first.map(titleCase).join(' '), person.origin, unc);
    set('lastName', split.last.map(titleCase).join(' '), person.origin, unc);
  } else if (ragione) {
    set('firstName', ragione.first, ragione.origin, true);
    set('lastName', ragione.last, ragione.origin, true);
  }

  // azienda
  const legal = freeCompany().filter((s) => LEGAL_FORM.test(s.text));
  let company: Seg | null = legal.find((s) => matchesDomain(s.text)) ?? legal[0] ?? null;
  let companyUncertain = false;
  let companyFromDomain = '';
  if (!company) company = freeCompany().find((s) => matchesDomain(s.text) && !/\d/.test(s.text) && !ROLE_RE.test(s.text)) ?? null;
  if (!company) {
    // insegna da logo: dominio confermato da frammenti OCR (anche righe di rumore), mai dal solo dominio
    for (const d of domains) {
      const segHits = freeCompany().filter((s) => !/\d|@/.test(s.text) && confirmsDomain(s.text, d));
      const noiseHits = noise.filter((n) => confirmsDomain(n.text, d));
      if (segHits.length + noiseHits.length === 0) continue;
      for (const h of segHits) h.used = true; // le righe di conferma non vanno nelle Note
      companyFromDomain = companyFromLabel(rawLabels.get(d) ?? d);
      set('company', companyFromDomain, (segHits[0] ?? noiseHits[0])!.text, true);
      break;
    }
  }
  let ampCompany = false;
  if (!company && !companyFromDomain) {
    // "Rossi & Bianchi", "Smith and Jones"; riga che termina con "&"/"and" unita al segmento successivo
    const CAP = "\\p{Lu}[\\p{L}'’.-]*";
    const ampMid = new RegExp(`^${CAP}(?:\\s+${CAP})*\\s+(?:&|[aA][nN][dD]|[eE])\\s+${CAP}(?:\\s+${CAP})*$`, 'u');
    const ampEnd = new RegExp(`^${CAP}(?:\\s+${CAP})*\\s*(?:&|[aA][nN][dD])$`, 'u');
    const cand = freeCompany()
      .filter((s) => !/\d/.test(s.text) && !ROLE_RE.test(s.text) && (ampMid.test(s.text) || ampEnd.test(s.text)))
      .sort((a, b) => a.index - b.index)[0];
    if (cand) {
      cand.used = true;
      ampCompany = true;
      let text = cand.text;
      let uncertain = false;
      let lastIndex = cand.index;
      if (ampEnd.test(text)) {
        const sameLine = (s: Seg) =>
          Boolean(s.bbox && cand.bbox && s.bbox.x0 >= cand.bbox.x1 - 2 && Math.min(s.bbox.y1, cand.bbox.y1) - Math.max(s.bbox.y0, cand.bbox.y0) > 0);
        const next = freeCompany().find(
          (s) =>
            !/\d|@/.test(s.text) &&
            !ROLE_RE.test(s.text) &&
            !s.text.split(' ').some((w) => CONJUNCTIONS.has(wordKey(w))) &&
            (sameLine(s) || (s.index === cand.index + 1 && s.text.split(' ').length <= 3 && s.text.split(' ').every((w) => /^\p{Lu}/u.test(w)))),
        );
        if (next) {
          next.used = true;
          text = `${text} ${next.text}`;
          lastIndex = Math.max(lastIndex, next.index);
        } else uncertain = true; // parte mancante: non inventarla
      }
      // maiuscoletto: "Pierce & PIERCE" → "Pierce & Pierce" (solo se la stessa parola compare anche in forma normale)
      const plainWords = new Set(text.split(' ').filter((w) => w !== w.toUpperCase()).map((w) => w.toLowerCase()));
      text = text.split(' ').map((w) => (w.length > 1 && w === w.toUpperCase() && plainWords.has(w.toLowerCase()) ? capitalizeWord(w) : w)).join(' ');
      set('company', text, cand.origin, uncertain);
      // riga descrittiva subito sotto (es. "Mergers and Acquisitions"): nelle Note, in Title Case
      const desc = freeCompany().find((s) => s.index === lastIndex + 1 && !/\d|@/.test(s.text) && s.text.split(' ').some((w) => COMPANY_WORDS.has(wordKey(w))) && !hasFirstName(s.text));
      if (desc) {
        desc.used = true;
        notes.push(phraseCase(desc.text));
      }
    }
  }
  if (!company && !companyFromDomain && !ampCompany) {
    // segnale debole: testo nettamente più alto della mediana
    const cands = freeCompany().filter((s) => s.height > 0 && !/\d|@/.test(s.text) && !ROLE_RE.test(s.text) && s.text.length >= 3);
    const heights = segs.filter((s) => s.height > 0).map((s) => s.height).sort((a, b) => a - b);
    const median = heights[Math.floor(heights.length / 2)] ?? 0;
    const best = cands.sort((a, b) => b.height - a.height)[0];
    if (best && median > 0 && best.height >= median * 1.3) {
      company = best;
      companyUncertain = true;
    }
  }
  if (company) {
    company.used = true;
    set('company', company.text, company.origin, companyUncertain);
  }
  if (!out.company.value) {
    // ultima risorsa (richiesta dell'utente): etichetta del dominio del sito, poi dell'email; sempre da verificare
    for (const [host, origin] of [
      [siteHost, out.website.source],
      [emailHost, out.email.source],
    ] as const) {
      const d = domainLabel(host);
      if (d.length < 3 || GENERIC_DOMAINS.has(d) || PEC_DOMAIN.test(host)) continue;
      set('company', companyFromLabel(domainRawLabel(host)), origin, true);
      break;
    }
  }

  // ruolo: la riga con parola chiave più vicina al nome
  const roles = free().filter((s) => ROLE_RE.test(s.text) && !/@|\d{4,}/.test(s.text) && s.text.split(' ').length <= 8);
  if (roles.length > 0) {
    const ref = person?.index ?? company?.index ?? 0;
    roles.sort((a, b) => Math.abs(a.index - ref) - Math.abs(b.index - ref));
    const role = roles[0]!;
    role.used = true;
    set('title', role.text, role.origin);
  }

  if (ragione) notes.unshift(`Ragione sociale: ${out.company.value ? `${out.company.value} ` : ''}${ragione.text}`);

  /* --- note: righe significative non classificate --- */
  for (const s of segs) {
    if (s.used) continue;
    if (!hasMeaning(s.text) || s.text.replace(/[^\p{L}\p{N}]/gu, '').length < 3) continue;
    notes.push(s.text);
    s.used = true;
  }
  for (const key of ['firstName', 'lastName', 'title', 'street', 'city'] as const) {
    if (out[key].value) out[key].value = normalizeCaps(out[key].value, key);
  }
  const allNotes = [...phoneNotes, ...notes];
  if (allNotes.length > 0) set('notes', allNotes.join('\n'), null, notesUncertain);
  return out;
}

/* ------------------------------------------------------------------ */
/* Maiuscoletto                                                        */
/* ------------------------------------------------------------------ */

const TITLE_ACRONYMS = new Set(['CEO', 'CTO', 'CFO', 'COO', 'CMO', 'CIO', 'CSO', 'CPO', 'VP', 'SVP', 'EVP', 'HR', 'IT', 'ICT', 'PR', 'QA', 'RD', 'UX', 'UI', 'GM', 'MD']);
const ROMAN = /^M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})$/;
const NAME_PREFIX_CAPS = /^(?:Mc|Mac|O['’]|D['’]|De|Di|Da|Del|Della|La|Le|Lo|Van|Von|Fitz)\p{Lu}\p{Ll}+$/u;

function capitalizeWord(w: string): string {
  return w.toLowerCase().replace(/(^|['’\-])(\p{L})/gu, (_m, p: string, c: string) => p + c.toUpperCase());
}

/**
 * Parole tutte maiuscole o con maiuscole anomale ("ExcHANGE", "PrAce") in Title Case.
 * Eccezioni: sigle puntate, numeri romani nella via, sigle di stato/provincia, acronimi nel ruolo.
 */
export function normalizeCaps(text: string, key: 'firstName' | 'lastName' | 'title' | 'street' | 'city'): string {
  const hasLower = /\p{Ll}/u.test(text);
  return text
    .split(' ')
    .map((w) => {
      const letters = w.replace(/[^\p{L}]/gu, '');
      if (letters.length < 2 || /[\d@/]/.test(w) || /^(?:\p{Lu}\.)+$/u.test(w)) return w;
      if (w === w.toUpperCase()) {
        if (key === 'title' && (TITLE_ACRONYMS.has(letters) || (hasLower && letters.length <= 4))) return w;
        if (key === 'street' && ROMAN.test(letters)) return w;
        if ((key === 'street' || key === 'city') && letters.length === 2 && (US_STATES.has(letters) || PROVINCES.has(letters))) return w;
        return capitalizeWord(w);
      }
      if (/\p{Ll}\p{Lu}/u.test(w) && !NAME_PREFIX_CAPS.test(w)) return capitalizeWord(w);
      return w;
    })
    .join(' ');
}

const SMALL_WORDS = new Set(['and', 'e', 'ed', 'of', 'for', 'the', 'di', 'del', 'della', 'dei', 'da', 'und', 'et', 'de']);

/** Frase in Title Case con congiunzioni e preposizioni minuscole ("MERGERS AND ACQUISITIONS" → "Mergers and Acquisitions"). */
export function phraseCase(text: string): string {
  return text
    .split(' ')
    .map((w, i) => {
      if (i > 0 && SMALL_WORDS.has(w.toLowerCase())) return w.toLowerCase();
      return w === w.toUpperCase() || /\p{Ll}\p{Lu}/u.test(w) ? capitalizeWord(w) : w;
    })
    .join(' ');
}
