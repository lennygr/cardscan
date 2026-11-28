import { describe, expect, it } from 'vitest';
import { companyFromLabel, confirmsDomain, extractContact, fixFiscalOcr, isValidPartitaIva, trimStreet } from '../../src/lib/extract';
import { cleanOcrLine, joinSpacedDigits } from '../../src/lib/ocr-clean';
import type { OcrLine, OcrSideResult } from '../../src/lib/types';
import { side } from './helpers';

/** Righe con parole generate in modo coerente (stessa confidenza della riga, riquadri in fila). */
function withWords(lines: Array<{ text: string; confidence: number; height: number }>): OcrSideResult {
  let y = 0;
  const out: OcrLine[] = lines.map((l) => {
    const y0 = y;
    y += l.height + 10;
    let x = 0;
    const words = l.text.split(/\s+/).filter(Boolean).map((t) => {
      const x0 = x;
      x += t.length * 12 + 8;
      return { text: t, confidence: l.confidence, bbox: { x0, y0, x1: x0 + t.length * 12, y1: y0 + l.height } };
    });
    return { ...l, bbox: { x0: 0, y0, x1: x, y1: y0 + l.height }, words };
  });
  return { text: out.map((l) => l.text).join('\n'), confidence: 70, lines: out };
}

// Caso reale (iPhone) con dati anonimizzati: logo multicolore illeggibile, rumore dello sfondo.
const REAL_CASE = [
  { text: 'G olandia :', confidence: 38, height: 70 },
  { text: 'iocolandia :', confidence: 41, height: 72 },
  { text: 'di Marta Bianchi & C. sas i', confidence: 78, height: 22 },
  { text: 'Corso Garibaldi 45/b 1S', confidence: 80, height: 28 },
  { text: '20121 Milano (MI) i', confidence: 79, height: 28 },
  { text: 'tel 02 8765 4321', confidence: 88, height: 28 },
  { text: 'info@giocolandia.it', confidence: 90, height: 28 },
  { text: 'www.giocolandia.it', confidence: 89, height: 28 },
  { text: 'Zz Pec 5', confidence: 31, height: 20 },
  { text: 'Pec giocolandia@pec.esempio.it', confidence: 84, height: 26 },
  { text: "L'IDILNRENZ 7 PL", confidence: 27, height: 24 },
  { text: '4 i i', confidence: 22, height: 18 },
  { text: 'po C.F.ePI.IT', confidence: 52, height: 26 },
  { text: '1 2 3 4 5 6 7 8 9 0 3', confidence: 74, height: 26 },
];

describe('regressione: biglietto reale (anonimizzato)', () => {
  for (const [name, input] of [
    ['solo righe', { text: REAL_CASE.map((l) => l.text).join('\n'), confidence: 70, lines: REAL_CASE }],
    ['righe con parole', withWords(REAL_CASE)],
  ] as const) {
    it(`campi e Note attesi (${name})`, () => {
      const r = extractContact(input as OcrSideResult, null);
      expect(r.company).toMatchObject({ value: 'Giocolandia', uncertain: true });
      expect(r.firstName).toMatchObject({ value: 'Marta', uncertain: true });
      expect(r.lastName).toMatchObject({ value: 'Bianchi', uncertain: true });
      expect(r.title.value).toBe('');
      expect(r.phone.value).toBe('+390287654321');
      expect(r.mobile.value).toBe('');
      expect(r.email.value).toBe('info@giocolandia.it');
      expect(r.website.value).toBe('www.giocolandia.it');
      expect(r.street.value).toBe('Corso Garibaldi 45/b');
      expect(r.postalCode.value).toBe('20121');
      expect(r.city.value).toBe('Milano');
      expect(r.province.value).toBe('MI');
      expect(r.country.value).toBe('');
      const notes = r.notes.value;
      expect(notes).toContain('Ragione sociale: Giocolandia di Marta Bianchi & C. sas');
      expect(notes).toContain('PEC: giocolandia@pec.esempio.it');
      expect(notes).toContain('C.F./P.IVA: IT12345678903');
      for (const bad of ['Zz', 'IDILNRENZ', '4 i i', 'po C.F', 'Tel:', 'Email:', 'olandia :']) expect(notes).not.toContain(bad);
    });
  }
});

