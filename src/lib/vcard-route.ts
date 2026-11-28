/**
 * Route del service worker: ${BASE}vcard/<nome-file>.vcf?d=<vCard in base64url>.
 * La risposta è generata dal parametro d, senza rete e senza IndexedDB.
 *
 * vcardRouteMatch e vcardRouteHandler vengono serializzate (toString) da workbox-build in sw.js:
 * devono restare autosufficienti, senza riferimenti ad altri identificatori del modulo.
 */

export const VCARD_ROUTE_PATH = 'vcard/';

/** Testo → UTF-8 → base64url (senza padding). */
export function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** URL assoluto della route per una vCard. */
export function vcardRouteUrl(baseUrl: string, fileName: string, vcard: string): string {
  return new URL(`${VCARD_ROUTE_PATH}${encodeURIComponent(fileName)}?d=${toBase64Url(vcard)}`, baseUrl).href;
}

export const vcardRouteMatch = ({ url, sameOrigin }: { url: URL; sameOrigin: boolean }): boolean =>
  sameOrigin && /\/vcard\/[^/]+\.vcf$/.test(url.pathname);

export const vcardRouteHandler = async ({ url }: { url: URL }): Promise<Response> => {
  const d = url.searchParams.get('d') ?? '';
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(d)) throw new Error('parametro d non valido');
    const b64 = d.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((d.length + 3) % 4);
    const bin = atob(b64);
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (e) {
    return new Response(`vCard non valida: ${e instanceof Error ? e.message : String(e)}`, {
      status: 400,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
  let name = 'Contatto.vcf';
  try {
    name = decodeURIComponent(url.pathname.slice(url.pathname.lastIndexOf('/') + 1)) || name;
  } catch {
    // nome non decodificabile: valore predefinito
  }
  const ascii = name.normalize('NFD').replace(/[^\x20-\x7e]/g, '').replace(/["\\]/g, '') || 'Contatto.vcf';
  const star = encodeURIComponent(name).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  return new Response(bytes, {
    status: 200,
    headers: {
      'Content-Type': 'text/vcard; charset=utf-8',
      'Content-Disposition': `inline; filename="${ascii}"; filename*=UTF-8''${star}`,
      'Cache-Control': 'no-store',
    },
  });
};
