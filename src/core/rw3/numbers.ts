/**
 * Lecture et écriture des nombres comme Delphi (`write(fichier, x)` d'un double).
 *
 * Format Delphi : largeur 23, 15 chiffres significatifs, exposant sur 4 chiffres.
 *   " 4.01377419215087E+0000"   "-1.20000000000000E-0003"
 *   "                    Nan"   "                    Inf"
 */

export function formatDelphiFloat(x: number): string {
  if (Number.isNaN(x)) return '                    Nan';
  if (x === Infinity) return '                    Inf';
  if (x === -Infinity) return '                   -Inf';
  let s = x.toExponential(14); // "4.01377419215087e+0"
  const [mant, exp] = s.split('e');
  const e = parseInt(exp, 10);
  const sign = e < 0 ? '-' : '+';
  const ee = String(Math.abs(e)).padStart(4, '0');
  s = `${mant}E${sign}${ee}`;
  return s.startsWith('-') ? s : ' ' + s;
}

/** StrToFloatWin : accepte point ou virgule, renvoie NaN si illisible. */
export function parseDelphiFloat(s: string): number {
  const t = s.trim();
  if (t === '') return NaN;
  const low = t.toLowerCase();
  if (low === 'nan') return NaN;
  if (low === 'inf' || low === '+inf') return Infinity;
  if (low === '-inf') return -Infinity;
  const v = Number(t.replace(',', '.'));
  return Number.isFinite(v) ? v : NaN;
}

/** readlnNombreWin : 1e-26 est la valeur « vide » historique de Regressi. */
export function readNumberLine(s: string | undefined): number {
  if (s === undefined) return NaN;
  const v = parseDelphiFloat(s);
  return v === 1e-26 ? NaN : v;
}

/** Découpe une ligne de valeurs séparées par des espaces (TStringList.DelimitedText). */
export function splitValues(line: string): string[] {
  return line.trim().split(/\s+/).filter((t) => t.length > 0);
}

export function formatInt(n: number): string {
  return String(Math.trunc(n));
}
