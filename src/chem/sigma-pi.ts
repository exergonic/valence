/**
 * Which of a molecule's canonical orbitals a chemist calls σ and which π.
 *
 * In a flat molecule the question has an exact answer: reflected through the
 * molecular plane, a σ orbital stays as it is and a π orbital changes sign.
 * In a linear one the half turn about the axis asks the same.
 *
 * A molecule that is neither has no such operation, and strictly no σ and π.
 * What is meant then is local: each atom of a double bond, a ring or a
 * conjugated lone pair has a p orbital at right angles to its bonds, the one
 * the VSEPR picture draws (AtomOrbitals.piDirection), and an orbital is a π by
 * the share those have in it. The share is what is given, not a verdict: the
 * canonical orbitals of a large molecule mix the two. Of the two filled π
 * orbitals of testosterone's enone one stays together, and the other is spread
 * so thin that no orbital is more than a quarter of it (tests/sigma-pi.test.ts).
 */
import type { Molecule } from '../mol-parser';
import { alignToPrincipalAxes } from './extended-huckel/align-principal-axes';
import type { BasisFunction } from './extended-huckel/assign-basis';
import { orbitalCharacter, representationMatrix } from './extended-huckel/irrep-labels';
import type { AtomOrbitals } from './vsepr/assign-orbitals';
import { vecDot, type Vec3 } from '../utils/vec3';

/** Å: every atom this near the plane, or the axis, makes a flat or a linear
 *  molecule. */
const FLAT = 0.05;

interface Orbitals { basis: BasisFunction[]; overlap: number[][]; coefficients: number[][] }

/** Whether any orbital of the molecule can be a π: it is flat or linear, or an
 *  atom of it has a π-type p orbital. */
export function canHavePi(molecule: Molecule, atomOrbitals: AtomOrbitals[]): boolean {
  return molecule.atoms.length > 1 && (flatOperation(molecule) !== null || atomOrbitals.some((a) => a.piDirection));
}

/** For a flat molecule the mirror in its plane, for a linear one the half turn
 *  about its axis, in the frame the orbitals are in; null for any other. */
function flatOperation(molecule: Molecule): number[][] | null {
  const { atoms } = alignToPrincipalAxes(molecule);
  const across = (['x', 'y', 'z'] as const).map((c) => atoms.every((a) => Math.abs(a[c]) < FLAT));
  if (!across.includes(true)) return null;
  return across.map((flat, i) => across.map((_, j) => (i !== j ? 0 : flat ? -1 : 1)));
}

/** Each orbital's share of the atoms' π-type p orbitals, 0 to 1 give or take
 *  what an overlapping basis adds. */
function piShares(molecule: Molecule, atomOrbitals: AtomOrbitals[], { basis, overlap, coefficients }: Orbitals): number[] {
  const { axes } = alignToPrincipalAxes(molecule);
  // the π directions, in the orbitals' frame
  const directions = atomOrbitals.map((a) => [a.piDirection, a.piDirection2]
    .filter((v): v is [number, number, number] => v !== null)
    .map((v) => axes.map((axis) => vecDot(axis, v)) as Vec3));
  // the p shells of those atoms: three functions, one after another
  const shells: { at: number; directions: Vec3[] }[] = [];
  basis.forEach((fn, i) => {
    if (fn.angular === 'p' && (i === 0 || basis[i - 1].angular !== 'p' || basis[i - 1].atomIndex !== fn.atomIndex
      || basis[i - 1].n !== fn.n) && directions[fn.atomIndex].length > 0) shells.push({ at: i, directions: directions[fn.atomIndex] });
  });
  return coefficients.map((c) => {
    let share = 0;
    for (const { at, directions: along } of shells) {
      const members = [at, at + 1, at + 2];
      const sc = members.map((mu) => overlap[mu].reduce((sum, s, nu) => sum + s * c[nu], 0));
      for (const v of along) {
        const part = (values: number[]) => members.reduce((sum, mu, k) => sum + values[k] * vecDot(basis[mu].axis, v), 0);
        share += part(members.map((mu) => c[mu])) * part(sc);
      }
    }
    return share;
  });
}

/**
 * How much of a π each orbital is, 0 to 1: `exact` in a flat or a linear
 * molecule, where it is one or the other.
 */
export function piCharacter(molecule: Molecule, atomOrbitals: AtomOrbitals[], orbitals: Orbitals): { exact: boolean; shares: number[] } {
  const operation = flatOperation(molecule);
  if (!operation) {
    return { exact: false, shares: piShares(molecule, atomOrbitals, orbitals).map((share) => Math.min(1, Math.max(0, share))) };
  }
  const turned = representationMatrix(orbitals.basis, { matrix: operation, permutation: molecule.atoms.map((_, i) => i) });
  return { exact: true, shares: orbitals.coefficients.map((c) => (orbitalCharacter(c, orbitals.overlap, turned) < 0 ? 1 : 0)) };
}
