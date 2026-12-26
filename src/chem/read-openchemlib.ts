/**
 * The structure on screen, read by OpenChemLib — for what its bond graph
 * alone says: the ¹H and ¹³C environments (nmr-environments.ts) and the
 * stereodescriptors (stereodescriptors.ts).
 *
 * The structure goes as a V2000 molfile with its 3D coordinates, so each
 * stereocentre's configuration and each double bond's geometry are the
 * structure's own, not the sketch's. OpenChemLib moves hydrogens to the end of
 * its atom table and stores y and z with their signs flipped (NOTES.md,
 * 2026-12-09), so its atoms are matched back to Valence's by element and
 * position, never by index.
 */
import * as OCL from 'openchemlib';
import type { Molecule } from '../mol-parser';

export interface OpenChemLibReading {
  mol: OCL.Molecule;
  /** OpenChemLib's atom j is Valence's atom valenceIndex[j] */
  valenceIndex: number[];
}

/** Within this (Å) an OpenChemLib atom is the Valence atom at that position:
 *  the molfile carries four decimals. */
const SAME_POSITION = 1e-3;

/** A V2000 molfile of the structure: elements, 3D coordinates, bonds, charges
 *  and radicals — what OpenChemLib needs to read its graph and stereo. Of a
 *  `drawing`, flat, the stereo is in its wedges. */
export function molfileOf(molecule: Molecule, { drawing = false } = {}): string {
  const { atoms, bonds } = molecule;
  const lines = ['', '  Valence', ''];
  lines.push(`${String(atoms.length).padStart(3)}${String(bonds.length).padStart(3)}  0  0${drawing ? '  1' : '  0'}  0  0  0  0  0999 V2000`);
  for (const a of atoms) {
    lines.push(`${a.x.toFixed(4).padStart(10)}${a.y.toFixed(4).padStart(10)}${(drawing ? 0 : a.z).toFixed(4).padStart(10)} ${a.element.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`);
  }
  for (const b of bonds) {
    lines.push(`${String(b.atom1Index + 1).padStart(3)}${String(b.atom2Index + 1).padStart(3)}${String(b.order).padStart(3)}${String((drawing && b.stereo) || 0).padStart(3)}  0  0  0`);
  }
  atoms.forEach((a, i) => {
    if (a.charge) lines.push(`M  CHG  1${String(i + 1).padStart(4)}${String(a.charge).padStart(4)}`);
    // a doublet for one dot; two dots are a carbene, singlet or triplet alike to the graph
    if (a.radical) lines.push(`M  RAD  1${String(i + 1).padStart(4)}${String(a.radical === 2 ? 1 : 2).padStart(4)}`);
  });
  lines.push('M  END');
  return lines.join('\n');
}

/** The structure as OpenChemLib reads it, its atoms matched to Valence's;
 *  null when it cannot read it or an atom finds no partner. */
export function readWithOpenChemLib(molecule: Molecule): OpenChemLibReading | null {
  let mol: OCL.Molecule;
  try {
    mol = OCL.Molecule.fromMolfile(molfileOf(molecule));
    mol.ensureHelperArrays(OCL.Molecule.cHelperNeighbours);
  } catch {
    return null;
  }
  if (mol.getAllAtoms() !== molecule.atoms.length) return null;
  const valenceIndex: number[] = [];
  for (let j = 0; j < mol.getAllAtoms(); j++) {
    const x = mol.getAtomX(j);
    const y = -mol.getAtomY(j);
    const z = -mol.getAtomZ(j);
    const label = mol.getAtomLabel(j);
    const i = molecule.atoms.findIndex((a) => a.element === label
      && Math.abs(a.x - x) < SAME_POSITION && Math.abs(a.y - y) < SAME_POSITION && Math.abs(a.z - z) < SAME_POSITION);
    if (i < 0) return null;
    valenceIndex[j] = i;
  }
  return { mol, valenceIndex };
}