describe('regressione: stesso biglietto senza le righe del logo', () => {
  it('azienda dal dominio, da verificare; ragione sociale completa', () => {
    const lines = REAL_CASE.filter((l) => !['G olandia :', 'iocolandia :'].includes(l.text));
    const r = extractContact({ text: lines.map((l) => l.text).join('\n'), confidence: 70, lines }, null);
    expect(r.company).toMatchObject({ value: 'Giocolandia', uncertain: true });
    expect(r.notes.value).toContain('Ragione sociale: Giocolandia di Marta Bianchi & C. sas');
  });
});

describe('Partita IVA', () => {
  it('controllo di validità', () => {
    expect(isValidPartitaIva('12345678903')).toBe(true);
    expect(isValidPartitaIva('01740780182')).toBe(true);
    expect(isValidPartitaIva('02876543210')).toBe(false);
    expect(isValidPartitaIva('1234567890')).toBe(false);
  });
  it('etichetta e numero su righe separate: Note, mai telefono', () => {
    const r = extractContact(side('Rossi Srl\nC.F. e P.I.\nIT 0 1 7 4 0 7 8 0 1 8 2\ntel 02 8765 4321'), null);
    expect(r.notes.value).toBe('C.F./P.IVA: IT01740780182');
    expect(r.phone.value).toBe('+390287654321');
  });
  it('cifre spaziate sulla stessa riga dell\'etichetta (caso reale)', () => {
    const r = extractContact(side('C.F. e P.I. IT 0 1 7 4 0 7 8 0 1 8 2'), null);
    expect(r.notes.value).toBe('C.F./P.IVA: IT01740780182');
    expect(r.phone.value).toBe('');
  });
  it('varianti OCR dell\'etichetta', () => {
    for (const l of ['C.F.ePI 01740780182', 'C.F.ePl 01740780182', 'CF/PIVA 01740780182']) {
      expect(extractContact(side(l), null).notes.value).toBe('C.F./P.IVA: 01740780182');
    }
    expect(extractContact(side('P. IVA 01740780182'), null).notes.value).toBe('P.IVA: 01740780182');
    expect(extractContact(side('Partita IVA: 01740780182'), null).notes.value).toBe('P.IVA: 01740780182');
    expect(extractContact(side('VAT IT01740780182'), null).notes.value).toBe('P.IVA: IT01740780182');
  });
  it('confusioni OCR: 1/l/| per I, O per 0 (caso reale)', () => {
    expect(fixFiscalOcr('P.1.1T0174O780182')).toBe('P.1.IT01740780182');
    const a = extractContact(side('C.F. eP.1.1T01740780182'), null);
    expect(a.notes).toMatchObject({ value: 'C.F./P.IVA: IT01740780182', uncertain: false });
    expect(a.phone.value).toBe('');
    expect(extractContact(side('P.IVA IT 0174O780182'), null).notes.value).toBe('P.IVA: IT01740780182');
    expect(extractContact(side('P.l. lT01740780182'), null).notes.value).toBe('P.IVA: IT01740780182');
    expect(extractContact(side('P.|. IT 01740780182'), null).notes.value).toBe('P.IVA: IT01740780182');
    expect(extractContact(side('C.F 01740780182'), null).notes.value).toBe('C.F.: 01740780182');
  });
  it('controllo fallito: riga com\'è nelle Note, da verificare, mai telefono', () => {
    const r = extractContact(side('P.IVA 01234567890'), null);
    expect(r.notes).toMatchObject({ value: 'P.IVA 01234567890', uncertain: true });
    expect(r.phone.value).toBe('');
    expect(r.mobile.value).toBe('');
  });
  it('IT + 11 cifre o 11 cifre valide senza etichetta telefonica non sono telefoni', () => {
    const a = extractContact(side('IT01740780182'), null);
    expect(a.phone.value).toBe('');
    expect(a.notes.value).toBe('P.IVA: IT01740780182');
    const b = extractContact(side('01740780182'), null);
    expect(b.phone.value).toBe('');
    expect(b.notes.value).toBe('P.IVA: 01740780182');
    // con etichetta telefonica resta un telefono
    const c = extractContact(side('Tel 01740780182'), null);
    expect(c.notes.value).not.toContain('P.IVA');
  });
});

