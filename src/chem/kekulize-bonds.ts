/**
 * Aromatic bonds (molfile bond order 4) → single and double bonds.
 *
 * A molfile pasted or dropped into the sketcher can mark its aromatic rings
 * with bond order 4, and JSME keeps them so: its MOL block says 4, and its
 * SMILES writes the ring as query bonds ("C?1?C?C?C?C?C1"), which no service
 * reads. Everything Valence does with a bond reads its order — the hydrogens
 * an atom is missing, its electron domains, its π orbitals — and an order of
 * 4 made benzene's carbons sp with no hydrogens. So before a build, the
 * aromatic bonds are given the single and double bonds of a Kekulé structure,
 * as a chemist drawing the ring would.
 *
 * OpenChemLib places them (AGENTS.md: reading a structure), for any aromatic
 * system it can: the structure is read as it stands (read-openchemlib.ts),
 * its aromatic bonds as OpenChemLib's delocalized ones, and a copy with
 * "delocalized bonds recognized" carries alternating single and double bonds.
 * A ring it cannot place — an odd count of atoms to pair, say — gives null,
 * and the build is refused rather than made from a guess.
 */
import * as OCL from 'openchemlib';
import type { Molecule } from '../mol-parser';
import { readWithOpenChemLib } from './read-openchemlib';

/** The molecule's bond orders, every aromatic bond (order 4) made single or
 *  double; null when a structure with aromatic bonds cannot be placed. A
 *  molecule without aromatic bonds keeps its orders. */
export function kekuleBondOrders(molecule: Molecule): number[] | null {
  const orders = molecule.bonds.map((b) => b.order);
  if (!orders.includes(4)) return orders;
  const reading = readWithOpenChemLib(molecule);
  if (!reading) return null;
  const { mol, valenceIndex } = reading;

  const kekule = new OCL.Molecule(0, 0);
  const copied = new Array<number>(mol.getAllAtoms()).fill(-1);
  try {
    mol.copyMoleculeByAtoms(kekule, new Array<boolean>(mol.getAllAtoms()).fill(true), true, copied);
  } catch {
    return null;
  }
  // Valence's atom → the copy's
  const inCopy = new Map<number, number>();
  valenceIndex.forEach((i, j) => inCopy.set(i, copied[j]));

  for (let k = 0; k < molecule.bonds.length; k++) {
    if (orders[k] !== 4) continue;
    const a = inCopy.get(molecule.bonds[k].atom1Index);
    const b = inCopy.get(molecule.bonds[k].atom2Index);
    let found = -1;
    for (let c = 0; c < kekule.getAllBonds(); c++) {
      const ends = [kekule.getBondAtom(0, c), kekule.getBondAtom(1, c)];
      if (ends.includes(a!) && ends.includes(b!)) found = c;
    }
    if (found < 0 || kekule.getBondType(found) === OCL.Molecule.cBondTypeDelocalized) return null;
    const order = kekule.getBondOrder(found);
    if (order !== 1 && order !== 2) return null;
    orders[k] = order;
  }
  return orders;
}
