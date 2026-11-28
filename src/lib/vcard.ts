import type { ContactData } from './types';

const CRLF = '\r\n';
const encoder = new TextEncoder();

/** Escape dei valori di testo vCard 3.0: \ , ; e a capo. */
export function escapeValue(v: string): string {
  return v.replace(/\\/g, '\\\\').replace(/,/g, '\\,').replace(/;/g, '\\;').replace(/\r\n|\r|\n/g, '\\n');
}

/**
 * Ripiega una riga a 75 ottetti (UTF-8) senza spezzare i caratteri multibyte.
 * Le righe di continuazione iniziano con uno spazio (che conta nei 75 ottetti).
 */
export function foldLine(line: string): string {
  const out: string[] = [];
  let current = '';
  let bytes = 0;
  let limit = 75;
  for (const ch of line) {
    // iterazione per code point: emoji e accenti restano interi
    const len = encoder.encode(ch).length;
    if (bytes + len > limit) {
      out.push(current);
      current = ' ';
      bytes = 1;
      limit = 75;
    }
    current += ch;
    bytes += len;
  }
  out.push(current);
  return out.join(CRLF);
}

export function fullName(c: ContactData): string {
  const person = [c.firstName.trim(), c.lastName.trim()].filter(Boolean).join(' ');
  return person || c.company.trim();
}

export function canExport(c: ContactData): boolean {
  return Boolean(c.firstName.trim() || c.lastName.trim() || c.company.trim());
}

export function buildVCard(c: ContactData): string {
  const t = (s: string) => s.trim();
  const lines: string[] = ['BEGIN:VCARD', 'VERSION:3.0'];
  const hasPerson = Boolean(t(c.firstName) || t(c.lastName));
  lines.push(`N:${escapeValue(t(c.lastName))};${escapeValue(t(c.firstName))};;;`);
  lines.push(`FN:${escapeValue(fullName(c))}`);
  if (t(c.company)) lines.push(`ORG:${escapeValue(t(c.company))}`);
  if (t(c.title)) lines.push(`TITLE:${escapeValue(t(c.title))}`);
  if (t(c.mobile)) lines.push(`TEL;TYPE=CELL,VOICE:${escapeValue(t(c.mobile))}`);
  if (t(c.phone)) lines.push(`TEL;TYPE=WORK,VOICE:${escapeValue(t(c.phone))}`);
  if (t(c.email)) lines.push(`EMAIL;TYPE=INTERNET,WORK:${escapeValue(t(c.email))}`);
  if (t(c.website)) lines.push(`URL:${escapeValue(t(c.website))}`);
  const adr = [t(c.street), t(c.city), t(c.province), t(c.postalCode), t(c.country)];
  if (adr.some(Boolean)) lines.push(`ADR;TYPE=WORK:;;${adr.map(escapeValue).join(';')}`);
  if (t(c.notes)) lines.push(`NOTE:${escapeValue(t(c.notes))}`);
  if (!hasPerson && t(c.company)) lines.push('X-ABShowAs:COMPANY');
  lines.push('END:VCARD');
  return lines.map(foldLine).join(CRLF) + CRLF;
}

/** Nome file "Nome Cognome.vcf" con caratteri non ammessi rimossi. */
export function vcardFileName(c: ContactData): string {
  const base = fullName(c)
    .normalize('NFC')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 80);
  return `${base || 'Contatto'}.vcf`;
}

export function buildVCardFile(c: ContactData): File {
  // TextEncoder produce UTF-8 senza BOM
  return new File([encoder.encode(buildVCard(c))], vcardFileName(c), { type: 'text/vcard' });
}

/* ---------- parsing (usato dai test per la verifica di ritorno) ---------- */

export interface ParsedProp {
  name: string;
  params: string[];
  value: string;
}

export function unescapeValue(v: string): string {
  return v.replace(/\\([\\,;nN])/g, (_m, c: string) => (c === 'n' || c === 'N' ? '\n' : c));
}

/** Divide un valore strutturato su ";" non preceduti da "\". */
export function splitStructured(v: string): string[] {
  const parts: string[] = [];
  let cur = '';
  for (let i = 0; i < v.length; i++) {
    const ch = v[i]!;
    if (ch === '\\' && i + 1 < v.length) {
      cur += ch + v[i + 1];
      i++;
    } else if (ch === ';') {
      parts.push(unescapeValue(cur));
      cur = '';
    } else cur += ch;
  }
  parts.push(unescapeValue(cur));
  return parts;
}

export function parseVCard(text: string): ParsedProp[] {
  const unfolded = text.replace(/\r\n[ \t]/g, '');
  return unfolded
    .split('\r\n')
    .filter(Boolean)
    .map((line) => {
      const idx = line.indexOf(':');
      const head = line.slice(0, idx);
      const [name, ...params] = head.split(';');
      return { name: name!.toUpperCase(), params, value: line.slice(idx + 1) };
    });
}
