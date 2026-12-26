/**
 * The dipole moment, ready to draw: the density's own, from GFN2-xTB,
 * Hartree–Fock or ωB97X-D, about the molecule's centre of mass.
 *
 * The engines give it about the coordinate origin. For a neutral molecule the
 * origin does not matter; for an ion it does, so the dipole is moved to the
 * centre of mass (standard atomic weights, see assign-mass.ts), the usual
 * convention that keeps an ion's well-defined: p_com = p_origin − Q·r_com.
 * Units: e·Å inside, Debye outside (1 e·Å = 4.80320427 D).
 *
 * The physics vector points from the δ− end toward the δ+ end. The
 * rendered arrow uses the CHEMISTRY convention (arrowhead at δ−), so
 * `vector` is −p̂; the UI says so in one line because half the audience
 * has seen the physics convention.
 */
import type { Molecule } from '../../mol-parser';
import { ATOMIC_MASS } from '../assign-mass';

/** 1 e·Å = 4.80320427 D. */
const EA_TO_DEBYE = 4.80320427;

export interface DipoleResult {
  /** The physics dipole p in e·Å, pointing δ− → δ+.
   *  Tests check this; the renderer does not. */
  physics: [number, number, number];
  /** Rendered arrow direction: unit vector, δ+ → δ− — exactly −p̂. */
  vector: [number, number, number];
  /** Center of mass (Å), the dipole's origin — where the arrow sits. */
  com: [number, number, number];
  /** Magnitude in Debye. */
  debye: number;
}

/** The centre of mass (Å), standard atomic weights — the dipole's origin. An
 *  element the table does not know contributes 0 (see assign-mass.ts). */
function centreOfMass(molecule: Molecule): [number, number, number] {
  let totalMass = 0;
  for (const a of molecule.atoms) totalMass += ATOMIC_MASS[a.element] ?? 0;
  const com: [number, number, number] = [0, 0, 0];
  if (totalMass > 0) {
    for (const a of molecule.atoms) {
      const m = ATOMIC_MASS[a.element] ?? 0;
      com[0] += (m * a.x) / totalMass;
      com[1] += (m * a.y) / totalMass;
      com[2] += (m * a.z) / totalMass;
    }
  }
  return com;
}

/**
 * A density's dipole, given about the coordinate origin in debye, moved to the
 * centre of mass. GFN2-xTB's is its full one (what xtb prints as "full"):
 * water 2.28 D, experiment 1.85 D, where its Mulliken charges alone give
 * 1.59 D.
 */
export function dipoleAboutCentreOfMass(
  molecule: Molecule,
  aboutOriginDebye: [number, number, number],
): DipoleResult {
  const com = centreOfMass(molecule);
  const netCharge = molecule.atoms.reduce((sum, a) => sum + (a.charge ?? 0), 0);
  const physics: [number, number, number] = [0, 1, 2].map(
    (k) => aboutOriginDebye[k] / EA_TO_DEBYE - netCharge * com[k],
  ) as [number, number, number];
  // a vanishing dipole has no direction (the renderer draws nothing for it)
  const norm = Math.hypot(physics[0], physics[1], physics[2]);
  const vector: [number, number, number] =
    norm > 1e-12 ? [-physics[0] / norm, -physics[1] / norm, -physics[2] / norm] : [0, 0, 0];
  return { physics, vector, com, debye: norm * EA_TO_DEBYE };
}
