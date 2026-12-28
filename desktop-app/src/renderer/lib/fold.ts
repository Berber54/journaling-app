/** Letters Unicode sees as letters of their own, not as a plain letter with an accent. */
const PLAIN_LETTERS: Record<string, string> = { ł: 'l', ø: 'o', đ: 'd', ð: 'd', ı: 'i', æ: 'ae', œ: 'oe', ß: 'ss', þ: 'th' };

/** Lower case, without accents, for searching: "sao paulo" finds "São Paulo", and "lodz" finds "Łódź". */
export function fold(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[łøđðıæœßþ]/g, (letter) => PLAIN_LETTERS[letter])
    .trim();
}
