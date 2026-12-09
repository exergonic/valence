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
 * The structure is read by OpenChemLib as it stands on screen
 * (read-openchemlib.ts), so each stereocentre's configuration is the
 * geometry's.
 */
import type { Molecule } from '../mol-parser';
import { readWithOpenChemLib } from './read-openchemlib';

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

/** The environments of the hydrogens and the carbons, each in order of its
 *  first atom; null when OpenChemLib cannot read the structure. */
export function nmrEnvironments(molecule: Molecule): NmrEnvironments | null {
  const reading = readWithOpenChemLib(molecule);
  if (!reading) return null;
  const { mol, valenceIndex } = reading;
  let ids: string[];
  try {
    ids = mol.getDiastereotopicAtomIDs();
  } catch {
    return null;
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
