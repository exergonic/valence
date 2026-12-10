/**
 * The Kekulé SMILES sent to PubChem and CIR: no aromatic atom left, the same
 * compound, and the double bonds where a chemist puts them. Checked as
 * molecules, not as strings — OpenChemLib writes its own atom order.
 */
import { describe, it, expect } from 'vitest';
import * as OCL from 'openchemlib';
import { kekulizeSmiles } from '../src/chem/kekulize-smiles';

/** The compound a SMILES names, as OpenChemLib's canonical code. */
const compound = (smiles: string) => OCL.Molecule.fromSmiles(smiles).getIDCode();
const doubleBonds = (smiles: string) => (smiles.match(/=/g) ?? []).length;
const aromaticAtom = /\[\d*[a-z]|(?:^|[^A-Z\[])[bcnops]/;

describe('kekulizeSmiles', () => {
  it('passes non-aromatic SMILES through byte-for-byte', async () => {
    const cases = [
      'C', 'CC', 'CCO', 'CC(C)C', 'O=C=O', 'C#N', 'C=C', 'C=CC#C',
      'C/C=C\\C', // stereo forms stay untouched
      'C[C@@H]1CCCC[C@@H]1C', // the explicit-H stereocentres PubChem honours (NOTES.md, 2026-09-24)
      'P(Cl)(Cl)(Cl)(Cl)Cl', 'S(F)(F)(F)(F)(F)F', '[NH4+]',
      '[Sn](C)(C)(C)C', '[Co]', 'Br[Os]', // two-letter elements are not aromatic atoms
    ];
    for (const s of cases) expect(await kekulizeSmiles(s), s).toBe(s);
  });

  it('writes every aromatic system in Kekulé bonds, the same compound', async () => {
    const cases: Array<[string, number]> = [
      ['c1ccccc1', 3], // benzene
      ['c1ccc1', 2], // cyclobutadiene: the reported bug, cyclobutane at PubChem when aromatic
      ['c1ccncc1', 3], // pyridine
      ['c1cc[nH]c1', 2], // pyrrole: the NH takes no double bond
      ['c1cnc[nH]1', 2], // imidazole
      ['c1ccoc1', 2], // furan
      ['c1ccsc1', 2], // thiophene
      ['c1cnccn1', 3], // pyrazine
      ['Cc1ccccc1', 3], // toluene
      ['Nc1ccccc1', 3], // aniline
      ['Oc1ccccc1', 3], // phenol
      ['c1ccc(cc1)-c1ccccc1', 6], // biphenyl
      // fused: left aromatic by the hand-rolled kekulizer, now written out
      ['c1ccc2ccccc2c1', 5], // naphthalene
      ['c1ccc2[nH]ccc2c1', 4], // indole
      ['c1ccc2cccc-2cc1', 5], // azulene
      // charged
      ['c1cc[nH+]cc1', 3], // pyridinium
      ['[cH-]1cccc1', 2], // cyclopentadienyl anion
      ['[cH+]1cccccc1', 3], // tropylium
    ];
    for (const [aromatic, doubles] of cases) {
      const kekule = await kekulizeSmiles(aromatic);
      expect({ aromatic, kekule, left: aromaticAtom.test(kekule) }).toEqual({ aromatic, kekule, left: false });
      expect({ aromatic, same: compound(kekule) === compound(aromatic) }).toEqual({ aromatic, same: true });
      expect({ aromatic, doubles: doubleBonds(kekule) }).toEqual({ aromatic, doubles });
    }
  });

  it('keeps a stereocentre beside an aromatic ring in the bracketed-H form PubChem honours', async () => {
    for (const s of ['C[C@@H](O)c1ccccc1', 'C[C@H](O)c1ccccc1']) {
      const kekule = await kekulizeSmiles(s);
      expect(kekule).toMatch(/\[C@@?H\]/);
      expect(compound(kekule)).toBe(compound(s));
    }
    // the two enantiomers stay two
    expect(compound(await kekulizeSmiles('C[C@@H](O)c1ccccc1'))).not.toBe(compound(await kekulizeSmiles('C[C@H](O)c1ccccc1')));
  });

  it('gives back what it cannot read', async () => {
    expect(await kekulizeSmiles('')).toBe('');
    expect(await kekulizeSmiles('c1ccc')).toBe('c1ccc'); // an unclosed ring
  });
});
