/**
 * Affichage des valeurs avec unité et incertitude, comme Regressi
 * (pages.pas : ParamEtPrecision ; uniteker.pas : NomAff, FormatValeurEtUnite).
 */

export type ChiffresSignif = 'eduscol' | 'gum' | 'un';

const PREFIXES: Record<number, string> = { [-18]: 'a', [-15]: 'f', [-12]: 'p', [-9]: 'n', [-6]: 'µ', [-3]: 'm', [-2]: 'c', [-1]: 'd', 2: 'h', 3: 'k', 6: 'M', 9: 'G', 12: 'T', 15: 'P', 18: 'E' };
const VALEUR_PREFIXE: Record<string, number> = { a: -18, f: -15, p: -12, n: -9, µ: -6, μ: -6, m: -3, c: -2, d: -1, h: 2, k: 3, M: 6, G: 9, T: 12, P: 15, E: 18 };
const UNITES_DE_BASE = new Set([
  'm', 's', 'g', 'A', 'K', 'mol', 'cd', 'V', 'W', 'J', 'N', 'Pa', 'Hz', 'Ω', 'C', 'F', 'H', 'T', 'Wb', 'S', 'L', 'l', 'eV', 'rad', 'sr',
  'lx', 'lm', 'Bq', 'Gy', 'Sv', 'bar', 'h', 'min', 'dB', '°', 'tr', 'Da',
]);
const SUP: Record<string, string> = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '-': '⁻' };

export const puissToStr = (n: number) => String(n).replace(/./g, (c) => SUP[c] ?? c);

/** Nombre en virgule fixe, séparateur décimal français (FloatToStrF ffFixed). */
export function fixe(x: number, decimales: number): string {
  return x.toFixed(Math.max(0, Math.min(20, decimales))).replace('.', ',');
}

/** FloatToStrF(x, ffGeneral, precision, 0) */
export function general(x: number, precision: number): string {
  if (x === 0) return '0';
  const e = Math.floor(Math.log10(Math.abs(x)));
  let s: string;
  if (e >= precision || e < -5) {
    s = x.toExponential(precision - 1).replace(/\.?0+e/, 'e');
    const [m, ex] = s.split('e');
    const n = parseInt(ex, 10);
    s = m + 'E' + (n < 0 ? '-' : '') + String(Math.abs(n)).padStart(2, '0');
  } else {
    s = x.toPrecision(precision);
    if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
  }
  return s.replace('.', ',');
}

/** AjoutePuissDix */
function puissDix(nom: string, p: number): string {
  if (p === 0) return nom;
  return (p === 1 ? '10 ' : '10' + puissToStr(p) + ' ') + nom;
}

/** Tunite.NomAff : unité affichée pour une valeur multipliée par 10^-p. */
export function nomAff(unite: string, p: number, compose = false): string {
  if (p === 0) return unite;
  let nom = unite;
  if (nom === '') return puissDix('', p).trim();
  if (nom.startsWith('1/')) return puissDix(nom.slice(1), p);
  // unité composée (m/s…) : puissance de dix, sauf pour une unité déduite par Regressi (paramètre),
  // dont le premier symbole reçoit le préfixe (mm/s)
  if (!compose && !/^[A-Za-zµμΩ°]+$/.test(nom)) return puissDix(nom, p);
  const premier = /^[A-Za-zµμΩ°]+/.exec(nom)?.[0] ?? '';
  if (premier === '') return puissDix(nom, p);
  if (!UNITES_DE_BASE.has(premier) && premier.length > 1 && premier[0] in VALEUR_PREFIXE && UNITES_DE_BASE.has(premier.slice(1))) {
    p += VALEUR_PREFIXE[premier[0]];
    nom = nom.slice(1);
  }
  if (p === 0) return nom;
  if (p === 1) return '10 ' + nom;
  const pre = PREFIXES[p];
  return pre ? pre + nom : puissDix(nom, p);
}

