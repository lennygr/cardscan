import { describe, expect, it } from 'vitest';
import { extractContact, fixEmailSpacing, splitName } from '../../src/lib/extract';
import { side } from './helpers';

const v = (r: ReturnType<typeof extractContact>) => Object.fromEntries(Object.entries(r).map(([k, f]) => [k, f.value]));

describe('extractContact – biglietti realistici', () => {
  it('1. biglietto italiano completo con Tel/Cell/Fax', () => {
    const r = extractContact(
      side(`ACME Impianti S.r.l.
Mario Rossi
Responsabile Commerciale
Via Giuseppe Verdi, 12
20121 Milano (MI)
Tel. 02 8765 4321
Cell. 333 123 4567
Fax 02 8765 4322
mario.rossi@acmeimpianti.it
www.acmeimpianti.it`),
      null,
    );
    expect(v(r)).toMatchObject({
      firstName: 'Mario',
      lastName: 'Rossi',
      company: 'ACME Impianti S.r.l.',
      title: 'Responsabile Commerciale',
      phone: '+390287654321',
      mobile: '+393331234567',
      email: 'mario.rossi@acmeimpianti.it',
      website: 'www.acmeimpianti.it',
      street: 'Via Giuseppe Verdi, 12',
      postalCode: '20121',
      city: 'Milano',
      province: 'MI',
      country: '',
    });
    expect(r.notes.value).toBe('Fax: +390287654322');
    expect(r.firstName.uncertain).toBe(false);
    expect(r.email.source).toBe('mario.rossi@acmeimpianti.it');
    expect(r.phone.value).not.toContain('4322');
  });

  it('2. convenzione "ROSSI Mario" e numeri senza etichetta', () => {
    const r = extractContact(
      side(`BIANCHI Laura
Area Manager
Bianchi & Figli S.n.c.
Piazza Garibaldi 3 - 10121 Torino (TO)
011 5551234
347 9876543
l.bianchi@bianchiefigli.com`),
      null,
    );
    expect(r.firstName.value).toBe('Laura');
    expect(r.lastName.value).toBe('Bianchi');
    expect(r.firstName.uncertain).toBe(false);
    expect(r.company.value).toBe('Bianchi & Figli S.n.c.');
    expect(r.title.value).toBe('Area Manager');
    expect(r.phone.value).toBe('+390115551234');
    expect(r.mobile.value).toBe('+393479876543');
    expect(r.street.value).toBe('Piazza Garibaldi 3');
    expect(r.postalCode.value).toBe('10121');
    expect(r.city.value).toBe('Torino');
    expect(r.province.value).toBe('TO');
  });

  it('3. particelle nel cognome (De, Della)', () => {
    const r = extractContact(side(`Giovanni De Luca\nTitolare\nDe Luca Arredamenti Srl\ninfo@delucaarredamenti.it`), null);
    expect(r.firstName.value).toBe('Giovanni');
    expect(r.lastName.value).toBe('De Luca');
    expect(r.firstName.uncertain).toBe(false);
    expect(r.company.value).toBe('De Luca Arredamenti Srl');
    expect(r.title.value).toBe('Titolare');
    const r2 = splitName('Maria Luisa Della Valle', null);
    expect(r2.first).toEqual(['Maria', 'Luisa']);
    expect(r2.last).toEqual(['Della', 'Valle']);
  });

  it('4. nome/cognome disambiguati con email cognome.iniziale', () => {
    const s = splitName('Paolo Verdi', 'verdi.p');
    expect(s).toMatchObject({ first: ['Paolo'], last: ['Verdi'], certain: true });
    const s2 = splitName('Verdi Paolo', 'paolo.verdi');
    expect(s2).toMatchObject({ first: ['Paolo'], last: ['Verdi'], certain: true });
    const s3 = splitName('Anna Neri', 'aneri');
    expect(s3).toMatchObject({ first: ['Anna'], last: ['Neri'], certain: true });
  });

  it('5. nome senza email: prima parola nome, resto cognome, incerto', () => {
    const r = extractContact(side(`Luca Ferrari\nConsulente\nTel 051 223344`), null);
    expect(r.firstName.value).toBe('Luca');
    expect(r.lastName.value).toBe('Ferrari');
    expect(r.firstName.uncertain).toBe(true);
    expect(r.lastName.uncertain).toBe(true);
    expect(r.phone.value).toBe('+3905122334' + '4');
    expect(r.company.value).toBe('');
  });

  it('6. biglietto inglese (UK) con indirizzo estero incerto', () => {
    const r = extractContact(
      side(`John Smith
Sales Director
Northwind Trading Ltd
221 Baker Street
London NW1 6XE
United Kingdom
Phone: +44 20 7946 0958
Mobile: +44 7911 123456
john.smith@northwind.co.uk
northwind.co.uk`),
      null,
    );
    expect(r.firstName.value).toBe('John');
    expect(r.lastName.value).toBe('Smith');
    expect(r.firstName.uncertain).toBe(false);
    expect(r.company.value).toBe('Northwind Trading Ltd');
    expect(r.title.value).toBe('Sales Director');
    expect(r.phone.value).toBe('+442079460958');
    expect(r.mobile.value).toBe('+447911123456');
    expect(r.street.value).toBe('221 Baker Street');
    expect(r.street.uncertain).toBe(true);
    expect(r.city.value).toBe('London');
    expect(r.postalCode.value).toBe('NW1 6XE');
    expect(r.country.value).toBe('United Kingdom');
    expect(r.website.value).toBe('northwind.co.uk');
  });

  it('7. biglietto tedesco GmbH', () => {
    const r = extractContact(
      side(`Müller Maschinenbau GmbH
Dr. Stefan Müller
Geschäftsführer
Hauptstraße 15
80331 München
Deutschland
Tel. +49 89 1234567
s.mueller@mueller-maschinenbau.de`),
      null,
    );
    expect(r.company.value).toBe('Müller Maschinenbau GmbH');
    expect(r.title.value).toBe('Geschäftsführer');
    expect(r.phone.value).toBe('+49891234567');
    expect(r.street.value).toBe('Hauptstraße 15');
    expect(r.postalCode.value).toBe('80331');
    expect(r.city.value).toBe('München');
    expect(r.city.uncertain).toBe(true);
    expect(r.country.value).toBe('Deutschland');
    expect(r.lastName.value).toBe('Müller');
  });

  it('8. solo azienda (nessuna persona)', () => {
    const r = extractContact(
      side(`Pasticceria Dolce Vita S.a.s.
Corso Italia 45
50123 Firenze (FI)
Tel. 055 212121
info@dolcevita.it`),
      null,
    );
    expect(r.company.value).toBe('Pasticceria Dolce Vita S.a.s.');
    expect(r.firstName.value).toBe('');
    expect(r.lastName.value).toBe('');
    expect(r.street.value).toBe('Corso Italia 45');
    expect(r.city.value).toBe('Firenze');
  });

  it('9. retro duplicato (biglietto bilingue): righe uguali non ripetute', () => {
    const front = side(`Chiara Russo\nMarketing Manager\nOrion S.p.A.\nchiara.russo@orion.it\nTel. 06 4567890`);
    const back = side(`Chiara Russo\nMarketing Manager\nOrion S.p.A.\nchiara.russo@orion.it\nTel. 06 4567890\nP.IVA 01234567890`);
    const r = extractContact(front, back);
    expect(r.firstName.value).toBe('Chiara');
    expect(r.company.value).toBe('Orion S.p.A.');
    expect(r.phone.value).toBe('+39064567890');
    expect(r.notes.value).toBe('P.IVA: 01234567890');
    expect(r.mobile.value).toBe('');
  });

  it('10. P.IVA e C.F. non diventano telefoni', () => {
    const r = extractContact(side(`Studio Tecnico Gialli\nIng. Marco Gialli\nP.IVA 04567890123\nC.F. GLLMRC80A01H501Z\nCell 340 1112223`), null);
    expect(r.mobile.value).toBe('+393401112223');
    expect(r.phone.value).toBe('');
    expect(r.firstName.value).toBe('Marco');
    expect(r.lastName.value).toBe('Gialli');
    expect(r.notes.value).toContain('P.IVA: 04567890123');
    expect(r.notes.value).toContain('C.F.: GLLMRC80A01H501Z');
  });

  it('11. numeri aggiuntivi e secondo cellulare in note', () => {
    const r = extractContact(side(`Fabio Conti\nAgente\nTel 02 1234567\nTel 02 7654321\nMob. 335 1234567\nMob. 338 7654321`), null);
    expect(r.phone.value).toBe('+39021234567');
    expect(r.mobile.value).toBe('+393351234567');
    expect(r.notes.value).toContain('Tel: +39027654321');
    expect(r.notes.value).toContain('Cellulare: +393387654321');
  });

  it('12. più numeri e email sulla stessa riga separati da |', () => {
    const r = extractContact(side(`Sara Galli | Buyer\nT. 045 8001122 | M. 349 5556677 | F. 045 8001123\nsara.galli@vrfood.it | www.vrfood.it`), null);
    expect(r.phone.value).toBe('+390458001122');
    expect(r.mobile.value).toBe('+393495556677');
    expect(r.notes.value).toContain('Fax: +390458001123');
    expect(r.email.value).toBe('sara.galli@vrfood.it');
    expect(r.website.value).toBe('www.vrfood.it');
    expect(r.title.value).toBe('Buyer');
    expect(r.firstName.value).toBe('Sara');
    expect(r.lastName.value).toBe('Galli');
  });

  it('13. email con spazi OCR attorno a @ e .', () => {
    expect(fixEmailSpacing('mario.rossi @ acme . it')).toBe('mario.rossi@acme.it');
    expect(fixEmailSpacing('E. info @ acme.it')).toBe('E. info@acme.it');
    const r = extractContact(side(`Email: anna.bruno @ bruno-srl . it`), null);
    expect(r.email.value).toBe('anna.bruno@bruno-srl.it');
    // nessuna sostituzione di caratteri a intuito
    const r2 = extractContact(side(`mario.rossi@acme,it`), null);
    expect(r2.email.value).toBe('');
  });

  it('14. sito mai dedotto dall\'email; indirizzo email non è un sito', () => {
    const r = extractContact(side(`Elena Marino\nelena.marino@marinodesign.it`), null);
    expect(r.website.value).toBe('');
    expect(r.email.value).toBe('elena.marino@marinodesign.it');
    expect(r.firstName.uncertain).toBe(false);
  });

  it('15. campi mancanti: nessuna invenzione', () => {
    const r = extractContact(side(`Grazie per la visita!`), null);
    expect(r.firstName.value).toBe('');
    expect(r.company.value).toBe('');
    expect(r.phone.value).toBe('');
    expect(r.country.value).toBe('');
    expect(r.notes.value).toBe('Grazie per la visita!');
    const empty = extractContact(null, null);
    expect(Object.values(empty).every((f) => f.value === '')).toBe(true);
  });

  it('16. paese mai dedotto (prefisso +39 non implica Italia)', () => {
    const r = extractContact(side(`Davide Leone\nTel. +39 02 9988776\nVia Torino 8, 20123 Milano MI`), null);
    expect(r.country.value).toBe('');
    expect(r.street.value).toBe('Via Torino 8');
    expect(r.province.value).toBe('MI');
  });

  it('17. biglietto USA con Inc. e indirizzo City, ST ZIP', () => {
    const r = extractContact(
      side(`Emily Johnson
Chief Marketing Officer
Brightlane Inc.
500 Market Street
San Francisco, CA 94105
USA
emily@brightlane.com
(415) 555-0132`),
      null,
    );
    expect(r.company.value).toBe('Brightlane Inc.');
    expect(r.title.value).toBe('Chief Marketing Officer');
    expect(r.city.value).toBe('San Francisco');
    expect(r.province.value).toBe('CA');
    expect(r.postalCode.value).toBe('94105');
    expect(r.country.value).toBe('USA');
    expect(r.street.value).toBe('500 Market Street');
    // numero USA senza prefisso, interpretato con regione IT: non valido → com'è scritto, incerto
    expect(r.phone.value).toBe('(415) 555-0132');
    expect(r.phone.uncertain).toBe(true);
    expect(r.firstName.value).toBe('Emily');
  });

  it('18. azienda riconosciuta dal dominio, località e S.P.', () => {
    const r = extractContact(
      side(`VINICOLA COLLEVERDE
Andrea Sala
Export Manager
Loc. Poggio Alto, 7
53024 Montalcino (SI)
a.sala@colleverde.it`),
      null,
    );
    expect(r.company.value).toBe('VINICOLA COLLEVERDE');
    expect(r.company.uncertain).toBe(false);
    expect(r.firstName.value).toBe('Andrea');
    expect(r.lastName.value).toBe('Sala');
    expect(r.street.value).toBe('Loc. Poggio Alto, 7');
    expect(r.city.value).toBe('Montalcino');
  });

  it('19. numero fisso ambiguo/senza etichetta e fax "F."', () => {
    const r = extractContact(side(`Ottica Moretti\nF. 0721 30303\n0721 30302`), null);
    expect(r.notes.value).toContain('Fax: +39072130303');
    expect(r.phone.value).toBe('+39072130302');
    expect(r.mobile.value).toBe('');
  });

  it('20. profili social e slogan nelle note; righe usate non ripetute', () => {
    const r = extractContact(side(`Marco Testa\nmarco.testa@testa.it\nLinkedIn: in/marcotesta\nQualità dal 1965`), null);
    expect(r.notes.value).toBe('LinkedIn: in/marcotesta\nQualità dal 1965');
    expect(r.notes.value).not.toContain('marco.testa');
  });

  it('21. titolo "Dott.ssa" rimosso dal nome; nome tutto maiuscolo normalizzato', () => {
    const r = extractContact(side(`Dott.ssa FRANCESCA ROMANO\nResponsabile Ufficio Acquisti\nf.romano@gruppoalfa.it\nGruppo Alfa S.p.A.`), null);
    expect(r.firstName.value).toBe('Francesca');
    expect(r.lastName.value).toBe('Romano');
    expect(r.firstName.uncertain).toBe(false);
    expect(r.title.value).toBe('Responsabile Ufficio Acquisti');
    expect(r.company.value).toBe('Gruppo Alfa S.p.A.');
  });
});
