/**
 * The electrostatic potential's colours, and the potential of point charges.
 *
 * The surface itself is the 0.001 au density surface of GFN2-xTB,
 * Hartree–Fock or ωB97X-D, coloured by the density's exact potential, both built in the
 * engine's worker (geometry/esp-surface.ts).
 *
 * `espPotentialAt` is the tests' check on that potential: the electric
 * potential of point charges, V(r) = Σ qᵢ/|r − rᵢ|, with GFN2's atomic dipoles
 * and quadrupoles added — GFN2's own multipole model of its density,
 *
 *   V(r) = Σ qᵢ/R + Σ pᵢ·R/R³ + Σ Θᵢ:RR/R⁵,   R = r − rᵢ
 *
 * with Θ traceless in Buckingham's ½(3xᵢxⱼ − r²δ), the convention xtb prints.
 * Far from the molecule the two must agree (on the surface they part: the
 * clouds overlap there, which a multipole sum cannot see). Units: e/Å, dipoles
 * e·Å, quadrupoles e·Å² (× 332.06 for kcal/mol per unit charge).
 *
 * Color: the textbook diverging map — negative red, neutral green, positive
 * blue — mapped onto a symmetric scale. The scale is percentile-clipped on
 * |V| so a charged species' near-field blow-up cannot wash out the rest of
 * the surface.
 */
import type { Molecule } from '../../mol-parser';

/** Floor on |r − rᵢ| (Å), so `espPotentialAt` is finite everywhere. */
export const ESP_CUTOFF = 0.35;

/** Each atom's own dipole (e·Å, physics convention − → +) and traceless
 *  quadrupole (e·Å², [xx, xy, yy, xz, yz, zz], Buckingham's convention): the
 *  terms of GFN2's multipole expansion beyond the charges, for checking the
 *  exact potential at long range (see the header). */
export interface AtomicMultipoles {
  dipoles: Array<[number, number, number]>;
  quadrupoles: Array<[number, number, number, number, number, number]> | null;
}

/** The electric potential at one point in space: the point charges, plus the
 *  atomic dipoles and quadrupoles when given. */
export function espPotentialAt(
  x: number,
  y: number,
  z: number,
  atoms: Molecule['atoms'],
  charges: number[],
  multipoles: AtomicMultipoles | null = null,
): number {
  let v = 0;
  for (let i = 0; i < atoms.length; i++) {
    const dx = x - atoms[i].x;
    const dy = y - atoms[i].y;
    const dz = z - atoms[i].z;
    const r = Math.max(Math.hypot(dx, dy, dz), ESP_CUTOFF);
    v += charges[i] / r;
    if (multipoles) {
      const [px, py, pz] = multipoles.dipoles[i];
      v += (px * dx + py * dy + pz * dz) / r ** 3;
      if (multipoles.quadrupoles) {
        const [xx, xy, yy, xz, yz, zz] = multipoles.quadrupoles[i];
        v += (xx * dx * dx + yy * dy * dy + zz * dz * dz + 2 * (xy * dx * dy + xz * dx * dz + yz * dy * dz)) / r ** 5;
      }
    }
  }
  return v;
}

export type RGB = [number, number, number];

/** The textbook ESP diverging map on the unit scale: t ∈ [−1, 1] →
 *  red (negative) → green (neutral) → blue (positive), piecewise-linear in
 *  RGB between the three named stops. */
export function espColor(t: number): RGB {
  const x = Math.max(-1, Math.min(1, t));
  if (x <= 0) {
    const f = x + 1; // 0 → red, 1 → green
    return [Math.round(255 * (1 - f)), Math.round(255 * f), 0];
  }
  const f = x; // 0 → green, 1 → blue
  return [0, Math.round(255 * (1 - f)), Math.round(255 * f)];
}

/** The symmetric scale bound for a set of surface potentials: the
 *  `clipPercentile`-th percentile of |V|, so outliers (an ion's near-field)
 *  are clipped while the typical range keeps its resolution. The scale is
 *  symmetric about zero by construction — V is mapped to t = V/Vmax.
 *  Returns 1 when nothing anchors the scale (all-zero potentials). */
export function espVmax(potentials: number[], clipPercentile = 90): number {
  if (potentials.length === 0) return 1;
  const abs = potentials.map(Math.abs).sort((a, b) => a - b);
  const idx = Math.min(abs.length - 1, Math.max(0, Math.floor((clipPercentile / 100) * abs.length)));
  const peak = abs[idx];
  return peak > 1e-9 ? peak : 1;
}

/** An ESP surface: a triangle soup's positions (Å), outward unit normals, and
 *  the potential (e/Å) at each vertex. `vmax` anchors the colour scale;
 *  `vertexCount` = number of vertices (3 per triangle). */
export interface EspSurfaceData {
  positions: Float32Array;
  normals: Float32Array;
  potentials: Float32Array;
  vmax: number;
  vertexCount: number;
}
