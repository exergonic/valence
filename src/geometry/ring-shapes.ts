/**
 * The shape of a system of joined rings (a steroid's four, strychnine's seven,
 * a cage) or of a large ring, from OpenChemLib, for the embedder to start from.
 *
 * Such rings hold one another in shape: which are chairs, which boats, which
 * side of one the next is fused on, all follow from the configuration of the
 * atoms they share. The embedder's own way, the flat drawing lifted into a
 * pucker, knows none of it: strychnine started with rings through each other
 * and GFN2-xTB closed a new bond, and ginkgolide B kept three centres inverted
 * (NOTES.md, 2026-12-26).
 *
 * Only the ring system is asked for, with the atoms bonded to it, never the
 * molecule: how a chain is turned is the embedder's rule (AGENTS.md, Wedges
 * say what leaves the plane). Nothing is trusted: a shape has to have the
 * drawn bonds, no others, and every stereocentre as drawn, or the embedder's
 * own start stands in.
 *
 * It runs in workers of its own (ring-shapes.worker.ts), so that neither the
 * work nor the 1.4 MB of tables is the page's.
 */
import * as OCL from 'openchemlib';
import type { Molecule } from '../mol-parser';
import { molfileOf } from '../chem/read-openchemlib';
import { isMoleculeDrawn } from './bond-integrity';
import type { Vec3 } from '../utils/vec3';

/** The shape relaxed on MMFF94, in place, and its strain (kcal/mol): to tell a
 *  chair from a boat, not for a geometry, which is GFN2-xTB's to find. A ring
 *  MMFF94 has no parameters for keeps the shape it was given, and the last
 *  place. */
function relax(molecule: OCL.Molecule): number {
  try {
    const field = new OCL.ForceFieldMMFF94(molecule, 'MMFF94s');
    field.minimise({ maxIts: 500, gradTol: 0.01, funcTol: 1e-3 });
    return field.getTotalEnergy();
  } catch {
    return Number.MAX_VALUE;
  }
}

/** A shape of the ring system: where its atoms are, in the order of `system`,
 *  and in which directions each one's other neighbours lie. */
export interface RingShape {
  system: number[];
  strain: number;
  atoms: Vec3[];
  /** by ring atom, then by neighbour (Valence's indices) */
  carried: Map<number, Map<number, Vec3>>;
}

/** The parity of every stereocentre, by atom: 1 or 2, anything else for no
 *  centre or one drawn without a wedge, which is free to be either. */
function parities(molecule: OCL.Molecule, count: number): number[] {
  molecule.ensureHelperArrays(OCL.Molecule.cHelperCIP);
  return Array.from({ length: count }, (_, i) => molecule.getAtomCIPParity(i));
}

/**
 * The ring system built once from each seed. OpenChemLib starts from random
 * positions and can end anywhere: a bridgehead inverted (thebaine's rings come
 * out as drawn two times in five), a boat for a chair. What is not the ring
 * system drawn is left out; which to take of the rest is ring-shape-search.ts's.
 * OpenChemLib's tables, of bond lengths and torsions from crystal structures and
 * of MMFF94's parameters, have to be registered first.
 */
export function sampleRingShapes(molecule: Molecule, system: number[], seeds: number[]): RingShape[] {
  const found: RingShape[] = [];
  const inSystem = new Set(system);
  // the system, then the heavy atoms bonded to it, then a hydrogen only where
  // it was drawn with a wedge: the filler's lie where nobody put them
  const attached: number[] = [];
  for (const bond of molecule.bonds) {
    for (const [i, j] of [[bond.atom1Index, bond.atom2Index], [bond.atom2Index, bond.atom1Index]]) {
      if (!inSystem.has(i) || inSystem.has(j) || attached.includes(j)) continue;
      if (molecule.atoms[j].element !== 'H' || bond.stereo) attached.push(j);
    }
  }
  const isH = (i: number) => molecule.atoms[i].element === 'H';
  const members = [...system, ...attached.filter((i) => !isH(i)), ...attached.filter(isH)];
  const index = new Map(members.map((atom, k) => [atom, k]));
  const piece: Molecule = {
    atoms: members.map((i) => molecule.atoms[i]),
    // two attached atoms' own bond is not the system's
    bonds: molecule.bonds.filter((b) => index.has(b.atom1Index) && index.has(b.atom2Index)
      && (inSystem.has(b.atom1Index) || inSystem.has(b.atom2Index)))
      .map((b) => ({ ...b, atom1Index: index.get(b.atom1Index)!, atom2Index: index.get(b.atom2Index)! })),
  };

  try {
    const drawing = OCL.Molecule.fromMolfile(molfileOf(piece, { drawing: true }));
    // Cut short, two different groups can look alike, and the atom between
    // them would be no stereocentre: every atom is given a mass of its own.
    members.forEach((atom, k) => { if (!isH(atom)) drawing.setAtomMass(k, 100 + k); });
    const asDrawn = parities(drawing, members.length);
    for (const seed of seeds) {
      const built = new OCL.ConformerGenerator(seed).getOneConformerAsMolecule(drawing.getCompactCopy());
      if (!built) continue;
      const strain = relax(built);
      const reread = OCL.Molecule.fromMolfile(built.toMolfile());
      const now = parities(reread, members.length);
      if (asDrawn.some((p, i) => (p === 1 || p === 2) && now[i] !== p)) continue;
      // OpenChemLib keeps y and z with their signs turned (read-openchemlib.ts)
      const at = (i: number): Vec3 => [built.getAtomX(i), -built.getAtomY(i), -built.getAtomZ(i)];
      const carried = new Map<number, Map<number, Vec3>>();
      for (const atom of system) {
        const centre = at(index.get(atom)!);
        const towards = (i: number): Vec3 => { const p = at(i); return [p[0] - centre[0], p[1] - centre[1], p[2] - centre[2]]; };
        const others = molecule.bonds.flatMap((b) => (b.atom1Index === atom ? [b.atom2Index] : b.atom2Index === atom ? [b.atom1Index] : []))
          .filter((nb) => !inSystem.has(nb));
        const own = new Map(others.filter((nb) => index.has(nb)).map((nb) => [nb, towards(index.get(nb)!)]));
        // the hydrogens it added, for the filler's
        const added = Array.from({ length: built.getAllConnAtoms(index.get(atom)!) }, (_, n) => built.getConnAtom(index.get(atom)!, n))
          .filter((i) => i >= members.length);
        const filled = others.filter((nb) => !index.has(nb));
        if (added.length !== filled.length) return [];
        filled.forEach((nb, n) => own.set(nb, towards(added[n])));
        carried.set(atom, own);
      }
      const whole: Molecule = {
        atoms: Array.from({ length: built.getAllAtoms() }, (_, i) => ({ element: built.getAtomLabel(i), x: at(i)[0], y: at(i)[1], z: at(i)[2] })),
        bonds: Array.from({ length: built.getAllBonds() }, (_, b) => ({
          atom1Index: built.getBondAtom(0, b), atom2Index: built.getBondAtom(1, b), order: built.getBondOrder(b),
        })),
      };
      if (!isMoleculeDrawn(whole)) continue;
      found.push({ system, strain, atoms: system.map((atom) => at(index.get(atom)!)), carried });
    }
  } catch { /* rings OpenChemLib cannot build: none */ }
  return found;
}
