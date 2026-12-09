/**
 * The ¹H and ¹³C environments of a structure: which hydrogens, and which
 * carbons, the bond graph makes equivalent — one signal each in the NMR
 * spectrum when every exchange is fast.
 *
 * Why the graph and not the 3D point group. A frozen conformer's symmetry is
 * not what NMR sees: bromoethane's conformer is Cs, yet rotation about C–C is
 * far faster than the NMR time-scale, so its three methyl hydrogens give one
 * signal. Equivalence is topicity: homotopic and enantiotopic atoms are
 * equivalent (ethanol's CH₂), diastereotopic ones are not (the CH₂ beside
 * 2-bromobutane's stereocentre gives two signals). That is the bond graph
 * with its stereocentres, and OpenChemLib reads it (AGENTS.md: its one
 * cheminformatics library). Its "diastereotopic atom IDs" give every atom,
 * hydrogens included, a code that two atoms share exactly when they are
 * equivalent in this sense; its per-atom symmetry ranks leave hydrogens out
 * (NOTES.md, 2026-12-09).
 *
 * The graph answer is the fast-exchange limit, and that is what it says:
 * DMF's two N-methyls are one environment here, where the slow rotation about
 * the amide's partial double bond makes them two at room temperature — what
 * is slower than the NMR time-scale is a lesson of its own.
 *
 * The structure goes to OpenChemLib as a molfile with its 3D coordinates, so
 * each stereocentre's configuration is read from the geometry on screen.
 * OpenChemLib moves hydrogens to the end of its atom table and flips y and z,
 * so its atoms are matched back to Valence's by element and position, never
 * by index.
 */
import * as OCL from 'openchemlib';
import type { Molecule } from '../mol-parser';

export interface NmrEnvironment {
  /** OpenChemLib's code for it: the same in every conformer of the molecule,
   *  so a pick outlasts a turned bond or a flipped ring */
  id: string;
  /** the atoms in it (Valence's indices), ascending */
  atoms: number[];
  /** the atoms they sit on, for a hydrogen environment; the atoms
   *  themselves for a carbon one */
  on: number[];
}

export interface NmrEnvironments {
  proton: NmrEnvironment[];
  carbon: NmrEnvironment[];
}

/** Within this (Å) an OpenChemLib atom is the Valence atom at that position:
 *  the molfile carries four decimals. */
const SAME_POSITION = 1e-3;

/** A V2000 molfile of the structure: elements, 3D coordinates, bonds, charges
 *  and radicals — what OpenChemLib needs to read its graph and stereo. */
function molfileOf(molecule: Molecule): string {
  const { atoms, bonds } = molecule;
  const lines = ['', '  Valence', ''];
  lines.push(`${String(atoms.length).padStart(3)}${String(bonds.length).padStart(3)}  0  0  0  0  0  0  0  0999 V2000`);
  for (const a of atoms) {
    lines.push(`${a.x.toFixed(4).padStart(10)}${a.y.toFixed(4).padStart(10)}${a.z.toFixed(4).padStart(10)} ${a.element.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`);
  }
  for (const b of bonds) {
    lines.push(`${String(b.atom1Index + 1).padStart(3)}${String(b.atom2Index + 1).padStart(3)}${String(b.order).padStart(3)}  0  0  0  0`);
  }
  atoms.forEach((a, i) => {
    if (a.charge) lines.push(`M  CHG  1${String(i + 1).padStart(4)}${String(a.charge).padStart(4)}`);
    // a doublet for one dot; two dots are a carbene, singlet or triplet alike to the graph
    if (a.radical) lines.push(`M  RAD  1${String(i + 1).padStart(4)}${String(a.radical === 2 ? 1 : 2).padStart(4)}`);
  });
  lines.push('M  END');
  return lines.join('\n');
}

/** The environments of the hydrogens and the carbons, each in order of its
 *  first atom; null when OpenChemLib cannot read the structure. */
export function nmrEnvironments(molecule: Molecule): NmrEnvironments | null {
  let mol: OCL.Molecule;
  let ids: string[];
  try {
    mol = OCL.Molecule.fromMolfile(molfileOf(molecule));
    ids = mol.getDiastereotopicAtomIDs();
  } catch {
    return null;
  }
  if (mol.getAllAtoms() !== molecule.atoms.length) return null;

  // OpenChemLib's atom → Valence's, by element and position (y and z flipped)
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

  const neighbour = (i: number): number => {
    const bond = molecule.bonds.find((b) => b.atom1Index === i || b.atom2Index === i);
    return bond ? (bond.atom1Index === i ? bond.atom2Index : bond.atom1Index) : i;
  };
  const gather = (element: string): NmrEnvironment[] => {
    const byId = new Map<string, number[]>();
    for (let j = 0; j < mol.getAllAtoms(); j++) {
      const i = valenceIndex[j];
      if (molecule.atoms[i].element !== element) continue;
      byId.set(ids[j], [...(byId.get(ids[j]) ?? []), i]);
    }
    return [...byId.entries()]
      .map(([id, atoms]) => {
        const sorted = atoms.sort((a, b) => a - b);
        const on = element === 'H' ? [...new Set(sorted.map(neighbour))].sort((a, b) => a - b) : sorted;
        return { id, atoms: sorted, on };
      })
      .sort((a, b) => a.on[0] - b.on[0] || a.atoms[0] - b.atoms[0]);
  };
  return { proton: gather('H'), carbon: gather('C') };
}
