import { describe, it, expect } from 'vitest';
import { decodeRw3, encodeRw3 } from '../src/core/rw3/charset';
import { parseSections, serializeSections, parseHeader } from '../src/core/rw3/sections';
import { formatDelphiFloat, parseDelphiFloat } from '../src/core/rw3/numbers';
import { AVEC_EXEMPLES, listExamples } from './examples';

const examples = listExamples();

describe('nombres au format Delphi', () => {
  it('écrit comme Regressi', () => {
    expect(formatDelphiFloat(0)).toBe(' 0.00000000000000E+0000');
    expect(formatDelphiFloat(4.01377419215087)).toBe(' 4.01377419215087E+0000');
    expect(formatDelphiFloat(-0.0012)).toBe('-1.20000000000000E-0003');
    expect(formatDelphiFloat(NaN)).toBe('                    Nan');
  });
  it('relit les deux séparateurs décimaux', () => {
    expect(parseDelphiFloat('3,5')).toBe(3.5);
    expect(parseDelphiFloat(' 1.00300000000000E-0002')).toBeCloseTo(0.01003);
  });
});

describe.skipIf(!AVEC_EXEMPLES)('fichiers exemples (structure brute)', () => {
  it('les exemples sont présents', () => {
    expect(examples.length).toBeGreaterThanOrEqual(39);
  });

  for (const ex of examples) {
    it(`${ex.name} : relecture/réécriture à l'octet près`, () => {
      const { text, encoding } = decodeRw3(ex.bytes);
      expect(encoding).toBe('rw3');
      const raw = parseSections(text);
      expect(raw.header).toContain('REGRESSI WINDOWS');
      expect(raw.trailing).toEqual([]);
      const back = encodeRw3(serializeSections(raw));
      expect(Buffer.from(back).equals(Buffer.from(ex.bytes))).toBe(true);
    });

    it(`${ex.name} : chaque section a le bon nombre de lignes`, () => {
      const raw = parseSections(decodeRw3(ex.bytes).text);
      const check = (s: { count: number; lines: string[]; name: string; subs: any[] }) => {
        expect(s.lines.length, s.name).toBe(s.count);
        for (const l of s.lines) expect(parseHeader(l), `${s.name}: ${l}`).toBeNull();
        s.subs.forEach(check);
      };
      raw.sections.forEach(check);
    });
  }
});
