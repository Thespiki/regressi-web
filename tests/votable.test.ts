import { describe, expect, it } from 'vitest';
import { jourJulienISO, lireVotable, sexagesimal } from '../src/core/io/votable';

const XML = `<?xml version="1.0" encoding="UTF-8"?>
<vot:VOTABLE version="1.3" xmlns:vot="http://www.ivoa.net/xml/VOTable/v1.3">
 <vot:RESOURCE>
  <vot:PARAM ID="targetname" name="Target" datatype="char" value="Mars"/>
  <vot:PARAM ID="framecentre" name="Centre" datatype="char" value="Soleil"/>
  <vot:TABLE>
   <vot:FIELD name="Target" datatype="char" arraysize="*"/>
   <vot:FIELD name="Date" datatype="char" arraysize="*"><vot:DESCRIPTION>Date (ISO)</vot:DESCRIPTION></vot:FIELD>
   <vot:FIELD name="RA" datatype="char" unit="&quot;h:m:s&quot;"/>
   <vot:FIELD name="DEC" datatype="char" unit="&quot;d:m:s&quot;"/>
   <vot:FIELD name="x" datatype="double" unit="au"><vot:DESCRIPTION>Abscisse</vot:DESCRIPTION></vot:FIELD>
   <vot:FIELD name="y" datatype="double" unit="au"/>
   <vot:FIELD name="Dist. obs" datatype="double" unit="au"/>
   <vot:DATA><vot:TABLEDATA>
    <vot:TR><vot:TD>Mars</vot:TD><vot:TD>2024-03-01T00:00:00.000</vot:TD><vot:TD>21 30 00.0</vot:TD><vot:TD>-15 30 00</vot:TD><vot:TD>1.2</vot:TD><vot:TD>-0.5</vot:TD><vot:TD>2.1</vot:TD></vot:TR>
    <vot:TR><vot:TD>Mars</vot:TD><vot:TD>2024-03-11T12:00:00.000</vot:TD><vot:TD>22 00 00.0</vot:TD><vot:TD>-14 00 00</vot:TD><vot:TD>1.25</vot:TD><vot:TD>-0.4</vot:TD><vot:TD>2.05</vot:TD></vot:TR>
   </vot:TABLEDATA></vot:DATA>
  </vot:TABLE>
 </vot:RESOURCE>
</vot:VOTABLE>`;

describe('VOTable (éphémérides IMCCE)', () => {
  it('sexagésimal et date ISO', () => {
    expect(sexagesimal('-15 30 00')).toBeCloseTo(-15.5, 10);
    expect(sexagesimal('12°30′36″')).toBeCloseTo(12.51, 10);
    expect(jourJulienISO('2000-01-01T12:00:00')).toBeCloseTo(2451545, 6);
  });

  it('lit les champs, la date en jours et les angles', () => {
    const doc = lireVotable(XML);
    expect(doc.variables.map((v) => v.nom)).toEqual(['t', 'RA', 'DEC', 'x', 'y', 'Distobs']);
    expect(doc.variables.map((v) => v.unite)).toEqual(['jour', '°', '°', 'ua', 'ua', 'ua']);
    const p = doc.pages[0];
    expect(p.nmes).toBe(2);
    expect(p.valeurs[0][1]).toBeCloseTo(10.5, 10);
    expect(p.valeurs[1][0]).toBeCloseTo(322.5, 10); // 21 h 30 = 322,5°
    expect(p.valeurs[2][1]).toBeCloseTo(-14, 10);
    expect(p.valeurs[4][1]).toBeCloseTo(-0.4, 10);
    expect(p.commentaire).toBe('Mars - Soleil');
    expect(doc.memoGrandeurs).toContain("'x=Abscisse");
    const g = doc.fenetres[0];
    expect(g.subs.find((s) => s.name === 'X')?.lines).toEqual(['x']);
    expect(g.subs.find((s) => s.name === 'ORTHO')?.lines).toEqual(['1']);
  });

  it('refuse un XML qui n\'est pas une VOTable', () => {
    expect(() => lireVotable('<?xml version="1.0"?><html></html>')).toThrow(/VOTable/);
  });
});
