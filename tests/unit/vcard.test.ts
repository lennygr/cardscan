import { describe, expect, it } from 'vitest';
import { buildVCard, buildVCardFile, canExport, escapeValue, foldLine, parseVCard, splitStructured, unescapeValue, vcardFileName } from '../../src/lib/vcard';
import { emptyContact, type ContactData } from '../../src/lib/types';

const contact = (p: Partial<ContactData>): ContactData => ({ ...emptyContact(), ...p });
const enc = new TextEncoder();

describe('vCard 3.0', () => {
  const full = contact({
    firstName: 'Niccolò',
    lastName: 'Dell’Acqua',
    company: 'Acme; Impianti, S.r.l.',
    title: 'Responsabile',
    mobile: '+393331234567',
    phone: '+390287654321',
    email: 'niccolo@acme.it',
    website: 'www.acme.it',
    street: 'Via Verdi, 12',
    postalCode: '20121',
    city: 'Milano',
    province: 'MI',
    country: 'Italia',
    notes: 'Fax: +390287654322\nP.IVA 0123\\test',
  });

  it('struttura e ordine delle proprietà', () => {
    const v = buildVCard(full);
    const props = parseVCard(v).map((p) => p.name);
    expect(props[0]).toBe('BEGIN');
    expect(props[1]).toBe('VERSION');
    expect(props).toEqual(['BEGIN', 'VERSION', 'N', 'FN', 'ORG', 'TITLE', 'TEL', 'TEL', 'EMAIL', 'URL', 'ADR', 'NOTE', 'END']);
    expect(v).toContain('VERSION:3.0\r\n');
    expect(v).toContain('TEL;TYPE=CELL,VOICE:+393331234567');
    expect(v).toContain('TEL;TYPE=WORK,VOICE:+390287654321');
    expect(v).toContain('EMAIL;TYPE=INTERNET,WORK:niccolo@acme.it');
    expect(v).toContain('ADR;TYPE=WORK:;;Via Verdi\\, 12;Milano;MI;20121;Italia');
    expect(v).not.toContain('X-ABShowAs');
  });

  it('CRLF ovunque, nessun LF isolato, termina con CRLF, nessun BOM', async () => {
    const v = buildVCard(full);
    expect(v.endsWith('END:VCARD\r\n')).toBe(true);
    expect(/(^|[^\r])\n/.test(v)).toBe(false);
    const file = buildVCardFile(full);
    const bytes = new Uint8Array(await file.arrayBuffer());
    expect([bytes[0], bytes[1], bytes[2]]).not.toEqual([0xef, 0xbb, 0xbf]);
    expect(file.type).toBe('text/vcard');
    expect(file.name).toBe('Niccolò Dell’Acqua.vcf');
  });

  it('escape di \\ , ; e a capo, con parsing di ritorno', () => {
    expect(escapeValue('a\\b,c;d\ne')).toBe('a\\\\b\\,c\\;d\\ne');
    expect(unescapeValue(escapeValue('a\\b,c;d\ne'))).toBe('a\\b,c;d\ne');
    const props = parseVCard(buildVCard(full));
    const get = (n: string) => props.find((p) => p.name === n)!;
    expect(unescapeValue(get('ORG').value)).toBe('Acme; Impianti, S.r.l.');
    expect(unescapeValue(get('NOTE').value)).toBe('Fax: +390287654322\nP.IVA 0123\\test');
    expect(splitStructured(get('N').value)).toEqual(['Dell’Acqua', 'Niccolò', '', '', '']);
    expect(splitStructured(get('ADR').value)).toEqual(['', '', 'Via Verdi, 12', 'Milano', 'MI', '20121', 'Italia']);
    expect(unescapeValue(get('FN').value)).toBe('Niccolò Dell’Acqua');
  });

  it('ripiegamento a 75 ottetti senza spezzare UTF-8 (accenti ed emoji)', () => {
    const long = 'àèìòù😀'.repeat(30);
    const v = buildVCard(contact({ firstName: 'Zoë', notes: long }));
    for (const line of v.split('\r\n')) {
      expect(enc.encode(line).length).toBeLessThanOrEqual(75);
      // nessun carattere sostitutivo: la riga è UTF-8 valido da sola
      expect(new TextDecoder('utf-8', { fatal: true }).decode(enc.encode(line))).toBe(line);
    }
    const note = parseVCard(v).find((p) => p.name === 'NOTE')!;
    expect(unescapeValue(note.value)).toBe(long);
    // riga corta invariata
    expect(foldLine('FN:Mario')).toBe('FN:Mario');
    // esattamente 75 ottetti: nessun ripiegamento
    expect(foldLine('X'.repeat(75))).toBe('X'.repeat(75));
    expect(foldLine('X'.repeat(76))).toBe('X'.repeat(75) + '\r\n X');
  });

  it('omette le proprietà vuote', () => {
    const v = buildVCard(contact({ firstName: 'Mario', lastName: 'Rossi' }));
    const names = parseVCard(v).map((p) => p.name);
    expect(names).toEqual(['BEGIN', 'VERSION', 'N', 'FN', 'END']);
    expect(v).toContain('N:Rossi;Mario;;;');
  });

  it('FN ricade sull\'azienda e X-ABShowAs:COMPANY solo senza persona', () => {
    const v = buildVCard(contact({ company: 'Orion S.p.A.' }));
    expect(v).toContain('N:;;;;\r\n');
    expect(v).toContain('FN:Orion S.p.A.\r\n');
    expect(v).toContain('X-ABShowAs:COMPANY\r\n');
    const v2 = buildVCard(contact({ lastName: 'Rossi', company: 'Orion' }));
    expect(v2).toContain('FN:Rossi\r\n');
    expect(v2).not.toContain('X-ABShowAs');
  });

  it('nome file sanificato e abilitazione esportazione', () => {
    expect(vcardFileName(contact({ firstName: 'A/B', lastName: 'C:D?' }))).toBe('AB CD.vcf');
    expect(vcardFileName(contact({}))).toBe('Contatto.vcf');
    expect(canExport(contact({}))).toBe(false);
    expect(canExport(contact({ company: 'X' }))).toBe(true);
    expect(canExport(contact({ lastName: ' ' }))).toBe(false);
  });
});
