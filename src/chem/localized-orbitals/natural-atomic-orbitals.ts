/**
 * Natural atomic orbitals (NAOs): the atomic orbitals a molecule's own density
 * has, one 1s, 2s, 2p … to each atom, whatever basis set it was computed in
 * (Reed, Weinstock & Weinhold, J. Chem. Phys. 1985, 83, 735).
 *
 * Why they are needed. GFN2's basis is nearly minimal: carbon has one 2s and
 * one set of 2p, and a Lewis structure can be read off it directly. def2-SVP
 * gives carbon two 2p sets and a d, and no single basis function is "the 2p".
 * The density says which combination is: the one it fills. The rest — a second
 * 2p, the d — are nearly empty, and are the atom's Rydberg orbitals.
 *
 * The recipe, in the paper's order:
 *
 *  1. On each atom, average the density over a shell's directions (px, py, pz)
 *     so the atom keeps its spherical shape, and diagonalize: the pre-NAOs,
 *     each with an occupancy. The most filled are the core and valence
 *     orbitals (the natural minimal basis); the rest are Rydbergs.
 *  2. Orthogonalize between atoms by occupancy: of two overlapping orbitals
 *     the fuller one keeps its shape and the emptier gives way. The minimal
 *     set goes first, and the Rydbergs are then made orthogonal to it. A plain
 *     Löwdin orthogonalization treats a filled 2p and an empty d alike, and
 *     smears the one over the other: this step is what it lacks.
 *  3. Diagonalize each atom's averaged block once more, so that the orbitals
 *     are natural again after the orthogonalization.
 */
import { jacobiSymmetric, solveGeneralized } from '../../utils/eigen';
import { multiply, multiplyVector, quadratic } from '../../utils/matrix';
import { isAlkaliMetal, isDBlock, period } from '../elements';

/** One function of a contracted, spherical Gaussian basis. */
export interface ShellFunction {
  atomIndex: number;
  /** Angular momentum: 0 s, 1 p, 2 d, 3 f. */
  l: number;
  /** Which of the shell's 2l + 1 directions, in any order that is the same
   *  for every shell. */
  m: number;
}

export interface NaturalAtomicOrbital {
  atomIndex: number;
  l: number;
  m: number;
  kind: 'core' | 'valence' | 'rydberg';
  /** Electrons in it, 0–2 for a closed shell. */
  occupancy: number;
  /** In the basis functions it was built from. */
  coefficients: number[];
}

/** How many core and valence shells of each l an atom has: carbon's are
 *  { core: [1], valence: [1, 1] } — 1s; 2s and 2p. */
export interface MinimalShells {
  core: number[];
  valence: number[];
}

const ALKALINE_EARTHS = new Set(['Be', 'Mg', 'Ca', 'Sr', 'Ba']);

/** The shells def2's effective core potentials stand in for, by period:
 *  through 3d on iodine's row, through 4d on the next. */
const ECP_SHELLS: Record<number, number[]> = { 5: [3, 2, 1], 6: [4, 3, 2] };

/** A main-group element's core and valence shells in a def2 basis; null for a
 *  transition metal, whose valence shell is not an s and three p. */
export function minimalShells(element: string): MinimalShells | null {
  if (isDBlock(element)) return null;
  const row = period(element);
  // carbon's core is 1s; bromine's 1s 2s 3s, 2p 3p and 3d
  const filled = [row - 1, Math.max(0, row - 2), Math.max(0, row - 3)];
  // the first two groups have a valence s alone, as in NBO, and the (n−1)d
  // that is a core shell for bromine is still empty in potassium and calcium
  const sOnly = row === 1 || isAlkaliMetal(element) || ALKALINE_EARTHS.has(element);
  if (sOnly) filled[2] = Math.max(0, row - 4);
  const replaced = ECP_SHELLS[row] ?? [0, 0, 0];
  return { core: filled.map((count, l) => Math.max(0, count - replaced[l])), valence: sOnly ? [1] : [1, 1] };
}

/** A Rydberg emptier than this gives way to the fuller ones before the
 *  weighting. The paper does not give the figure; 0.01 is what reproduces NBO
 *  3.1's occupancies to their last printed digit (NOTES.md, 2026-12-25). */
const NEGLIGIBLE_OCCUPANCY = 1e-2;

/**
 * The NAOs of a density, orthonormal, spanning the basis.
 *
 * `density` is the density matrix over the basis functions (D = 2 C Cᵀ for a
 * closed shell), and `shells` gives each atom's core and valence shells.
 * Null when the basis is linearly dependent, or too small to hold them.
 */
