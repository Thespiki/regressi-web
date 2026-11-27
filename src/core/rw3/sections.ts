/**
 * Structure brute d'un fichier .rw3.
 *
 *   EVARISTE REGRESSI WINDOWS 1.0
 *   £N NOM        <- section de 1er niveau, suivie de N lignes
 *   ...
 *   &M NOM        <- sous-section (fenêtres, pages), suivie de M lignes
 *
 * Ce module ne fait que découper le texte ; l'interprétation est dans
 * `document.ts`. Le découpage est réversible à l'identique.
 */

export const SYMB_REG = '£';
export const SYMB_REG2 = '&';

export interface Rw3Section {
  /** '£' (1er niveau) ou '&' (sous-section) */
  level: '£' | '&';
  /** Nombre de lignes annoncé dans l'en-tête */
  count: number;
  /** Nom tel qu'écrit après le nombre (ex. "NOM VAR", "1 PAGE COMMENT" -> "PAGE COMMENT") */
  name: string;
  /** En-tête original (pour réécriture fidèle) */
  rawHeader: string;
  lines: string[];
  subs: Rw3Section[];
}

export interface Rw3Raw {
  header: string;
  sections: Rw3Section[];
  eol: '\r\n' | '\n';
  finalEol: boolean;
  /** Lignes de fin non interprétables (conservées) */
  trailing: string[];
}

const HEADER_RE = /^([£&])(\d+)(.*)$/;

export function parseHeader(line: string): { level: '£' | '&'; count: number; name: string } | null {
  // Regressi tolère un « Â » parasite devant £ (fichier passé en UTF-8).
  if (line.length > 1 && line[0] === 'Â') line = line.slice(1);
  const m = HEADER_RE.exec(line);
  if (!m) return null;
  return { level: m[1] as '£' | '&', count: parseInt(m[2], 10), name: m[3].trim() };
}

export function parseSections(text: string): Rw3Raw {
  const eol: '\r\n' | '\n' = text.includes('\r\n') ? '\r\n' : '\n';
  const finalEol = text.endsWith('\n');
  const all = text.split(/\r?\n/);
  if (finalEol) all.pop();

  const raw: Rw3Raw = { header: all[0] ?? '', sections: [], eol, finalEol, trailing: [] };
  let i = 1;
  let current: Rw3Section | null = null;

  while (i < all.length) {
    const line = all[i];
    const h = parseHeader(line);
    if (!h) {
      // Ligne inattendue : on la garde sans l'interpréter.
      if (current) {
        const target = current.subs.length ? current.subs[current.subs.length - 1] : current;
        target.lines.push(line);
        target.count = Math.max(target.count, target.lines.length);
      } else raw.trailing.push(line);
      i++;
      continue;
    }
    const sec: Rw3Section = {
      level: h.level,
      count: h.count,
      name: h.name,
      rawHeader: line,
      lines: [],
      subs: [],
    };
    i++;
    for (let k = 0; k < h.count && i < all.length; k++, i++) sec.lines.push(all[i]);
    if (h.level === '£') {
      raw.sections.push(sec);
      current = sec;
    } else if (current) {
      current.subs.push(sec);
    } else {
      raw.sections.push(sec);
    }
  }
  return raw;
}

export function serializeSections(raw: Rw3Raw): string {
  const out: string[] = [raw.header];
  const emit = (s: Rw3Section) => {
    out.push(s.rawHeader || `${s.level}${s.lines.length} ${s.name}`);
    for (const l of s.lines) out.push(l);
    for (const sub of s.subs) emit(sub);
  };
  for (const s of raw.sections) emit(s);
  for (const l of raw.trailing) out.push(l);
  return out.join(raw.eol) + (raw.finalEol ? raw.eol : '');
}

/** Crée une section avec un en-tête au format Regressi (`£3 NOM VAR`). */
export function makeSection(level: '£' | '&', name: string, lines: string[], subs: Rw3Section[] = []): Rw3Section {
  return { level, count: lines.length, name, rawHeader: `${level}${lines.length} ${name}`, lines, subs };
}