/** Tunite.FormatValeurEtUnite (format par défaut, 4 chiffres significatifs) */
export function formatValeurEtUnite(x: number, unite: string, precision = 4): string {
  if (!Number.isFinite(x)) return '';
  const abs = Math.abs(x);
  if (abs === 0) return '0' + (unite ? ' ' + unite : '');
  if (unite === '°C') return fixe(x, precision) + ' °C';
  if (abs <= 1e-18 || abs >= 1e18) {
    let t = general(x, precision);
    const pe = t.indexOf('E');
    if (pe > 0) t = t.slice(0, pe) + '·10' + puissToStr(parseInt(t.slice(pe + 1), 10));
    return t + (unite ? ' ' + unite : '');
  }
  let v = abs;
  let p = 0;
  while (v >= 999 && p < 18) {
    v /= 1000;
    p += 3;
  }
  while (v < 0.999 && p > -18) {
    v *= 1000;
    p -= 3;
  }
  let t = general(v, precision);
  const imax = precision - t.length + 1;
  if (imax > 0 && t.includes(',')) t += '0'.repeat(imax);
  if (x < 0) t = '-' + t;
  let u = nomAff(unite, p);
  if (u !== '') u = u[0] === '1' ? '·' + u : ' ' + u;
  return t + u;
}

export function formatNomEtUnite(nom: string, x: number, unite: string): string {
  return nom + '=' + formatValeurEtUnite(x, unite);
}

const PRECISION_MAX_INCERT = 6;
export const PRECISION_MAX_PARAM = 1e-7;
const CARAC_CORRIGE: Record<string, string> = { '0': '0', '1': '2', '2': '3', '3': '4', '4': '5', '5': '6', '6': '7', '7': '8', '8': '9', '9': '9' };

/**
 * ParamEtPrecision : « a=(4,014 ±0,014) V »
 * @param uniteConnue faux : unité inconnue, affichée « S.I. »
 */
export function paramEtPrecision(
  nom: string, valeur: number, incert: number, unite: string, uniteConnue: boolean, precOK: boolean, cs: ChiffresSignif = 'eduscol',
  uniteDeduite = false,
): string {
  const coeffCS = cs === 'eduscol' ? 1.005 : 1.052;
  let unChiffre = true;
  let expIng = valeur === 0 ? 0 : 3 * Math.floor(Math.log10(Math.abs(valeur)) / 3);
  let coeff = 10 ** -expIng;
  let dec = PRECISION_MAX_INCERT;
  precOK = precOK && Number.isFinite(incert) && incert > 0 && Number.isFinite(valeur) && valeur !== 0;
  if (precOK) {
    const expPrec = Math.floor(Math.log10(incert * coeffCS));
    const expVal = Math.floor(Math.log10(Math.abs(valeur)));
    dec = expVal - expPrec;
    if (cs === 'eduscol') {
      dec++;
      unChiffre = false;
    } else if (cs === 'gum') {
      const premier = Math.floor(incert * 10 ** -expPrec);
      if (premier < 4) {
        dec++;
        unChiffre = false;
      }
    }
    if (dec > PRECISION_MAX_INCERT) dec = PRECISION_MAX_INCERT;
    dec = dec - expVal + expIng;
    if (dec < 0) dec = 0;
  }
  if (!precOK) {
    dec = PRECISION_MAX_INCERT;
    expIng = 0;
    coeff = 1;
  }
  let t = fixe(valeur * coeff, dec);
  if (precOK) {
    const inc = incert * coeff;
    let tp: string;
    if (Math.abs(inc / (valeur * coeff)) > PRECISION_MAX_PARAM) {
      if (cs === 'un') {
        const long = fixe(inc, dec + 1);
        tp = fixe(inc, dec);
        const der = long[long.length - 1];
        if ('1234'.includes(der)) tp = tp.slice(0, -1) + CARAC_CORRIGE[tp[tp.length - 1]];
      } else tp = fixe(inc, dec);
    } else tp = ' ?!';
    t += ' ±' + tp;
  } else t += ' ??';
  let s = '(' + t + ')';
  if (uniteConnue) {
    s += nomAff(unite, expIng, uniteDeduite);
  } else {
    if (expIng !== 0) s += '10' + puissToStr(expIng);
    s += ' S.I.';
  }
  return nom + '=' + s;
}

/** ChainePrec : écart relatif en % */
export function chainePrec(prec: number): string {
  if (!(prec < 1)) return ' ???';
  // un chiffre significatif, comme Regressi, mais sans notation scientifique (« 60 % » et non « 6E1 % »)
  if (prec > 1e-3) return ' ' + String(Number((prec * 100).toPrecision(1))).replace('.', ',') + ' %';
  return ' <0,1%';
}
