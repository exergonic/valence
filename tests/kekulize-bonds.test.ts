/**
 * Aromatic bonds (molfile order 4) given single and double bonds before a
 * build. The molfiles are made as one arrives from another program: a
 * structure from SMILES (OpenChemLib's molfile), its aromatic bonds written
 * as order 4 and parsed by the app's own parser.
 */
import { describe, expect, it } from 'vitest';
import * as OCL from 'openchemlib';
import type { Molecule } from '../src/mol-parser';
import { parseMolBlock } from '../src/mol-parser';
import { kekuleBondOrders } from '../src/chem/kekulize-bonds';
import { implicitHydrogenCounts } from '../src/chem/fill-hydrogens';

/** A molfile with every aromatic bond written as order 4, parsed. */
function aromaticMolfile(smiles: string): Molecule {
  const mol = OCL.Molecule.fromSmiles(smiles);
  mol.ensureHelperArrays(OCL.Molecule.cHelperRings);
  const aromatic = Array.from({ length: mol.getBonds() }, (_, b) => mol.isAromaticBond(b));
  const lines = mol.toMolfile().split('\n');
  const counts = lines.findIndex((l) => l.includes('V2000'));
  const atoms = parseInt(lines[counts].slice(0, 3), 10);
  let bond = 0;
  const written = lines.map((line, i) => {
    if (i <= counts + atoms || bond >= aromatic.length) return line;
    return aromatic[bond++] ? `${line.slice(0, 6)}  4${line.slice(9)}` : line;
  });
  return parseMolBlock(written.join('\n'));
}

const withOrders = (molecule: Molecule, orders: number[]): Molecule =>
  ({ ...molecule, bonds: molecule.bonds.map((b, k) => ({ ...b, order: orders[k] })) });

describe('aromatic bonds made single and double', () => {
  it('gives each aromatic system a Kekulé structure, the hydrogens right again', () => {
    const cases: Array<[string, number, number]> = [
      // SMILES, double bonds, hydrogens the filler then adds
      ['c1ccccc1', 3, 6], // benzene
      ['c1ccncc1', 3, 5], // pyridine
      ['c1cc[nH]c1', 2, 5], // pyrrole: the NH single-bonded, its H back
      ['c1ccc2ccccc2c1', 5, 8], // naphthalene
      ['c1ccc2[nH]ccc2c1', 4, 7], // indole
      ['Oc1ccccc1', 3, 6], // phenol: the ring only
    ];
    for (const [smiles, doubles, hydrogens] of cases) {
      const molecule = aromaticMolfile(smiles);
      expect({ smiles, aromatic: molecule.bonds.some((b) => b.order === 4) }).toEqual({ smiles, aromatic: true });
      const orders = kekuleBondOrders(molecule);
      expect({ smiles, placed: orders !== null }).toEqual({ smiles, placed: true });
      expect({ smiles, doubles: orders!.filter((o) => o === 2).length }).toEqual({ smiles, doubles });
      const filled = implicitHydrogenCounts(withOrders(molecule, orders!)).reduce((s, h) => s + h, 0)
        + molecule.atoms.filter((a) => a.element === 'H').length;
      expect({ smiles, hydrogens: filled }).toEqual({ smiles, hydrogens });
      // every carbon in an aromatic ring has exactly one double bond
      molecule.atoms.forEach((atom, i) => {
        const ringBonds = molecule.bonds.map((b, k) => ({ b, k })).filter(({ b }) => b.order === 4 && (b.atom1Index === i || b.atom2Index === i));
        if (atom.element !== 'C' || ringBonds.length === 0) return;
        expect({ smiles, atom: i, doubles: ringBonds.filter(({ k }) => orders![k] === 2).length }).toEqual({ smiles, atom: i, doubles: 1 });
      });
    }
  });

  it('leaves a molecule without aromatic bonds as it is', () => {
    const molecule = parseMolBlock(OCL.Molecule.fromSmiles('C=CC=O').toMolfile());
    expect(kekuleBondOrders(molecule)).toEqual(molecule.bonds.map((b) => b.order));
  });
});
