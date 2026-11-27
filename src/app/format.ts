/** Affichage des nombres comme Regressi : 4 chiffres significatifs, virgule décimale. */
export function formatNombre(x: number, chiffres = 4): string {
  if (x === undefined || x === null || Number.isNaN(x)) return '';
  if (!Number.isFinite(x)) return x > 0 ? '∞' : '-∞';
  if (x === 0) return (0).toFixed(Math.max(0, chiffres - 1)).replace('.', ',');
  const a = Math.abs(x);
  let s: string;
  if (a >= 1e-4 && a < 1e6) s = x.toPrecision(chiffres);
  else {
    const [m, e] = x.toExponential(chiffres - 1).split('e');
    s = `${m}E${e.startsWith('+') ? e.slice(1) : e}`;
  }
  return s.replace('.', ',');
}

/** Graduation d'axe : nombre court sans zéros inutiles. */
export function formatGraduation(x: number, pas: number): string {
  if (Math.abs(x) < pas * 1e-9) return '0';
  const dec = Math.max(0, -Math.floor(Math.log10(pas) + 1e-9));
  const a = Math.abs(x);
  if (a >= 1e5 || a < 1e-4) {
    return x.toExponential(2).replace(/\.?0+e/, 'e').replace('.', ',').replace('e+', 'E').replace('e', 'E');
  }
  return x.toFixed(Math.min(dec, 10)).replace('.', ',');
}

/** Pas « rond » pour une étendue donnée (1, 2, 5 × 10^n). */
export function pasRond(etendue: number, nbMax: number): number {
  if (!(etendue > 0)) return 1;
  const brut = etendue / nbMax;
  const p = Math.pow(10, Math.floor(Math.log10(brut)));
  const r = brut / p;
  return (r <= 1 ? 1 : r <= 2 ? 2 : r <= 2.5 ? 2.5 : r <= 5 ? 5 : 10) * p;
}

/** Lecture d'un nombre saisi : virgule ou point, préfixes SI. */
export function lireNombre(s: string): number {
  const t = s.trim().replace(',', '.');
  if (t === '') return NaN;
  const m = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)\s*([yzafpnµμmkMGTPEZY])?$/.exec(t);
  if (!m) return NaN;
  const pref: Record<string, number> = {
    y: 1e-24, z: 1e-21, a: 1e-18, f: 1e-15, p: 1e-12, n: 1e-9, 'µ': 1e-6, 'μ': 1e-6, m: 1e-3,
    k: 1e3, M: 1e6, G: 1e9, T: 1e12, P: 1e15, E: 1e18, Z: 1e21, Y: 1e24,
  };
  return Number(m[1]) * (m[2] ? pref[m[2]] : 1);
}
