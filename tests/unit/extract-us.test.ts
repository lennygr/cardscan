import { describe, expect, it } from 'vitest';
import { extractContact, normalizeCaps, parsePhone, parseUsAddress, phraseCase, splitName } from '../../src/lib/extract';
import type { OcrLine, OcrSideResult } from '../../src/lib/types';
import { side } from './helpers';

function lines(rows: Array<{ text: string; height: number }>, withBoxes: boolean): OcrSideResult {
  let y = 0;
  const out: OcrLine[] = rows.map((r) => {
    const y0 = y;
    y += r.height + 10;
    const line: OcrLine = { text: r.text, confidence: 85, height: r.height };
    if (withBoxes) line.bbox = { x0: 0, y0, x1: r.text.length * 12, y1: y0 + r.height };
    return line;
  });
  return { text: out.map((l) => l.text).join('\n'), confidence: 85, lines: out };
}

// Biglietto americano in maiuscoletto: testo reale della sezione "Testo letto" (iPhone, dopo PR #4), anonimizzato
// (Patrick → Robert, BATEMAN → HALLORAN, Pierce → Hale); maiuscole, artefatti OCR, spazi e numeri invariati.
const US_CARD_TAIL = [
  { text: 'MERGERS AND ACQUISITIONS', confidence: 85, height: 14, bbox: { x0: 520, y0: 50, x1: 820, y1: 64 } },
  { text: 'Robert HALLORAN', confidence: 85, height: 22, bbox: { x0: 330, y0: 200, x1: 560, y1: 222 } },
  { text: 'Vice PRESIDENT', confidence: 85, height: 14, bbox: { x0: 360, y0: 232, x1: 530, y1: 246 } },
  { text: '358 ExcHANGE PrAce, New York, N.Y. 100099 Fax 212 555 6390 TELEX 10 4534', confidence: 85, height: 12, bbox: { x0: 20, y0: 420, x1: 880, y1: 432 } },
];
const US_ONE_LINE: OcrLine[] = [
  { text: '212 5556342          Hale & HALE', confidence: 85, height: 16, bbox: { x0: 20, y0: 20, x1: 820, y1: 36 } },
  ...US_CARD_TAIL,
];
// Stessa riga visiva spezzata da Tesseract in tre righe: "HALE" ha la stessa chiave di "Hale &".
const US_SPLIT: OcrLine[] = [
  { text: '212 5556342', confidence: 85, height: 16, bbox: { x0: 20, y0: 20, x1: 160, y1: 36 } },
  { text: 'Hale &', confidence: 85, height: 16, bbox: { x0: 600, y0: 20, x1: 690, y1: 36 } },
  { text: 'HALE', confidence: 85, height: 16, bbox: { x0: 700, y0: 21, x1: 820, y1: 37 } },
  ...US_CARD_TAIL,
];
const US_CARD = US_ONE_LINE.map((l) => ({ text: l.text, height: l.height }));
const sideOf = (ls: OcrLine[]): OcrSideResult => ({ text: ls.map((l) => l.text).join('\n'), confidence: 85, lines: ls });

