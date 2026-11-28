import { describe, expect, it } from 'vitest';
import { emptyContact } from '../../src/lib/types';
import { buildVCard, vcardFileName } from '../../src/lib/vcard';
import { toBase64Url, vcardRouteHandler, vcardRouteMatch, vcardRouteUrl } from '../../src/lib/vcard-route';

const contact = { ...emptyContact(), firstName: 'Niccolò', lastName: "D'Amico", company: 'Caffè & Co.', notes: 'Riga 1\nRiga 2 ✓' };

describe('route vCard del service worker', () => {
  it('URL, corrispondenza e risposta con il contenuto atteso', async () => {
    const vcard = buildVCard(contact);
    const href = vcardRouteUrl('https://example.test/cardscan/', vcardFileName(contact), vcard);
    const url = new URL(href);
    expect(url.pathname).toBe("/cardscan/vcard/Niccol%C3%B2%20D'Amico.vcf");
    expect(url.searchParams.get('d')).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(vcardRouteMatch({ url, sameOrigin: true })).toBe(true);
    expect(vcardRouteMatch({ url, sameOrigin: false })).toBe(false);
    expect(vcardRouteMatch({ url: new URL('https://example.test/cardscan/'), sameOrigin: true })).toBe(false);
    const res = await vcardRouteHandler({ url });
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('text/vcard; charset=utf-8');
    expect(res.headers.get('Content-Disposition')).toBe(`inline; filename="Niccolo D'Amico.vcf"; filename*=UTF-8''Niccol%C3%B2%20D%27Amico.vcf`);
    expect(await res.text()).toBe(vcard);
  });
  it('parametro d non valido: 400 esplicito', async () => {
    for (const d of ['', '***', 'A']) {
      const res = await vcardRouteHandler({ url: new URL(`https://example.test/cardscan/vcard/x.vcf?d=${encodeURIComponent(d)}`) });
      expect(res.status).toBe(400);
      expect(await res.text()).toMatch(/^vCard non valida/);
    }
  });
  it('base64url senza padding né caratteri riservati', () => {
    expect(toBase64Url('ÿÿ>')).toBe(Buffer.from('ÿÿ>').toString('base64url'));
  });
  it('funzioni autosufficienti (serializzate in sw.js)', () => {
    for (const fn of [vcardRouteMatch, vcardRouteHandler]) {
      const src = fn.toString();
      for (const id of ['toBase64Url', 'VCARD_ROUTE_PATH', 'vcardRouteUrl', 'import']) expect(src).not.toContain(id);
    }
  });
});
