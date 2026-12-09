/**
 * What Valence relies on OpenChemLib for, pinned at the version installed:
 * which atoms its bond graph makes equivalent (the ¹H and ¹³C environments)
 * and its stereodescriptors. Nothing it produces is trusted (AGENTS.md), so
 * an upgrade that changes one of these answers fails here first.
 *
 * Molecules from SMILES, through OpenChemLib's own parser; answers a
 * chemist knows.
 */
import { describe, expect, it } from 'vitest';
import * as OCL from 'openchemlib';

const { Molecule } = OCL;

/** Each environment of `atomicNo`, as the number of atoms in it, largest first. */
function environments(smiles: string, atomicNo: number): number[] {
  const mol = Molecule.fromSmiles(smiles);
  mol.addImplicitHydrogens();
  const ids = mol.getDiastereotopicAtomIDs();
  const count = new Map<string, number>();
  for (let i = 0; i < mol.getAllAtoms(); i++) {
    if (mol.getAtomicNo(i) === atomicNo) count.set(ids[i], (count.get(ids[i]) ?? 0) + 1);
  }
  return [...count.values()].sort((a, b) => b - a);
}

function stereocentres(smiles: string): string[] {
  const mol = Molecule.fromSmiles(smiles);
  mol.ensureHelperArrays(Molecule.cHelperCIP);
  const name = { [Molecule.cAtomCIPParityRorM]: 'R', [Molecule.cAtomCIPParitySorP]: 'S' } as Record<number, string>;
  return Array.from({ length: mol.getAtoms() }, (_, i) => mol.getAtomCIPParity(i))
    .filter((p) => p !== Molecule.cAtomCIPParityNone)
    .map((p) => name[p] ?? '?');
}

function doubleBonds(smiles: string): string[] {
  const mol = Molecule.fromSmiles(smiles);
  mol.ensureHelperArrays(Molecule.cHelperCIP);
  const name = { [Molecule.cBondCIPParityEorP]: 'E', [Molecule.cBondCIPParityZorM]: 'Z' } as Record<number, string>;
  return Array.from({ length: mol.getBonds() }, (_, b) => mol.getBondCIPParity(b))
    .filter((p) => p !== Molecule.cBondCIPParityNone)
    .map((p) => name[p] ?? '?');
}

describe('OpenChemLib, as Valence uses it', () => {
  it('is the version these answers were pinned at', () => {
    expect(OCL.version).toBe('9.26.0');
  });

  it('groups the hydrogens into their ¹H environments', () => {
    expect(environments('CCBr', 1)).toEqual([3, 2]); // bromoethane: CH₃, CH₂
    // the CH₂'s two H are enantiotopic, so one signal
    expect(environments('CCO', 1)).toEqual([3, 2, 1]);
    // beside a stereocentre the CH₂'s two H are diastereotopic: two signals
    expect(environments('C[C@@H](Br)CC', 1)).toEqual([3, 3, 1, 1, 1]);
    expect(environments('C1CCCCC1', 1)).toEqual([12]);
    // the bond graph alone: DMF's two N-methyls are one environment, where
    // the slow C–N rotation of the amide makes them two at room temperature
    expect(environments('CN(C)C=O', 1)).toEqual([6, 1]);
  });

  it('groups the carbons into their ¹³C environments', () => {
    expect(environments('C1CCCCC1', 6)).toEqual([6]);
    expect(environments('c1ccccc1C', 6)).toEqual([2, 2, 1, 1, 1]); // toluene: ortho, meta, para, ipso, CH₃
    expect(environments('C[C@@H](Br)CC', 6)).toEqual([1, 1, 1, 1]);
    // isopropyl beside a stereocentre: its two methyls are diastereotopic
    expect(environments('CC(C)[C@@H](C)O', 6)).toEqual([1, 1, 1, 1, 1]);
    expect(environments('CN(C)C=O', 6)).toEqual([2, 1]);
  });

  it('names stereocentres R or S, and double bonds E or Z', () => {
    expect(stereocentres('C[C@@H](Br)CC')).toEqual(['R']);
    expect(stereocentres('C[C@H](Br)CC')).toEqual(['S']);
    // L-alanine is S
    expect(stereocentres('C[C@H](N)C(=O)O')).toEqual(['S']);
    expect(doubleBonds('C/C=C/C')).toEqual(['E']);
    expect(doubleBonds('C/C=C\\C')).toEqual(['Z']);
  });
});
