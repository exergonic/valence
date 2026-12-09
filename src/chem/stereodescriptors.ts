/**
 * The stereodescriptors of a structure: R or S at each stereocentre, E or Z
 * at each stereogenic double bond — the Cahn–Ingold–Prelog names, read from
 * the structure on screen.
 *
 * From the 3D structure, not the sketch: the configuration is what the
 * geometry has, so a double bond turned by hand past 90° reads Z where the
 * sketch said E, and a wedge the user drew is honoured because the structure
 * honours it. OpenChemLib assigns them (AGENTS.md: its one cheminformatics
 * library); CIP's priority rules are notoriously easy to get wrong by hand.
 *
 * Axial chirality is named as CIP names it: an allene's central carbon (two
 * double bonds) is M or P, as is a hindered biaryl's axis; OpenChemLib gives
 * them under the same codes as R/S and E/Z. Where it cannot decide, the
 * descriptor is '?'. A nitrogen is never a stereocentre here: its inversion
 * is fast. Pseudoasymmetric centres (r/s) are not told from R/S.
 */
import * as OCL from 'openchemlib';
import type { Molecule } from '../mol-parser';
import { readWithOpenChemLib } from './read-openchemlib';

export interface Stereocentre {
  /** the same for this centre in every conformer of the molecule: a pick
   *  outlasts a turned bond, and lapses with a different molecule */
  key: string;
  /** Valence's atom index */
  atom: number;
  descriptor: 'R' | 'S' | 'M' | 'P' | '?';
}

export interface StereogenicBond {
  key: string;
  /** Valence's atom indices, the lower first */
  atoms: [number, number];
  descriptor: 'E' | 'Z' | 'M' | 'P' | '?';
}

export interface Stereodescriptors {
  centres: Stereocentre[];
  bonds: StereogenicBond[];
}

/** Every stereocentre and stereogenic bond, in atom order; null when
 *  OpenChemLib cannot read the structure. */
export function stereodescriptors(molecule: Molecule): Stereodescriptors | null {
  const reading = readWithOpenChemLib(molecule);
  if (!reading) return null;
  const { mol, valenceIndex } = reading;
  const M = OCL.Molecule;
  try {
    mol.ensureHelperArrays(M.cHelperCIP);
  } catch {
    return null;
  }
  // A pick's key: the molecule's bond graph — its elements and bonds, no
  // geometry — and the atom's index. A turned bond or a flipped ring keeps
  // both, so the pick survives even a double bond turned from E to Z, which
  // is a different diastereomer to OpenChemLib (its atom codes change, and
  // stripping the stereo flags does not help: it reads them again from the
  // coordinates). A different molecule, or the same one drawn again in
  // another order, lets the pick lapse.
  const graph = `${molecule.atoms.map((a) => a.element).join(',')}|${molecule.bonds.map((b) => `${b.atom1Index}-${b.atom2Index}:${b.order}`).join(',')}`;
  const keyOf = (j: number) => `${graph}#${valenceIndex[j]}`;
  const doubleBonds = (i: number) => molecule.bonds.filter((b) => (b.atom1Index === i || b.atom2Index === i) && b.order === 2).length;

  const centres: Stereocentre[] = [];
  for (let j = 0; j < mol.getAtoms(); j++) {
    const parity = mol.getAtomCIPParity(j);
    if (parity === M.cAtomCIPParityNone) continue;
    const atom = valenceIndex[j];
    const axial = doubleBonds(atom) === 2; // an allene's central carbon
    const descriptor = parity === M.cAtomCIPParityRorM ? (axial ? 'M' : 'R')
      : parity === M.cAtomCIPParitySorP ? (axial ? 'P' : 'S')
        : '?';
    centres.push({ key: keyOf(j), atom, descriptor });
  }

  const bonds: StereogenicBond[] = [];
  for (let b = 0; b < mol.getBonds(); b++) {
    const parity = mol.getBondCIPParity(b);
    if (parity === M.cBondCIPParityNone) continue;
    const [j, k] = [mol.getBondAtom(0, b), mol.getBondAtom(1, b)];
    const atoms = [valenceIndex[j], valenceIndex[k]].sort((x, y) => x - y) as [number, number];
    const double = mol.getBondOrder(b) === 2; // otherwise a biaryl's axis
    const descriptor = parity === M.cBondCIPParityEorP ? (double ? 'E' : 'P')
      : parity === M.cBondCIPParityZorM ? (double ? 'Z' : 'M')
        : '?';
    bonds.push({ key: `${graph}#${atoms[0]}=${atoms[1]}`, atoms, descriptor });
  }

  centres.sort((a, b) => a.atom - b.atom);
  bonds.sort((a, b) => a.atoms[0] - b.atoms[0] || a.atoms[1] - b.atoms[1]);
  return { centres, bonds };
}
