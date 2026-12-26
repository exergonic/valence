/**
 * One orbital's surface, from any engine that can evaluate it: the field on a
 * grid around the atoms that hold it, the level, the march, and each vertex's
 * normal from the analytic ∇ψ — the grid is not consulted for direction, for
 * the reason given in marchMoField.
 *
 * Two engines feed it: GFN2-xTB (gfn2-refine.worker.ts) and Hartree–Fock
 * or ωB97X-D
 * (def2-single-point.worker.ts), each through its own `orbitalValues`.
 */
import { levelForFraction } from '../chem/extended-huckel/mo-surface';
import { marchSignedField } from '../utils/march-tetrahedra';
import { gridAround, occGridPoints, occPoints, windAlongNormals } from './esp-surface';

const ANGSTROM_PER_BOHR = 0.529177210903;

/** An orbital sampled on a grid (Å), ψ in bohr^-3/2. */
export interface OrbitalGrid {
  values: Float32Array;
  origin: [number, number, number];
  dimensions: [number, number, number];
  spacing: number;
  peak: number;
}

/** A request for one orbital's surface at one level. */
export interface OrbitalSurfaceRequest {
  /** The run whose basis the coefficients are in. */
  key: number;
  /** Names the orbital for the field cache ("alpha:5"). */
  orbital: string;
  /** Its coefficients, as the run gave its orbitals. */
  coefficients: number[];
  /** The atoms it lives on (a share above a few percent): the box. */
  atoms: number[];
  /** A percentile of the orbital's own weight, or an absolute amplitude. */
  mode: 'percentile' | 'absolute';
  value: number;
}

/** The surface, in the molecule's coordinates — what the renderer draws. */
export interface OrbitalSurface {
  positions: Float32Array;
  normals: Float32Array;
  phases: Float32Array;
  vertexCount: number;
  isovalue: number;
}

/** Grid points per field at most; 216 000 points cost ~40 ms under GFN2. */
const ORBITAL_GRID_POINTS = 300_000;
/** How far past its atoms an orbital is sampled (Å): GFN2's valence STO-nG
 *  functions reach further than the Slater set's at the lowest level offered. */
const ORBITAL_PAD = 3.5;
/** Fields kept, so that a new level re-marches one already sampled. */
const FIELDS_KEPT = 8;

type Atoms = Array<{ x: number; y: number; z: number }>;
/** An engine's evaluation of an orbital at points (its own matrices): row 0
 *  is ψ and, when the gradient is asked for, rows 1–3 are ∂x, ∂y, ∂z. The
 *  grid needs ψ alone, and def2-SVP, a larger basis, is several times
 *  quicker without the rest. */
export type OrbitalValues = (points: any, coefficients: any, gradient: boolean) => any;

function engineVector(M: any, values: number[]): any {
  const v = M.Vec.create(values.length);
  values.forEach((x, i) => v.set(i, x));
  return v;
}

function orbitalGrid(M: any, orbitalValues: OrbitalValues, atoms: Atoms, request: OrbitalSurfaceRequest, fields: Map<string, OrbitalGrid>): OrbitalGrid {
  const cached = fields.get(request.orbital);
  if (cached) return cached;
  const held = request.atoms.length > 0 ? request.atoms.map((i) => atoms[i]) : atoms;
  const lo = [0, 1, 2].map((c) => Math.min(...held.map((a) => [a.x, a.y, a.z][c])) - ORBITAL_PAD);
  const hi = [0, 1, 2].map((c) => Math.max(...held.map((a) => [a.x, a.y, a.z][c])) + ORBITAL_PAD);
  const box = gridAround(lo, hi, ORBITAL_GRID_POINTS);
  const points = occGridPoints(M, box);
  const coefficients = engineVector(M, request.coefficients);
  const out = orbitalValues(points, coefficients, false);
  const values = new Float32Array(box.count);
  let peak = 0;
  for (let i = 0; i < box.count; i++) {
    const v = out.get(0, i) as number;
    values[i] = v;
    peak = Math.max(peak, Math.abs(v));
  }
  for (const matrix of [points, out, coefficients]) matrix.delete?.();
  const grid: OrbitalGrid = { values, origin: box.origin, dimensions: box.dimensions, spacing: box.spacing, peak };
  if (fields.size >= FIELDS_KEPT) fields.clear();
  fields.set(request.orbital, grid);
  return grid;
}

/** The surface in the coordinates of `atoms` (Å), which are the ones the
 *  engine's basis sits on. `fields` caches the sampled orbitals of one run. */
export function traceOrbital(
  M: any, orbitalValues: OrbitalValues, atoms: Atoms, request: OrbitalSurfaceRequest, fields: Map<string, OrbitalGrid>,
): OrbitalSurface {
  const grid = orbitalGrid(M, orbitalValues, atoms, request, fields);
  const level = request.mode === 'percentile' ? levelForFraction(grid, request.value) : request.value;
  const sheets = marchSignedField(grid, level, () => [0, 0, 0]);
  const vertexCount = sheets.positions.length / 3;
  const normals = new Float32Array(sheets.positions.length);
  if (vertexCount > 0) {
    const points = occPoints(M, sheets.positions.map((x) => x / ANGSTROM_PER_BOHR));
    const coefficients = engineVector(M, request.coefficients);
    const out = orbitalValues(points, coefficients, true);
    for (let v = 0; v < vertexCount; v++) {
      const g = [out.get(1, v), out.get(2, v), out.get(3, v)] as number[];
      const length = Math.hypot(g[0], g[1], g[2]) || 1;
      // outward: down the gradient on the positive sheet, up it on the negative
      const outward = -sheets.phases[v];
      for (let c = 0; c < 3; c++) normals[3 * v + c] = (outward * g[c]) / length;
    }
    for (const matrix of [points, out, coefficients]) matrix.delete?.();
    windAlongNormals(sheets.positions, normals, sheets.phases);
  }
  return {
    positions: Float32Array.from(sheets.positions), normals, phases: new Float32Array(sheets.phases), vertexCount, isovalue: level,
  };
}