export function naturalAtomicOrbitals(
  basis: ShellFunction[],
  overlap: number[][],
  density: number[][],
  shells: MinimalShells[],
): NaturalAtomicOrbital[] | null {
  // the occupancy of φ = Σ c χ is ⟨φ|ρ|φ⟩ = cᵀ S D S c
  const population = multiply(overlap, multiply(density, overlap));

  // ── 1. pre-NAOs, atom by atom and l by l
  const minimal: Oriented[] = [];
  let rydbergs: Oriented[] = [];
  const start: Oriented[] = basis.map((f, mu) => ({ ...f, weight: 0, vector: unit(basis.length, mu) }));
  for (const subshell of bySubshell(start)) {
    const natural = naturalOrder(subshell, population, overlap);
    if (!natural) return null;
    const { atomIndex, l } = subshell[0][0];
    const kept = (shells[atomIndex].core[l] ?? 0) + (shells[atomIndex].valence[l] ?? 0);
    if (natural.length < kept) return null;
    natural.forEach((directions, rank) => (rank < kept ? minimal : rydbergs).push(...directions));
  }

  // ── 2. orthogonalize between atoms, the fuller orbitals first
  const settled = byOccupancy(minimal, overlap);
  if (!settled) return null;
  if (rydbergs.length > 0) {
    rydbergs = without(rydbergs, settled, overlap);
    const natural = bySubshell(rydbergs).map((subshell) => naturalOrder(subshell, population, overlap));
    if (natural.includes(null)) return null;
    rydbergs = natural.flatMap((ranks) => ranks!.flat());
    const some = rydbergs.filter((o) => o.weight >= NEGLIGIBLE_OCCUPANCY);
    const none = rydbergs.filter((o) => o.weight < NEGLIGIBLE_OCCUPANCY);
    const first = byOccupancy(some, overlap);
    if (!first) return null;
    settled.push(...first);
    const last = byOccupancy(without(none, first, overlap).map((o) => ({ ...o, weight: 1 })), overlap);
    if (!last) return null;
    settled.push(...last);
  }

  // ── 3. natural once more, now in an orthonormal set
  const orbitals: NaturalAtomicOrbital[] = [];
  for (const subshell of bySubshell(settled)) {
    const natural = naturalOrder(subshell, population, overlap)!;
    const { atomIndex, l } = subshell[0][0];
    const core = shells[atomIndex].core[l] ?? 0;
    const valence = shells[atomIndex].valence[l] ?? 0;
    natural.forEach((directions, rank) => {
      const kind = rank < core ? 'core' : rank < core + valence ? 'valence' : 'rydberg';
      for (const { m, vector } of directions) {
        orbitals.push({ atomIndex, l, m, kind, occupancy: quadratic(population, vector, vector), coefficients: vector });
      }
    });
  }
  return orbitals;
}

/** An atomic orbital on its way to being natural: `weight` its occupancy. */
interface Oriented {
  atomIndex: number;
  l: number;
  m: number;
  weight: number;
  vector: number[];
}

/** Group by atom and l: [subshell][radial function][direction]. The set must
 *  list each radial function's directions together. */
function bySubshell(set: Oriented[]): Oriented[][][] {
  const groups = new Map<string, Oriented[][]>();
  for (const o of set) {
    const key = `${o.atomIndex} ${o.l}`;
    const radials = groups.get(key) ?? [];
    groups.set(key, radials);
    const last = radials[radials.length - 1];
    if (last && last.length < 2 * o.l + 1) last.push(o);
    else radials.push([o]);
  }
  return [...groups.values()];
}

/**
 * One atom's functions of one l, recombined into their natural orbitals, the
 * fullest first. The density is averaged over the 2l + 1 directions, so the
 * three 2p of an atom keep one shape between them and the result does not
 * depend on how the molecule is turned.
 */
function naturalOrder(radials: Oriented[][], population: number[][], overlap: number[][]): Oriented[][] | null {
  const directions = radials[0].map((o) => o.m);
  const at = (radial: Oriented[], m: number) => radial.find((o) => o.m === m)!;
  const averaged = (matrix: number[][]) => {
    const applied = radials.map((r) => directions.map((m) => multiplyVector(matrix, at(r, m).vector)));
    return radials.map((r) => radials.map((_, j) =>
      directions.reduce((sum, m, d) => sum + dot(at(r, m).vector, applied[j][d]), 0) / directions.length));
  };
  const solved = solveGeneralized(averaged(population), averaged(overlap));
  if (!solved) return null;
  const { values, vectors } = solved;
  return values.map((_, k) => values.length - 1 - k).map((column) => directions.map((m) => ({
    ...at(radials[0], m),
    weight: Math.max(values[column], 0),
    vector: combine(radials.map((r) => at(r, m).vector), vectors.map((row) => row[column])),
  })));
}

/** Occupancy-weighted symmetric orthogonalization: T = W (W S W)^-1/2, the
 *  orthonormal set nearest the given one with each orbital's change counted
 *  by its occupancy. */
function byOccupancy(set: Oriented[], overlap: number[][]): Oriented[] | null {
  if (set.length === 0) return [];
  const applied = set.map((o) => multiplyVector(overlap, o.vector));
  const weighted = set.map((a) => set.map((b, j) => a.weight * dot(a.vector, applied[j]) * b.weight));
  const { values, vectors } = jacobiSymmetric(weighted, 1e-24);
  if (values[0] <= 0) return null;
  return set.map((o, j) => {
    const share = set.map((a, i) => a.weight * values.reduce((sum, value, k) => sum + vectors[i][k] * vectors[j][k] / Math.sqrt(value), 0));
    return { ...o, vector: combine(set.map((a) => a.vector), share) };
  });
}

/** Each orbital less its projection on an orthonormal set. */
function without(set: Oriented[], orthonormal: Oriented[], overlap: number[][]): Oriented[] {
  const applied = orthonormal.map((o) => multiplyVector(overlap, o.vector));
  return set.map((o) => ({
    ...o,
    vector: combine([o.vector, ...orthonormal.map((u) => u.vector)], [1, ...applied.map((su) => -dot(su, o.vector))]),
  }));
}

const dot = (u: number[], v: number[]) => { let sum = 0; for (let i = 0; i < u.length; i++) sum += u[i] * v[i]; return sum; };

const unit = (n: number, i: number) => Array.from({ length: n }, (_, k) => (k === i ? 1 : 0));

function combine(vectors: number[][], weights: number[]): number[] {
  const out = new Array<number>(vectors[0].length).fill(0);
  vectors.forEach((v, k) => { for (let i = 0; i < out.length; i++) out[i] += weights[k] * v[i]; });
  return out;
}