describe('pulizia delle righe OCR', () => {
  it('unisce le cifre spaziate', () => {
    expect(joinSpacedDigits('C.F. e P.I. IT 0 1 7 4 0 7 8 0 1 8 2')).toBe('C.F. e P.I. IT 01740780182');
    expect(joinSpacedDigits('tel 02 8765 4321')).toBe('tel 02 8765 4321');
  });
  it('righe di rumore', () => {
    expect(cleanOcrLine({ text: 'Zz Pec 5', confidence: 31, height: 20 }).noise).toBe(true);
    expect(cleanOcrLine({ text: '4 i i', confidence: 80, height: 20 }).noise).toBe(true);
    expect(cleanOcrLine({ text: 'ab', confidence: 90, height: 20 }).noise).toBe(true);
    expect(cleanOcrLine({ text: '1 2 3 4 5 6 7 8 9 0 3', confidence: 74, height: 20 })).toMatchObject({ text: '12345678903', noise: false });
    expect(cleanOcrLine({ text: 'T. 02 12 34 56 78', confidence: 90, height: 20 }).noise).toBe(false);
    expect(cleanOcrLine({ text: 'di Marta Bianchi & C. sas', confidence: 78, height: 20 }).noise).toBe(false);
    // email e siti ben formati: mai rumore per sola confidenza
    expect(cleanOcrLine({ text: 'laura.bianchi@bianchiefigli.com', confidence: 44, height: 20 }).noise).toBe(false);
    expect(cleanOcrLine({ text: 'www.giocolandia.it', confidence: 30, height: 20 }).noise).toBe(false);
  });
  it('elimina le parole poco affidabili alle estremità', () => {
    const w = (text: string, confidence: number) => ({ text, confidence, bbox: { x0: 0, y0: 0, x1: 1, y1: 1 } });
    const line: OcrLine = { text: 'po 27100 Pavia (PV) i', confidence: 70, height: 20, words: [w('po', 50), w('27100', 90), w('Pavia', 90), w('(PV)', 85), w('i', 30)] };
    expect(cleanOcrLine(line)).toMatchObject({ text: '27100 Pavia (PV)', noise: false });
    const low: OcrLine = { text: 'xx yy', confidence: 30, height: 20, words: [w('xx', 30), w('yy', 30)] };
    expect(cleanOcrLine(low).noise).toBe(true);
  });
  it('le righe di rumore non arrivano mai nelle Note', () => {
    const r = extractContact(
      { text: '', confidence: 60, lines: [{ text: 'Mario Rossi', confidence: 90, height: 20 }, { text: 'Zz Pec 5', confidence: 31, height: 20 }, { text: 'Qq ww 3', confidence: 40, height: 20 }] },
      null,
    );
    expect(r.notes.value).toBe('');
  });
});

describe('indirizzo', () => {
  it('CAP, città e provincia con token spurio finale', () => {
    const r = extractContact(side('27100 Pavia (PV) i'), null);
    expect([r.postalCode.value, r.city.value, r.province.value]).toEqual(['27100', 'Pavia', 'PV']);
    expect(r.notes.value).toBe('');
  });
  it('via e civico: solo suffissi noti dopo il numero', () => {
    expect(trimStreet('Corso Strada Nuova 112/a 1S')).toBe('Corso Strada Nuova 112/a');
    expect(trimStreet('Via Roma 8 int. 3')).toBe('Via Roma 8 int. 3');
    expect(trimStreet('Viale Monza 12 bis')).toBe('Viale Monza 12 bis');
    expect(trimStreet('Via Verdi 45b scala B')).toBe('Via Verdi 45b scala B');
    expect(trimStreet('Via 4 Novembre 12')).toBe('Via 4 Novembre 12');
    expect(trimStreet('Via Giuseppe Verdi, 12')).toBe('Via Giuseppe Verdi, 12');
  });
});

describe('PEC', () => {
  it('etichetta PEC: nelle Note, mai come email', () => {
    const r = extractContact(side('Mario Rossi\nPEC: mario.rossi@arubapec.it'), null);
    expect(r.email.value).toBe('');
    expect(r.notes.value).toBe('PEC: mario.rossi@arubapec.it');
  });
  it('dominio pec. o legalmail anche senza etichetta', () => {
    const r = extractContact(side('Anna Neri\nanna.neri@studioneri.it\nstudioneri@pec.it\nneri@legalmail.it'), null);
    expect(r.email.value).toBe('anna.neri@studioneri.it');
    expect(r.notes.value).toContain('PEC: studioneri@pec.it');
    expect(r.notes.value).toContain('PEC: neri@legalmail.it');
    expect(r.notes.value).not.toContain('Email:');
  });
});

