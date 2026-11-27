/**
 * Intégration des équations différentielles du mémo et de la modélisation.
 * Port fidèle de CalculDiff12 (gestVar.pas) : Runge-Kutta d'ordre 4 « à la
 * Regressi », un pas par intervalle de mesure, y compris ses particularités
 * (ordre 1 : les pas intermédiaires s'accumulent ; fonctions du système :
 * moyenne pondérée des valeurs aux quatre étapes).
 */

export type TypeEquation = 'diff1' | 'diff2' | 'fonction';

export interface MembreSysteme {
  type: TypeEquation;
  /** id de la grandeur y (ou de la fonction) */
  id: number;
  /** id de y' (diff1 et diff2) */
  idP1?: number;
  /** id de y'' (diff2) */
  idP2?: number;
  /** évalue l'équation (y' = f ou y'' = f, ou la fonction) avec les valeurs courantes imposées */
  f(courant: Map<number, number>, i: number): number;
}

export interface ResultatSysteme {
  /** colonnes calculées par id */
  colonnes: Map<number, Float64Array>;
}

/**
 * @param t   valeurs de la variable d'intégration (première variable)
 * @param idT id de cette variable
 * @param init valeurs initiales y(0) et y'(0) par id de y
 */
export function integrerSysteme(
  membres: MembreSysteme[],
  t: ArrayLike<number>,
  idT: number,
  nmes: number,
  init: Map<number, { y0: number; yp0: number }>,
  debut = 0,
  fin = nmes - 1,
): ResultatSysteme {
  const col = new Map<number, Float64Array>();
  const nouvelle = (id: number | undefined) => {
    if (id !== undefined && !col.has(id)) col.set(id, new Float64Array(nmes).fill(NaN));
  };
  for (const m of membres) {
    nouvelle(m.id);
    nouvelle(m.idP1);
    nouvelle(m.idP2);
  }
  const C = (id: number) => col.get(id)!;
  const courant = new Map<number, number>();

  // Point de départ (calcPoint0) : y(0), y'(0) donnés, la dérivée la plus haute calculée
  for (const m of membres) {
    if (m.type === 'diff1' || m.type === 'diff2') {
      const iv = init.get(m.id)!;
      C(m.id)[debut] = iv.y0;
      if (m.type === 'diff2') C(m.idP1!)[debut] = iv.yp0;
    }
  }
  const charger = (i: number) => {
    courant.clear();
    courant.set(idT, t[i]);
    for (const m of membres) {
      courant.set(m.id, C(m.id)[i]);
      if (m.idP1 !== undefined) courant.set(m.idP1, C(m.idP1)[i]);
    }
  };
  charger(debut);
  for (const m of membres) {
    const z = m.f(courant, debut);
    if (m.type === 'diff2') {
      C(m.idP2!)[debut] = z;
      courant.set(m.idP2!, z);
    } else if (m.type === 'diff1') {
      C(m.idP1!)[debut] = z;
      courant.set(m.idP1!, z);
    } else {
      C(m.id)[debut] = z;
      courant.set(m.id, z);
    }
  }
  // les fonctions du système calculées à t0 servent de valeurs courantes
  for (let i = debut + 1; i <= fin; i++) {
    const t0 = t[i - 1];
    const h2 = (t[i] - t0) / 2;
    const p = new Map<number, number>();
    const fp = new Map<number, number>();
    for (const m of membres) {
      p.set(m.id, C(m.id)[i - 1]);
      if (m.idP1 !== undefined) fp.set(m.id, C(m.idP1)[i - 1]);
    }
    const valP = new Map(p);
    const valPP = new Map(fp);
    const calc = (tt: number, dt: number): { ffp: Map<number, number>; zzp: Map<number, number> } => {
      const ffp = new Map<number, number>();
      const zzp = new Map<number, number>();
      // valeurs courantes de la ligne i, puis valeurs de l'étape
      courant.clear();
      for (const m of membres) {
        courant.set(m.id, C(m.id)[i] ?? NaN);
      }
      courant.set(idT, tt);
      for (const m of membres) {
        if (m.type === 'diff2' || m.idP1 !== undefined) courant.set(m.idP1!, valPP.get(m.id)!);
        courant.set(m.id, valP.get(m.id)!);
      }
      for (const m of membres) {
        const v = m.f(courant, i);
        ffp.set(m.id, v);
        if (m.type === 'diff2') {
          zzp.set(m.id, valPP.get(m.id)!);
          valP.set(m.id, p.get(m.id)! + dt * valPP.get(m.id)!);
          valPP.set(m.id, fp.get(m.id)! + dt * v);
        } else if (m.type === 'diff1') {
          valP.set(m.id, valP.get(m.id)! + dt * v);
        } else valP.set(m.id, v);
      }
      return { ffp, zzp };
    };
    const k1 = calc(t0, h2);
    const k2 = calc(t0 + h2, h2);
    const k3 = calc(t0 + h2, h2 * 2);
    const k4 = calc(t0 + h2 * 2, 0);
    for (const m of membres) {
      const id = m.id;
      const sec = (k1.ffp.get(id)! + 2 * k2.ffp.get(id)! + 2 * k3.ffp.get(id)! + k4.ffp.get(id)!) / 6;
      if (m.type === 'diff2') {
        C(m.idP2!)[i] = sec;
        C(m.idP1!)[i] = C(m.idP1!)[i - 1] + h2 * sec * 2;
        C(id)[i] = C(id)[i - 1] + (h2 * (k1.zzp.get(id)! + 2 * k2.zzp.get(id)! + 2 * k3.zzp.get(id)! + k4.zzp.get(id)!)) / 3;
      } else if (m.type === 'diff1') {
        C(m.idP1!)[i] = sec;
        C(id)[i] = C(id)[i - 1] + h2 * sec * 2;
      } else C(id)[i] = sec;
    }
    if (membres.some((m) => !Number.isFinite(C(m.id)[i]))) {
      for (let j = i + 1; j <= fin; j++) for (const c of col.values()) c[j] = NaN;
      break;
    }
  }
  return { colonnes: col };
}