describe('regressione: biglietto americano in maiuscoletto (anonimizzato)', () => {
  for (const [name, input] of [
    ['tutto su una riga', US_ONE_LINE],
    ['"Hale &" e "HALE" righe separate sulla stessa riga visiva', US_SPLIT],
    ['righe separate senza bbox', US_SPLIT.map(({ bbox: _b, ...l }) => l)],
  ] as const) {
    it(`campi e Note attesi (${name})`, () => {
      const r = extractContact(sideOf(input as OcrLine[]), null);
      expect(r.firstName).toMatchObject({ value: 'Robert', uncertain: false });
      expect(r.lastName).toMatchObject({ value: 'Halloran', uncertain: false });
      expect(r.title.value).toBe('Vice President');
      expect(r.company).toMatchObject({ value: 'Hale & Hale', uncertain: false });
      expect(r.phone.value).toBe('+12125556342');
      expect(r.mobile.value).toBe('');
      expect(r.street).toMatchObject({ value: '358 Exchange Place', uncertain: true });
      expect(r.city.value).toBe('New York');
      expect(r.province.value).toBe('NY');
      expect(r.postalCode).toMatchObject({ value: '100099', uncertain: true });
      expect(r.country.value).toBe('');
      const notes = r.notes.value.split('\n');
      expect(notes.sort()).toEqual(['Fax: +12125556390', 'Mergers and Acquisitions', 'Telex: 10 4534']);
    });
  }

  it('pulizia OCR con parole e confidenze reali: "HALE" in maiuscoletto (conf. 30) non eliminato', () => {
    const conf: Record<string, number> = { '212': 90, '5556342': 88, Hale: 85, '&': 80, HALE: 30 };
    let x = 20;
    const words = Object.entries(conf).map(([text, confidence]) => {
      const x0 = text === 'Hale' ? 600 : x;
      x = x0 + text.length * 14 + 10;
      return { text, confidence, bbox: { x0, y0: 20, x1: x0 + text.length * 14, y1: 36 } };
    });
    const first: OcrLine = { text: '212 5556342          Hale & HALE', confidence: 78, height: 16, bbox: { x0: 20, y0: 20, x1: 820, y1: 36 }, words };
    const r = extractContact(sideOf([first, ...US_CARD_TAIL]), null);
    expect(r.phone.value).toBe('+12125556342');
    expect(r.company).toMatchObject({ value: 'Hale & Hale', uncertain: false });
  });

  it('deduplicazione: riga lunga ripetuta o ripetuta sul retro scartata', () => {
    const front = sideOf([{ text: 'Robert HALLORAN', confidence: 85, height: 20 }, { text: 'Robert HALLORAN', confidence: 85, height: 20 }]);
    const back = sideOf([{ text: 'Vice PRESIDENT', confidence: 85, height: 20 }, { text: 'Robert Halloran', confidence: 85, height: 20 }]);
    const r = extractContact(front, back);
    expect(r.firstName.value).toBe('Robert');
    expect(r.notes.value).toBe('');
  });

  it('OCR troncato a "Hale &": azienda incerta, parte mancante non inventata', () => {
    const rows = [{ text: '212 5556342', height: 16 }, { text: 'Hale &', height: 22 }, ...US_CARD.slice(1)];
    const r = extractContact(lines(rows, false), null);
    expect(r.company).toMatchObject({ value: 'Hale &', uncertain: true });
    expect(r.notes.value.split('\n').sort()).toEqual(['Fax: +12125556390', 'Mergers and Acquisitions', 'Telex: 10 4534']);
  });

  it('azienda completa se la seconda parte è sulla riga sotto', () => {
    const rows = [{ text: '212 5556342', height: 16 }, { text: 'Hale &', height: 22 }, { text: 'Morrow', height: 22 }, ...US_CARD.slice(1)];
    const r = extractContact(lines(rows, false), null);
    expect(r.company).toMatchObject({ value: 'Hale & Morrow', uncertain: false });
    expect(r.notes.value).toContain('Mergers and Acquisitions');
  });

  it('azienda completa se la seconda parte è sulla stessa riga visiva', () => {
    const r = extractContact(
      {
        text: '',
        confidence: 85,
        lines: [
          { text: 'Hale &', confidence: 85, height: 20, bbox: { x0: 0, y0: 0, x1: 70, y1: 20 } },
          { text: 'Morrow', confidence: 85, height: 20, bbox: { x0: 80, y0: 2, x1: 150, y1: 22 } },
          { text: 'Robert HALLORAN', confidence: 85, height: 20, bbox: { x0: 0, y0: 60, x1: 180, y1: 80 } },
        ],
      },
      null,
    );
    expect(r.company).toMatchObject({ value: 'Hale & Morrow', uncertain: false });
  });
});

describe('persona', () => {
  it('congiunzioni e parole aziendali escluse dai nomi', () => {
    for (const t of ['MERGERS AND ACQUISITIONS', 'Rossi E Bianchi', 'Smith & Jones', 'Alfa Group', 'Marco Consulting', 'Studio Verdi']) {
      const r = extractContact(side(t), null);
      expect(r.firstName.value, t).toBe('');
    }
  });

  it('vicinanza al ruolo prevale sulla posizione in alto', () => {
    const r = extractContact(side('Kellan Dorsey\nTerzo Ventaglio\nBrody Thane\nSales Manager'), null);
    expect(r.firstName.value).toBe('Brody');
    expect(r.title.value).toBe('Sales Manager');
  });

  it('nome dal dizionario vince sulla riga in alto anche senza ruolo', () => {
    const r = extractContact(side('MERGERS AND ACQUISITIONS\nPatrick BATEMAN'), null);
    expect(r.firstName.value).toBe('Patrick');
    expect(r.lastName.value).toBe('Bateman');
  });

  it('"Rossi Mario": il token del dizionario è il nome', () => {
    expect(splitName('Rossi Mario', null)).toMatchObject({ first: ['Mario'], last: ['Rossi'] });
    expect(splitName('BATEMAN Patrick', null)).toMatchObject({ first: ['Patrick'], last: ['BATEMAN'], certain: true });
    const r = extractContact(side('Rossi Mario\nTitolare'), null);
    expect(r.firstName.value).toBe('Mario');
    expect(r.lastName.value).toBe('Rossi');
  });

  it('riga aziendale con un nome proprio resta azienda', () => {
    const r = extractContact(side('Mario Rossi Distribuzione Srl\nVia Roma 8\n27100 Pavia (PV)'), null);
    expect(r.company.value).toBe('Mario Rossi Distribuzione Srl');
    expect(r.firstName.value).toBe('');
  });

  it('a parità di condizioni vince la riga più alta', () => {
    const r = extractContact(side('Kellan Dorsey\nBrody Thane', { 1: 30 }), null);
    expect(r.firstName.value).toBe('Brody');
  });
});

