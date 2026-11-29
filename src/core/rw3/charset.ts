/**
 * Encodage des fichiers .rw3.
 *
 * Regressi écrit ses fichiers en Windows-1252, mais réutilise une partie des
 * octets 128..188 pour les lettres grecques et les exposants (voir
 * `regutil.pas` : `ecritChaineRW3` / `litLigneWinU`).
 *
 * Différences volontaires avec Regressi (pour que lecture/écriture soient
 * exactement inverses) :
 *  - les octets 123..127 ({ | } ~) restent tels quels (Regressi les remplaçait
 *    par des lettres en lecture, ce qui abîmait les commentaires) ;
 *  - les exposants ⁴ ⁵ ⁹ sont relus comme ils ont été écrits ;
 *  - « ô » est écrit 244 (Regressi l'écrivait 252 = « ü »).
 */

const SPECIAL: Record<number, string> = {
  128: 'α', 129: 'β', 130: 'χ', 131: 'δ', 132: 'ε', 133: 'φ', 134: 'γ',
  135: 'η', 136: 'λ', 138: 'ν', 139: 'π', 140: 'θ', 141: 'ρ', 142: 'σ',
  143: 'τ', 144: 'ω', 147: 'ξ', 148: 'ψ', 149: 'ζ',
  150: 'Δ', 151: 'Φ', 152: 'Γ', 153: 'Λ', 154: 'Π', 155: 'Θ', 156: 'Σ',
  157: 'Ω', 158: 'Ξ', 159: 'Ψ',
  // exposants (ChiffreExpR, MoinsExpR, PlusExpR)
  186: '⁰', 185: '¹', 178: '²', 179: '³', 165: '⁴', 169: '⁵', 172: '⁶',
  173: '⁷', 174: '⁸', 188: '⁹', 170: '⁻', 184: '⁺',
  181: 'µ',
};

// Octets 128..159 non utilisés par Regressi : sens Windows-1252.
const CP1252_HIGH: Record<number, string> = {
  128: '€', 130: '‚', 131: 'ƒ', 132: '„', 133: '…', 134: '†', 135: '‡',
  136: 'ˆ', 137: '‰', 138: 'Š', 139: '‹', 140: 'Œ', 142: 'Ž', 145: '‘',
  146: '’', 147: '“', 148: '”', 149: '•', 150: '–', 151: '—', 152: '˜',
  153: '™', 154: 'š', 155: '›', 156: 'œ', 158: 'ž', 159: 'Ÿ',
};

const DECODE: string[] = new Array(256);
const ENCODE = new Map<string, number>();

for (let b = 0; b < 256; b++) {
  const c = SPECIAL[b] ?? CP1252_HIGH[b] ?? String.fromCharCode(b);
  DECODE[b] = c;
  if (!ENCODE.has(c)) ENCODE.set(c, b);
}
// Caractères Unicode que Regressi convertit à l'écriture.
ENCODE.set('κ', 'k'.charCodeAt(0));
ENCODE.set('ϕ', 133); // variante de phi
ENCODE.set('ϑ', 140);
ENCODE.set('ς', 142);
// Pour les caractères 128..159 de Windows-1252 qui ont été remplacés par des
// lettres grecques, on retombe sur un équivalent ASCII.
const FALLBACK: Record<string, string> = {
  '€': 'E', '‚': ',', 'ƒ': 'f', '„': '"', '…': '...', '†': '+', '‡': '+',
  'ˆ': '^', 'Š': 'S', '‹': '<', 'Œ': 'OE', 'Ž': 'Z', '“': '"', '”': '"',
  '•': '*', '–': '-', '—': '-', '˜': '~', '™': 'TM', 'š': 's', '›': '>',
  'œ': 'oe', 'ž': 'z', 'Ÿ': 'Y', '≤': '<=', '≥': '>=',
};

/** Vrai si les octets forment un texte UTF-8 valide contenant de l'UTF-8 multi-octets. */
export function looksLikeUtf8(bytes: Uint8Array): boolean {
  let multi = false;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b < 0x80) continue;
    let n = 0;
    if ((b & 0xe0) === 0xc0) n = 1;
    else if ((b & 0xf0) === 0xe0) n = 2;
    else if ((b & 0xf8) === 0xf0) n = 3;
    else return false;
    if (i + n >= bytes.length) return false;
    for (let k = 1; k <= n; k++) {
      if ((bytes[i + k] & 0xc0) !== 0x80) return false;
    }
    i += n;
    multi = true;
  }
  return multi;
}

export type Rw3Encoding = 'rw3' | 'utf8';

export function decodeRw3(bytes: Uint8Array): { text: string; encoding: Rw3Encoding } {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return { text: new TextDecoder('utf-8').decode(bytes.subarray(3)), encoding: 'utf8' };
  }
  if (looksLikeUtf8(bytes)) {
    return { text: new TextDecoder('utf-8').decode(bytes), encoding: 'utf8' };
  }
  let out = '';
  const CHUNK = 8192;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const end = Math.min(bytes.length, i + CHUNK);
    let s = '';
    for (let j = i; j < end; j++) s += DECODE[bytes[j]];
    out += s;
  }
  return { text: out, encoding: 'rw3' };
}

export function encodeRw3(text: string): Uint8Array {
  // un seul passage, ASCII recopié directement (les valeurs numériques font l'essentiel des gros fichiers)
  let out = new Uint8Array(text.length + 64);
  let n = 0;
  const ecrire = (b: number) => {
    if (n >= out.length) {
      const plus = new Uint8Array(out.length * 2);
      plus.set(out);
      out = plus;
    }
    out[n++] = b;
  };
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 128) {
      ecrire(c);
      continue;
    }
    // caractère hors du plan de base (paire de substitution)
    const ch = c >= 0xd800 && c < 0xdc00 && i + 1 < text.length ? text.slice(i, ++i + 1) : text[i];
    const b = ENCODE.get(ch);
    if (b !== undefined) {
      ecrire(b);
      continue;
    }
    const fb = FALLBACK[ch];
    if (fb !== undefined) {
      for (const x of fb) ecrire(x.charCodeAt(0));
      continue;
    }
    ecrire('?'.charCodeAt(0));
  }
  return out.slice(0, n);
}
