/** Minuscolo, senza accenti/diacritici, spazi compattati. */
export function normalizeText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Solo lettere e cifre, minuscolo, senza accenti. */
export function alnumKey(s: string): string {
  return normalizeText(s).replace(/[^a-z0-9]/g, '');
}

export function buildSearch(firstName: string, lastName: string, company: string): string {
  return normalizeText([firstName, lastName, company].filter(Boolean).join(' '));
}