describe('maiuscoletto', () => {
  it('Title Case con le eccezioni', () => {
    expect(normalizeCaps('Vice PRESIDENT', 'title')).toBe('Vice President');
    expect(normalizeCaps('SALES MANAGER', 'title')).toBe('Sales Manager');
    expect(normalizeCaps('CEO & FOUNDER', 'title')).toBe('CEO & Founder');
    expect(normalizeCaps('IT Manager', 'title')).toBe('IT Manager');
    expect(normalizeCaps('358 ExcHANGE PrAce', 'street')).toBe('358 Exchange Prace');
    expect(normalizeCaps('Via XX Settembre 5', 'street')).toBe('Via XX Settembre 5');
    expect(normalizeCaps('BATEMAN', 'lastName')).toBe('Bateman');
    expect(normalizeCaps('McDonald', 'lastName')).toBe('McDonald');
    expect(normalizeCaps('NEW YORK', 'city')).toBe('New York');
    expect(phraseCase('MERGERS AND ACQUISITIONS')).toBe('Mergers and Acquisitions');
  });

  it('email, sito e sigle dell\'azienda non toccati', () => {
    const r = extractContact(side('JOHN SMITH\nIBM\njohn.smith@ibm.com\nwww.IBM.com'), null);
    expect(r.firstName.value).toBe('John');
    expect(r.lastName.value).toBe('Smith');
    expect(r.company.value).toBe('IBM');
    expect(r.email.value).toBe('john.smith@ibm.com');
    expect(r.website.value).toBe('www.IBM.com');
  });
});

describe('telefoni', () => {
  it('meno di 7 cifre: telefono solo con etichetta esplicita', () => {
    const r = extractContact(side('Luca Ferrari\n123456'), null);
    expect(r.phone.value).toBe('');
    const r2 = extractContact(side('Luca Ferrari\nTel 123456'), null);
    expect(r2.phone.value).toBe('123456');
    expect(r2.phone.uncertain).toBe(true);
  });

  it('telex nelle Note, mai tra i telefoni', () => {
    for (const label of ['Telex', 'Tlx', 'TX']) {
      const r = extractContact(side(`Luca Ferrari\n${label} 10 4534`), null);
      expect(r.phone.value).toBe('');
      expect(r.notes.value).toBe('Telex: 10 4534');
    }
  });

  it('regione US da "N.Y." e fallback NANP', () => {
    const r = extractContact(side('Robert HALLORAN\n212 555 6342\n358 Exchange Place, New York, N.Y. 10005'), null);
    expect(r.phone).toMatchObject({ value: '+12125556342', uncertain: false });
    // senza paese: 10 cifre NANP → US, incerto
    expect(parsePhone('212 555 6342')).toMatchObject({ value: '+12125556342', valid: false });
    const r2 = extractContact(side('Robert Halloran\n212 555 6342'), null);
    expect(r2.phone).toMatchObject({ value: '+12125556342', uncertain: true });
    // numero italiano invariato
    expect(parsePhone('02 8765 4321')).toMatchObject({ value: '+390287654321', valid: true });
  });
});

describe('indirizzi USA', () => {
  it('su una riga', () => {
    expect(parseUsAddress('500 Market Street, San Francisco, CA 94105')).toMatchObject({
      street: '500 Market Street',
      city: 'San Francisco',
      province: 'CA',
      postalCode: '94105',
    });
    const r = extractContact(side('Robert Halloran\n358 Exchange Place, New York, NY 10005-1234'), null);
    expect(r.street).toMatchObject({ value: '358 Exchange Place', uncertain: false });
    expect(r.postalCode).toMatchObject({ value: '10005-1234', uncertain: false });
    expect(r.phone.value).toBe('');
  });

  it('su due righe, con ZIP sulla riga successiva', () => {
    const r = extractContact(side('Robert Halloran\n358 Exchange Place\nNew York, N.Y.\n10005'), null);
    expect(r.street.value).toBe('358 Exchange Place');
    expect(r.city.value).toBe('New York');
    expect(r.province.value).toBe('NY');
    expect(r.postalCode.value).toBe('10005');
    expect(r.notes.value).toBe('');
  });

  it('suffisso a distanza 1: via corretta e incerta', () => {
    expect(parseUsAddress('358 Exchange Plase, New York, NY 10005')).toMatchObject({
      street: '358 Exchange Place',
      fieldUncertain: { street: true },
    });
    expect(parseUsAddress('12 Ocean Avenu')).toMatchObject({ street: '12 Ocean Avenue', uncertain: true });
    expect(parseUsAddress('Via Roma 12, Milano')).toBeNull();
  });
});
