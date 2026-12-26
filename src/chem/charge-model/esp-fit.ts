/**
 * CHELPG charges: the point charges, one per nucleus, whose potential comes
 * closest (least squares) to the molecule's own electrostatic potential on a
 * regular grid of points around it, with the total held to the net charge.
 * Breneman & Wiberg, J. Comput. Chem. 11, 361 (1990).
 *
 * They are the answer to "which point charges best reproduce the ESP surface?"
 * — so of all the charge sets they come closest to adding up to it, and to the
 * dipole. The price is the buried atoms: a carbon wrapped in its hydrogens is
 * barely seen from outside, so its charge is poorly determined and swings with
 * conformation. The regular grid is there to tame part of that: a fit on
 * shells around each atom (Merz–Kollman's) also swings with how the shells
 * happen to fall.
 *
 * One grid, one table of radii and one fit for every method, so two methods'
 * charges differ by their densities alone. The grid and radii are Gaussian
 * 09's, point for point (tests/charge-sets.test.ts).
 *
 * Units: Å for positions, the potential in e/Å (the app's ESP unit), charges in
 * e — V = Σ q/r closes without a constant.
 */

import { atomicNumber } from '../elements';

/** The grid's spacing, and how far from the nearest nucleus it reaches (Å). */
const CHELPG_SPACING = 0.3;
const CHELPG_REACH = 2.8;

/**
 * How near a nucleus a point may come (Å): Breneman and Wiberg's radii, by
 * period, as Gaussian 09 has them through argon. It has none beyond; those
 * elements keep the third period's 2.0, close to the van der Waals radius of
 * all but the alkali and alkaline-earth metals, which a compound holds as much
 * smaller ions.
 */
function chelpgRadius(element: string): number {
  const z = atomicNumber(element);
  if (z <= 2) return 1.45;
  if (z <= 6) return 1.5;
  if (z <= 10) return 1.7;
  return 2.0;
}

/**
 * The fitting points (flat x, y, z): a regular grid centred on the molecule,
 * each point kept when it is outside every atom and within reach of one. It
 * lies along the axes the atoms are given in, so an atom's charge depends on
 * them, by thousandths of an e: the callers give the principal axes.
 */
export function chelpgPoints(atoms: Array<{ element: string; x: number; y: number; z: number }>): number[] {
  const radii = atoms.map((a) => chelpgRadius(a.element));
  const axis = (coordinates: number[]) => {
    const low = Math.min(...coordinates), high = Math.max(...coordinates);
    const count = Math.floor((high - low + 2 * CHELPG_REACH) / CHELPG_SPACING + 1e-9) + 2;
    return Array.from({ length: count }, (_, i) => (low + high) / 2 + (i - (count - 1) / 2) * CHELPG_SPACING);
  };
  const xs = axis(atoms.map((a) => a.x)), ys = axis(atoms.map((a) => a.y)), zs = axis(atoms.map((a) => a.z));
  const points: number[] = [];
  for (const x of xs) {
    for (const y of ys) {
      for (const z of zs) {
        let nearest = Infinity;
        const outside = atoms.every((a, i) => {
          const r = Math.sqrt((x - a.x) ** 2 + (y - a.y) ** 2 + (z - a.z) ** 2);
          nearest = Math.min(nearest, r);
          return r >= radii[i];
        });
        if (outside && nearest <= CHELPG_REACH) points.push(x, y, z);
      }
    }
  }
  return points;
}

/**
 * The least-squares charges: minimise Σᵢ (Vᵢ − Σⱼ qⱼ/rᵢⱼ)² with Σⱼ qⱼ = net
 * charge, by a Lagrange multiplier — one (n+1)×(n+1) linear solve.
 */
export function fitChargesToPotential(
  atoms: Array<{ x: number; y: number; z: number }>,
  points: number[],
  potentials: number[],
  netCharge: number,
): number[] {
  const n = atoms.length;
  const A = Array.from({ length: n + 1 }, () => new Array<number>(n + 2).fill(0));
  for (let p = 0; p < potentials.length; p++) {
    const inverse = atoms.map((a) =>
      1 / Math.hypot(points[3 * p] - a.x, points[3 * p + 1] - a.y, points[3 * p + 2] - a.z));
    for (let j = 0; j < n; j++) {
      for (let k = 0; k < n; k++) A[j][k] += inverse[j] * inverse[k];
      A[j][n + 1] += inverse[j] * potentials[p];
    }
  }
  for (let j = 0; j < n; j++) { A[j][n] = 1; A[n][j] = 1; }
  A[n][n + 1] = netCharge;
  return solveAugmented(A).slice(0, n);
}

/** Gaussian elimination with partial pivoting on an augmented matrix. */
function solveAugmented(A: number[][]): number[] {
  const n = A.length;
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let row = col + 1; row < n; row++) if (Math.abs(A[row][col]) > Math.abs(A[pivot][col])) pivot = row;
    [A[col], A[pivot]] = [A[pivot], A[col]];
    for (let row = col + 1; row < n; row++) {
      const factor = A[row][col] / A[col][col];
      for (let k = col; k <= n; k++) A[row][k] -= factor * A[col][k];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let row = n - 1; row >= 0; row--) {
    let sum = A[row][n];
    for (let k = row + 1; k < n; k++) sum -= A[row][k] * x[k];
    x[row] = sum / A[row][row];
  }
  return x;
}
