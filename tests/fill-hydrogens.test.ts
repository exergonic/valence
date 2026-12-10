import { describe, it, expect } from 'vitest';
import { fillMissingHydrogens, implicitHydrogenCounts } from '../src/chem/fill-hydrogens';
import { parseMolBlock } from '../src/mol-parser';

/** Count hydrogens bonded to atom `idx` in a filled molecule. */
function hCount(mol: { atoms: { element: string }[]; bonds: { atom1Index: number; atom2Index: number }[] }, idx: number): number {
  let n = 0;
  for (const b of mol.bonds) {
    const other = b.atom1Index === idx ? b.atom2Index : b.atom2Index === idx ? b.atom1Index : -1;
    if (other >= 0 && mol.atoms[other].element === 'H') n++;
  }
  return n;
}

describe('fillMissingHydrogens', () => {
  it('should add 3 hydrogens to a terminal carbon', () => {
    const mol = {
      atoms: [
        { element: 'C', x: 0, y: 0, z: 0 },
        { element: 'C', x: 1.5, y: 0, z: 0 },
      ],
      bonds: [
        { atom1Index: 0, atom2Index: 1, order: 1 },
      ],
    };
    const result = fillMissingHydrogens(mol);
    const hAtoms = result.atoms.filter((a) => a.element === 'H');
    const hBonds = result.bonds.filter((b) => b.atom1Index === 0 || b.atom2Index === 0);
    expect(hAtoms).toHaveLength(6);
    expect(hBonds).toHaveLength(4);
  });

  it('should add 2 hydrogens to a middle carbon', () => {
    const mol = {
      atoms: [
        { element: 'C', x: 0, y: 0, z: 0 },
        { element: 'C', x: 1.5, y: 0, z: 0 },
        { element: 'C', x: 3.0, y: 0, z: 0 },
      ],
      bonds: [
        { atom1Index: 0, atom2Index: 1, order: 1 },
        { atom1Index: 1, atom2Index: 2, order: 1 },
      ],
    };
    const result = fillMissingHydrogens(mol);
    const hAtoms = result.atoms.filter((a) => a.element === 'H');
    const hBondsFromC1 = result.bonds.filter(
      (b) => {
        const otherIdx = b.atom1Index === 1 ? b.atom2Index : b.atom2Index === 1 ? b.atom1Index : -1;
        return otherIdx >= 0 && result.atoms[otherIdx].element === 'H';
      },
    );
    expect(hAtoms).toHaveLength(8);
    expect(hBondsFromC1).toHaveLength(2);
  });

  it('should not add hydrogens to carbon with 4 single bonds', () => {
    const mol = {
      atoms: [
        { element: 'C', x: 0, y: 0, z: 0 },
        { element: 'F', x: 1, y: 0, z: 0 },
        { element: 'Cl', x: -1, y: 0, z: 0 },
        { element: 'Br', x: 0, y: 1, z: 0 },
        { element: 'I', x: 0, y: -1, z: 0 },
      ],
      bonds: [
        { atom1Index: 0, atom2Index: 1, order: 1 },
        { atom1Index: 0, atom2Index: 2, order: 1 },
        { atom1Index: 0, atom2Index: 3, order: 1 },
        { atom1Index: 0, atom2Index: 4, order: 1 },
      ],
    };
    const result = fillMissingHydrogens(mol);
    expect(result.atoms).toHaveLength(5);
    expect(result.bonds).toHaveLength(4);
  });

  it('should account for double bond order', () => {
    const mol = {
      atoms: [
        { element: 'C', x: 0, y: 0, z: 0 },
        { element: 'O', x: 1.2, y: 0, z: 0 },
      ],
      bonds: [
        { atom1Index: 0, atom2Index: 1, order: 2 },
      ],
    };
    const result = fillMissingHydrogens(mol);
    const hAtoms = result.atoms.filter((a) => a.element === 'H');
    expect(hAtoms).toHaveLength(2);
  });

  it('should not add extra hydrogens to fluorine with 1 bond', () => {
    const mol = {
      atoms: [
        { element: 'F', x: 0, y: 0, z: 0 },
        { element: 'H', x: 1, y: 0, z: 0 },
      ],
      bonds: [
        { atom1Index: 0, atom2Index: 1, order: 1 },
      ],
    };
    const result = fillMissingHydrogens(mol);
    expect(result.atoms).toHaveLength(2);
    expect(result.bonds).toHaveLength(1);
  });

  it('should add hydrogens to bare halogen', () => {
    const mol = {
      atoms: [
        { element: 'Cl', x: 0, y: 0, z: 0 },
      ],
      bonds: [],
    };
    const result = fillMissingHydrogens(mol);
    const hAtoms = result.atoms.filter((a) => a.element === 'H');
    expect(hAtoms).toHaveLength(1);
  });

  it('adds one hydrogen to a carbocation carbon (C+ with two single bonds)', () => {
    // The reported bug: a drawn CH+ was filled with 2 Hs (neutralized)
    // on the local path while PubChem/CIR respected the charge.
    const mol = {
      atoms: [
        { element: 'C', charge: 1, x: 0, y: 0, z: 0 },
        { element: 'C', x: 1.5, y: 0, z: 0 },
        { element: 'N', x: -1.5, y: 0, z: 0 },
      ],
      bonds: [
        { atom1Index: 0, atom2Index: 1, order: 1 },
        { atom1Index: 0, atom2Index: 2, order: 1 },
      ],
    };
    const result = fillMissingHydrogens(mol);
    expect(hCount(result, 0)).toBe(1);
  });

  it('a radical centre takes one hydrogen fewer (the isopropyl radical\'s CH•)', () => {
    // the sketcher's "C•": two single bonds, one hydrogen — not the two of
    // propane's CH₂, which would close the shell the user drew open
    const mol = {
      atoms: [
        { element: 'C', radical: 1 as const, x: 0, y: 0, z: 0 },
        { element: 'C', x: 1.5, y: 0, z: 0 },
        { element: 'C', x: -1.5, y: 0, z: 0 },
      ],
      bonds: [
        { atom1Index: 0, atom2Index: 1, order: 1 },
        { atom1Index: 0, atom2Index: 2, order: 1 },
      ],
    };
    const result = fillMissingHydrogens(mol);
    expect(hCount(result, 0)).toBe(1);
    expect(hCount(result, 1)).toBe(3);
    // a radical anion's carbon: the charge and the dot both count (CH₂•⁻ is
    // isoelectronic with NH₂•, so two hydrogens on a bare C•⁻)
    const radicalAnion = fillMissingHydrogens({ atoms: [{ element: 'C', charge: -1, radical: 1 as const, x: 0, y: 0, z: 0 }], bonds: [] });
    expect(hCount(radicalAnion, 0)).toBe(2);
  });

  it('two dots take two hydrogens (methylcarbene, methylnitrene, dichlorocarbene)', () => {
    // CH₃–C••: the drawn carbene carbon keeps one hydrogen, not ethane's three
    const methylcarbene = fillMissingHydrogens({
      atoms: [{ element: 'C', radical: 2 as const, x: 0, y: 0, z: 0 }, { element: 'C', x: 1.5, y: 0, z: 0 }],
      bonds: [{ atom1Index: 0, atom2Index: 1, order: 1 }],
    });
    expect(hCount(methylcarbene, 0)).toBe(1);
    expect(hCount(methylcarbene, 1)).toBe(3);
    // CH₃–N••: none on the nitrene nitrogen
    const methylnitrene = fillMissingHydrogens({
      atoms: [{ element: 'N', radical: 2 as const, x: 0, y: 0, z: 0 }, { element: 'C', x: 1.5, y: 0, z: 0 }],
      bonds: [{ atom1Index: 0, atom2Index: 1, order: 1 }],
    });
    expect(hCount(methylnitrene, 0)).toBe(0);
    // :CCl₂, not CH₂Cl₂
    const dichlorocarbene = fillMissingHydrogens({
      atoms: [
        { element: 'C', radical: 2 as const, x: 0, y: 0, z: 0 },
        { element: 'Cl', x: 1.7, y: 0, z: 0 },
        { element: 'Cl', x: -1.7, y: 0, z: 0 },
      ],
      bonds: [{ atom1Index: 0, atom2Index: 1, order: 1 }, { atom1Index: 0, atom2Index: 2, order: 1 }],
    });
    expect(hCount(dichlorocarbene, 0)).toBe(0);
  });

  it('adds no hydrogens to ammonium nitrogen', () => {
    const mol = {
      atoms: [
        { element: 'N', charge: 1, x: 0, y: 0, z: 0 },
        { element: 'C', x: 1.5, y: 0, z: 0 },
        { element: 'C', x: -1.5, y: 0, z: 0 },
        { element: 'C', x: 0, y: 1.5, z: 0 },
        { element: 'C', x: 0, y: -1.5, z: 0 },
      ],
      bonds: [
        { atom1Index: 0, atom2Index: 1, order: 1 },
        { atom1Index: 0, atom2Index: 2, order: 1 },
        { atom1Index: 0, atom2Index: 3, order: 1 },
        { atom1Index: 0, atom2Index: 4, order: 1 },
      ],
    };
    expect(hCount(fillMissingHydrogens(mol), 0)).toBe(0);
  });

  it('adds one hydrogen to iminium nitrogen (C=N+ with bond order sum 3)', () => {
    const mol = {
      atoms: [
        { element: 'N', charge: 1, x: 0, y: 0, z: 0 },
        { element: 'C', x: 1.3, y: 0, z: 0 },
        { element: 'C', x: -1.5, y: 0, z: 0 },
      ],
      bonds: [
        { atom1Index: 0, atom2Index: 1, order: 2 },
        { atom1Index: 0, atom2Index: 2, order: 1 },
      ],
    };
    expect(hCount(fillMissingHydrogens(mol), 0)).toBe(1);
  });

  it('adds no hydrogens to alkoxide oxygen or chloride', () => {
    const mol = {
      atoms: [
        { element: 'O', charge: -1, x: 0, y: 0, z: 0 },
        { element: 'C', x: 1.4, y: 0, z: 0 },
        { element: 'Cl', charge: -1, x: 4, y: 0, z: 0 },
      ],
      bonds: [
        { atom1Index: 0, atom2Index: 1, order: 1 },
      ],
    };
    const result = fillMissingHydrogens(mol);
    expect(hCount(result, 0)).toBe(0);
    expect(hCount(result, 2)).toBe(0);
  });

  it('adds no hydrogens to a carbanion carbon with three bonds', () => {
    const mol = {
      atoms: [
        { element: 'C', charge: -1, x: 0, y: 0, z: 0 },
        { element: 'C', x: 1.5, y: 0, z: 0 },
        { element: 'C', x: -1.5, y: 0, z: 0 },
        { element: 'C', x: 0, y: 1.5, z: 0 },
      ],
      bonds: [
        { atom1Index: 0, atom2Index: 1, order: 1 },
        { atom1Index: 0, atom2Index: 2, order: 1 },
        { atom1Index: 0, atom2Index: 3, order: 1 },
      ],
    };
    expect(hCount(fillMissingHydrogens(mol), 0)).toBe(0);
  });

  it('fills a dication by the octet rule, not the neutral count', () => {
    // C²⁺ has Be's two valence electrons and forms two bonds: drawn with two,
    // it takes no hydrogen. (The ±1 table this replaced fell back to the
    // neutral count here and gave it two.)
    const mol = {
      atoms: [
        { element: 'C', charge: 2, x: 0, y: 0, z: 0 },
        { element: 'C', x: 1.5, y: 0, z: 0 },
        { element: 'C', x: -1.5, y: 0, z: 0 },
      ],
      bonds: [
        { atom1Index: 0, atom2Index: 1, order: 1 },
        { atom1Index: 0, atom2Index: 2, order: 1 },
      ],
    };
    expect(hCount(fillMissingHydrogens(mol), 0)).toBe(0);
  });

  it('gives every charge the bonds of its isoelectronic atom', () => {
    // a lone atom of each charge takes its whole bond count in hydrogens
    const lone = (element: string, charge: number) =>
      implicitHydrogenCounts({ atoms: [{ element, charge, x: 0, y: 0, z: 0 }], bonds: [] })[0];
    // every entry of the ±1 table the octet rule replaced (2026-12-09)
    const table: Array<[string, number, number]> = [
      ['B', -1, 4], ['C', 1, 3], ['C', -1, 3], ['N', 1, 4], ['N', -1, 2],
      ['O', 1, 3], ['O', -1, 1], ['F', -1, 0], ['Si', 1, 3], ['Si', -1, 3],
      ['P', 1, 4], ['P', -1, 2], ['S', 1, 3], ['S', -1, 1],
      ['Cl', 1, 2], ['Cl', -1, 0], ['Br', 1, 2], ['Br', -1, 0], ['I', 1, 2], ['I', -1, 0],
    ];
    // and what the table left at the neutral count
    const beyond: Array<[string, number, number]> = [
      ['O', -2, 0], ['S', -2, 0], ['N', -3, 0], // oxide, sulfide, nitride
      ['B', 1, 2], // borinium, BH₂⁺
      ['As', 1, 4], ['Se', -1, 1], ['Te', 1, 3], ['Ge', -1, 3], ['Sb', 1, 4], // arsonium, HSe⁻, TeH₃⁺
      ['H', 1, 0], ['H', -1, 0], // a proton, a hydride
    ];
    for (const [element, charge, hydrogens] of [...table, ...beyond]) {
      expect(`${element}${charge > 0 ? '+' : ''}${charge}: ${lone(element, charge)}`).toBe(`${element}${charge > 0 ? '+' : ''}${charge}: ${hydrogens}`);
    }
  });

  it('respects a JSME carbocation end to end: M CHG block -> one H on C+', () => {
    // The local path parses the sketch mol block then fills Hs. This is
    // the reported case: a cyclic iminium whose ring CH+ must keep a
    // single hydrogen.
    const jsmeMol = `JME

  5  5  0  0  0  0  0  0  0  0999 V2000
    0.0000    1.0000    0.0000 N   0  0  0  0  0  0  0  0  0  0  0  0
    1.2000    0.4000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
    0.7000   -0.9000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
   -0.7000   -0.9000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
   -1.2000    0.4000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
  1  5  2  0  0  0  0
  1  2  1  0  0  0  0
  2  3  1  0  0  0  0
  3  4  1  0  0  0  0
  4  5  1  0  0  0  0
M  CHG  1   2   1
M  END
`;
    const parsed = parseMolBlock(jsmeMol);
    expect(parsed.atoms[1].charge).toBe(1);
    const filled = fillMissingHydrogens(parsed);
    expect(hCount(filled, 1)).toBe(1);
  });

  it('gives a metal or a noble gas no hydrogens it was not drawn with', () => {
    // Na is sodium, not NaH; Sn is tin, not SnH4; Xe and Ni stay bare.
    // Each sits on a methyl so the carbon still shows the filler working.
    for (const metal of ['Na', 'Mg', 'Al', 'Sn', 'Ni', 'Xe', 'He']) {
      const mol = {
        atoms: [
          { element: 'C', x: 0, y: 0, z: 0 },
          { element: metal, x: 2, y: 0, z: 0 },
        ],
        bonds: [{ atom1Index: 0, atom2Index: 1, order: 1 }],
      };
      const filled = fillMissingHydrogens(mol);
      expect(hCount(filled, 1), metal).toBe(0);
      expect(hCount(filled, 0), metal).toBe(3);
    }
  });

  it('fills the semimetals to their textbook hydrides (GeH4, AsH3, H2Te)', () => {
    for (const [element, h] of [['Ge', 4], ['As', 3], ['Te', 2], ['B', 3], ['Si', 4]] as const) {
      const filled = fillMissingHydrogens({ atoms: [{ element, x: 0, y: 0, z: 0 }], bonds: [] });
      expect(hCount(filled, 0), element).toBe(h);
    }
  });
});