describe('ragione sociale e insegna', () => {
  // regola cambiata su richiesta dell'utente: senza logo l'azienda viene dal dominio, da verificare
  it('"di Nome Cognome & C. snc" senza insegna confermata: azienda dal dominio', () => {
    const r = extractContact(side('di Paolo Neri & C. snc\ninfo@arcobaleno.it'), null);
    expect(r.firstName).toMatchObject({ value: 'Paolo', uncertain: true });
    expect(r.lastName).toMatchObject({ value: 'Neri', uncertain: true });
    expect(r.title.value).toBe('');
    expect(r.company).toMatchObject({ value: 'Arcobaleno', uncertain: true });
    expect(r.notes.value).toBe('Ragione sociale: Arcobaleno di Paolo Neri & C. snc');
  });
  it('senza ragione sociale né dominio utile: nota invariata', () => {
    const r = extractContact(side('di Paolo Neri & C. snc\npaolo.neri@gmail.com'), null);
    expect(r.company.value).toBe('');
    expect(r.notes.value).toBe('Ragione sociale: di Paolo Neri & C. snc');
  });
  it('insegna confermata da un frammento OCR', () => {
    expect(confirmsDomain('ondobimbi :', 'mondobimbi')).toBe(true);
    expect(confirmsDomain('M imbi :', 'mondobimbi')).toBe(false);
    expect(confirmsDomain('G olandia :', 'giocolandia')).toBe(true);
    expect(confirmsDomain('Zz Pec 5', 'giocolandia')).toBe(false);
    const r = extractContact(
      { text: '', confidence: 70, lines: [{ text: 'ondobimbi :', confidence: 35, height: 60 }, { text: 'info@mondobimbi.it', confidence: 90, height: 20 }] },
      null,
    );
    expect(r.company).toMatchObject({ value: 'Mondobimbi', uncertain: true });
    expect(r.notes.value).toBe('');
  });
  it('senza conferma: azienda dal dominio del sito, da verificare', () => {
    const r = extractContact(side('Mario Rossi\nmario@mondobimbi.it\nwww.mondobimbi.it'), null);
    expect(r.company).toMatchObject({ value: 'Mondobimbi', uncertain: true });
  });
  it('dominio con trattino → parole con iniziale maiuscola', () => {
    expect(companyFromLabel('rossi-impianti')).toBe('Rossi Impianti');
    expect(companyFromLabel('rossi_impianti')).toBe('Rossi Impianti');
    const r = extractContact(side('Mario Rossi\nmario.rossi@gmail.com\nwww.rossi-impianti.it'), null);
    expect(r.company).toMatchObject({ value: 'Rossi Impianti', uncertain: true });
  });
  it('sito assente: dominio dell\'email', () => {
    const r = extractContact(side('Mario Rossi\nmario@rossi-impianti.it'), null);
    expect(r.company).toMatchObject({ value: 'Rossi Impianti', uncertain: true });
  });
  it('solo dominio generico o PEC: azienda vuota', () => {
    expect(extractContact(side('Mario Rossi\nmario.rossi@gmail.com'), null).company.value).toBe('');
    expect(extractContact(side('Mario Rossi\nPEC: mario.rossi@pec.rossi.it'), null).company.value).toBe('');
    expect(extractContact(side('Mario Rossi\nmario.rossi@legalmail.it'), null).company.value).toBe('');
  });
  it('domini generici e PEC non danno l\'insegna', () => {
    const r = extractContact({ text: '', confidence: 70, lines: [{ text: 'gmai', confidence: 30, height: 60 }, { text: 'mario.rossi@gmail.com', confidence: 90, height: 20 }] }, null);
    expect(r.company.value).toBe('');
  });
  it('una riga che inizia con "di " non è mai l\'azienda', () => {
    const r = extractContact(side('di Rossi Mario\nVia Roma 1\n20121 Milano (MI)', { 0: 60 }), null);
    expect(r.company.value).toBe('');
  });
});
