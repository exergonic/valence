/**
 * Hartree–Fock or ωB97X-D, both in the def2-SVP basis, at a structure exactly
 * as displayed — one single point, run when the user asks for it, never a
 * geometry engine. From its density: the ESP surface as the textbook draws it,
 * the CHELPG and CM5 charges, the dipole, and the orbitals the Localized view
 * lists, in their natural atomic orbitals (natural-atomic-orbitals.ts), and
 * draws. The two methods differ in the SCF alone; everything after it is one
 * code, so their numbers differ by their theory.
 *
 * Why these two (NOTES.md, 2026-11-10, 11-11 and 12-25): GFN2-xTB's density
 * gets some ESPs qualitatively wrong — Br₂'s quadrupole is reversed, so its
 * σ-holes are missing — and its dipoles fall out of experiment's order.
 * Hartree–Fock has the σ-holes and the order, and overshoots dipoles by a
 * similar margin each time (its familiar over-polarisation). ωB97X-D adds
 * electron correlation, which takes most of that overshoot away, at two to
 * three times the time.
 *
 * The engine is GFN2's own (load-occ.ts), in a worker started the first time
 * its method is asked for. Iodine and beyond carry the def2 effective core
 * potential, which OCC handles (the potential's nuclei and the dipole count
 * each such atom at Z less its core electrons).
 */
import type { Molecule } from '../mol-parser';
import { atomicNumber, groundStateMultiplicity, isDBlock, isLanthanide, lowestMultiplicity } from '../chem/elements';
import { dispersionEnergy } from '../chem/dispersion';
import { cm5Corrections, cm5Covers, hirshfeldCharges, sphericalDensity, type RadialDensity } from '../chem/charge-model/cm5';
import { chelpgPoints, fitChargesToPotential } from '../chem/charge-model/esp-fit';
import { alignToPrincipalAxes } from '../chem/extended-huckel/align-principal-axes';
import type { CanonicalOrbitals, SpinOrbitals } from '../chem/canonical-orbitals';
import { naturalBasis, naturalSpace, type NaturalBasis, type NaturalSpace, type ShellFunction } from '../chem/localized-orbitals/natural-atomic-orbitals';
import { allowThreads, loadOcc } from './load-occ';
import { densitySurface, occPoints, type DensityGrid } from './esp-surface';
import { traceOrbital, type OrbitalGrid, type OrbitalSurface, type OrbitalSurfaceRequest } from './orbital-surface';

const ANGSTROM_PER_BOHR = 0.529177210903;
const DEBYE_PER_E_BOHR = 2.541746473;
const EV_PER_HARTREE = 27.211386245988;

/** The basis, by its name in OCC's data. */
const BASIS = 'def2-svp';

/** The methods that share this basis and everything after the SCF. */
export type Def2Method = 'hf' | 'wb97xd';

/** Points per call into the engine: its basis values for a block are points ×
 *  basis functions doubles, so a whole 400 000-point grid at once would ask
 *  for hundreds of megabytes. */
const POINTS_PER_BLOCK = 8192;

export interface Def2EspSurface {
  positions: Float32Array;
  normals: Float32Array;
  /** The exact potential at each vertex, e/Å. */
  potentials: Float32Array;
  vertexCount: number;
}

export interface Def2SinglePoint {
  method: Def2Method;
  /** The total energy, Eh; ωB97X-D's with its dispersion term. */
  energy: number;
  /** Closed shell (RHF, RKS) or not (UHF, UKS). */
  restricted: boolean;
  multiplicity: number;
  basisFunctions: number;
  /** The density's dipole about the coordinate origin, Debye, in the
   *  molecule's axes (GFN2's convention: p + Q·r for an ion). */
  dipole: [number, number, number];
  /** Fitted to the density's potential, as GFN2's set is to GFN2's (e). */
  chelpg: number[];
  /** Hirshfeld charges, with free atoms by the same method (e); null when a
   *  free atom's SCF gives nothing. */
  hirshfeld: number[] | null;
  /** Hirshfeld plus the CM5 correction (e). */
  cm5: number[] | null;
  surface: Def2EspSurface | null;
  /** Every canonical orbital, for the Delocalized view. */
  canonical: CanonicalOrbitals;
  /** What to describe them in; null for a transition metal. */
  naturalBasis: NaturalBasis | null;
  /** The same in natural atomic orbitals, for the Localized view; null for an open shell or a
   *  transition metal, whose orbitals it takes from GFN2 (render/rebuild.ts). */
  orbitals: NaturalSpace | null;
  /** Names the run, for `orbitalSurface`. */
  key: number;
  /** The whole run, wall clock. */
  seconds: number;
}

/** The structure as the engine's Molecule and its def2-SVP basis. */
function basisFor(M: any, molecule: Molecule) {
  const positions = M.Mat3N.create(molecule.atoms.length);
  molecule.atoms.forEach((a, i) => { positions.set(0, i, a.x); positions.set(1, i, a.y); positions.set(2, i, a.z); });
  const occMolecule = new M.Molecule(M.IVec.fromArray(molecule.atoms.map((a) => atomicNumber(a.element))), positions);
  const basis = M.AOBasis.load(occMolecule.atoms(), BASIS);
  // def2's d and f shells are spherical (five d, seven f); OCC loads them
  // Cartesian unless told, which is another basis — six d per shell, energies
  // millihartrees from every other program's def2-SVP
  basis.setPure(true);
  return basis;
}

/** The SCF itself: restricted for a singlet, unrestricted otherwise. `wfn` is
 *  null when it gives no energy. */
function runScf(M: any, method: Def2Method, molecule: Molecule, netCharge: number, multiplicity: number) {
  const basis = basisFor(M, molecule);
  const theory = method === 'hf' ? new M.HartreeFock(basis) : new M.DFT('wb97x-d', basis);
  const kind = multiplicity === 1 ? M.SpinorbitalKind.Restricted : M.SpinorbitalKind.Unrestricted;
  const scf = method === 'hf' ? new M.HartreeFockSCF(theory, kind) : new M.KohnShamSCF(theory, kind);
  scf.setChargeMultiplicity(netCharge, multiplicity);
  const energy: number = scf.run();
  return { basis, theory, energy, wfn: Number.isFinite(energy) ? scf.wavefunction() : null };
}

/** Which atom, l and direction each basis function is; a shell's directions
 *  follow one another, 2l + 1 of them. */
function shellFunctions(basis: any): ShellFunction[] {
  const atoms = basis.aoAtoms();
  const l = basis.aoAngularMomenta();
  const functions: ShellFunction[] = [];
  while (functions.length < basis.nbf()) {
    const first = functions.length;
    for (let m = 0; m < 2 * l.get(first) + 1; m++) functions.push({ atomIndex: atoms.get(first), l: l.get(first), m });
  }
  atoms.delete?.();
  l.delete?.();
  return functions;
}

/** The run's orbitals in plain arrays. An open shell's come as two blocks of
 *  rows, the spin with FEWER electrons first: what the engine calls alpha is β
 *  here, α being the one the unpaired electrons are in. */
function canonicalOrbitals(basis: any, theory: any, wfn: any, multiplicity: number): CanonicalOrbitals {
  const n = basis.nbf();
  const S = theory.overlapMatrix();
  const C = wfn.coefficients();
  const energies = wfn.orbitalEnergies();
  const engineOrbitals = wfn.molecularOrbitals;
  const count = C.cols();
  const block = (which: 0 | 1, occupied: number): SpinOrbitals => ({
    energies: Array.from({ length: count }, (_, k) => energies.get(which * count + k) * EV_PER_HARTREE),
    coefficients: Array.from({ length: count }, (_, k) => Array.from({ length: n }, (_, mu) => C.get(which * n + mu, k))),
    occupied,
  });
  const fewer = block(0, engineOrbitals.numAlpha);
  const orbitals: CanonicalOrbitals = {
    basis: shellFunctions(basis),
    overlap: Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => S.get(i, j))),
    ...(multiplicity === 1 ? { alpha: fewer, beta: null }
      : { alpha: block(1, engineOrbitals.numAlpha + multiplicity - 1), beta: fewer }),
  };
  for (const matrix of [S, C, energies, engineOrbitals]) matrix.delete?.();
  return orbitals;
}

function openShellNaturalBasis(molecule: Molecule, { basis, overlap, alpha, beta }: CanonicalOrbitals): NaturalBasis | null {
  if (!beta) return null;
  return naturalBasis(molecule, basis, overlap,
    [alpha, beta].map(({ coefficients, occupied }) => ({ coefficients: coefficients.slice(0, occupied), electronsEach: 1 })));
}

/** The whole run, SCF and surface, in Coulomb-and-exchange builds of the
 *  probe below. Hartree–Fock: 10–16 for every main-group molecule above 100
 *  basis functions measured, in Node and in the browser (NOTES.md, 2026-11-11),
 *  so 14. ωB97X-D builds a second, long-range exchange and integrates its
 *  functional on a grid: 18 for benzene, so 20 (NOTES.md, 2026-12-26). */
const RUN_PER_PROBE: Record<Def2Method, number> = { hf: 14, wb97xd: 20 };
/** A transition-metal complex's SCF takes several times the iterations of a
 *  main-group molecule's: NiCl₄²⁻ (UHF) ran 114 s against 35 s estimated
 *  without this. One measurement, so a provisional factor. */
const D_BLOCK_SCF_FACTOR = 3;
/** What a small molecule costs whatever its builds: the grids, the surface,
 *  and the free atoms its Hirshfeld charges need. */
const RUN_OVERHEAD_SECONDS: Record<Def2Method, number> = { hf: 0.5, wb97xd: 1.5 };

/**
 * How long the single point of this structure will take on this machine, in
 * seconds — what the 15 s gate weighs. Its cost is the SCF's two-electron
 * work, so one Coulomb-and-exchange build of the molecule's own basis is timed
 * (with its overlap matrix standing in for a density) and scaled; an open
 * shell builds both spins'. Null when the engine cannot set the molecule up.
 */
export async function def2Seconds(method: Def2Method, molecule: Molecule, locateFile?: (path: string) => string): Promise<number | null> {
  const M = await loadOcc(locateFile);
  try {
    const hf = new M.HartreeFock(basisFor(M, molecule));
    const probe = new M.MolecularOrbitals();
    probe.kind = M.SpinorbitalKind.Restricted;
    probe.densityMatrix = hf.overlapMatrix();
    const started = performance.now();
    hf.coulombAndExchangeMatrices(probe).delete?.();
    const build = (performance.now() - started) / 1000;
    const spins = (molecule.multiplicity ?? lowestMultiplicity(molecule.atoms)) === 1 ? 1 : 2;
    const metal = molecule.atoms.some((a) => isDBlock(a.element)) ? D_BLOCK_SCF_FACTOR : 1;
    return RUN_PER_PROBE[method] * spins * metal * build + RUN_OVERHEAD_SECONDS[method];
  } catch {
    return null;
  }
}

/** The total density at `count` points from the engine's answer: a closed
 *  shell's is one row per point; an open shell's is the α density of every
 *  point, then the β density of every point, and the ESP is drawn on the sum. */
function totalDensity(mat: any, count: number): number[] {
  const open = mat.rows() === 2 * count;
  const out = new Array<number>(count);
  for (let i = 0; i < count; i++) out[i] = mat.get(i, 0) + (open ? mat.get(count + i, 0) : 0);
  mat.delete?.();
  return out;
}

/** The density at points (flat, bohr), block by block. */
function densityAt(M: any, wfn: any, pointsBohr: number[]): number[] {
  const n = pointsBohr.length / 3;
  const out: number[] = [];
  for (let start = 0; start < n; start += POINTS_PER_BLOCK) {
    const block = pointsBohr.slice(3 * start, 3 * Math.min(n, start + POINTS_PER_BLOCK));
    const at = occPoints(M, block);
    out.push(...totalDensity(wfn.electronDensity(at, 0), block.length / 3));
    at.delete?.();
  }
  return out;
}

/** The total density's gradient at points (flat, bohr), x, y, z per point:
 *  the engine's analytic one (its columns are ρ, ∂x, ∂y, ∂z; an open shell's
 *  rows are α then β). */
function densityGradientAt(M: any, wfn: any, pointsBohr: number[]): number[] {
  const n = pointsBohr.length / 3;
  const out: number[] = [];
  for (let start = 0; start < n; start += POINTS_PER_BLOCK) {
    const block = pointsBohr.slice(3 * start, 3 * Math.min(n, start + POINTS_PER_BLOCK));
    const count = block.length / 3;
    const at = occPoints(M, block);
    const rho = wfn.electronDensity(at, 1);
    const open = rho.rows() === 2 * count;
    for (let i = 0; i < count; i++) {
      for (let c = 1; c <= 3; c++) out.push(rho.get(i, c) + (open ? rho.get(count + i, c) : 0));
    }
    rho.delete?.();
    at.delete?.();
  }
  return out;
}

/** The density on the grid, x fastest, block by block. */
function densityOnGrid(M: any, wfn: any, grid: DensityGrid): Float32Array {
  const values = new Float32Array(grid.count);
  const [nx, ny] = grid.dimensions;
  for (let start = 0; start < grid.count; start += POINTS_PER_BLOCK) {
    const end = Math.min(grid.count, start + POINTS_PER_BLOCK);
    const block: number[] = [];
    for (let index = start; index < end; index++) {
      const gx = index % nx, gy = Math.floor(index / nx) % ny, gz = Math.floor(index / (nx * ny));
      block.push(
        (grid.origin[0] + gx * grid.spacing) / ANGSTROM_PER_BOHR,
        (grid.origin[1] + gy * grid.spacing) / ANGSTROM_PER_BOHR,
        (grid.origin[2] + gz * grid.spacing) / ANGSTROM_PER_BOHR,
      );
    }
    const at = occPoints(M, block);
    totalDensity(wfn.electronDensity(at, 0), end - start).forEach((rho, k) => { values[start + k] = rho; });
    at.delete?.();
  }
  return values;
}

/** The exact potential at points (flat, bohr), Eh/e. */
function potentialAt(M: any, wfn: any, pointsBohr: number[]): number[] {
  const out: number[] = [];
  const n = pointsBohr.length / 3;
  for (let start = 0; start < n; start += POINTS_PER_BLOCK) {
    const block = pointsBohr.slice(3 * start, 3 * Math.min(n, start + POINTS_PER_BLOCK));
    const at = occPoints(M, block);
    const phi = wfn.electricPotential(at);
    for (let i = 0; i < block.length / 3; i++) out.push(phi.get(i));
    phi.delete?.();
    at.delete?.();
  }
  return out;
}

/** CHELPG charges, on the grid GFN2's take: laid along the principal axes, so
 *  the two methods' differ by their potentials alone. */
function chelpgCharges(molecule: Molecule, netCharge: number, potentialAtBohr: (points: number[]) => number[]): number[] {
  const { atoms, axes, origin } = alignToPrincipalAxes(molecule);
  const points = chelpgPoints(atoms);
  const inMolecule: number[] = [];
  for (let p = 0; p < points.length; p += 3) {
    for (let c = 0; c < 3; c++) {
      inMolecule.push((origin[c] + points[p] * axes[0][c] + points[p + 1] * axes[1][c] + points[p + 2] * axes[2][c]) / ANGSTROM_PER_BOHR);
    }
  }
  // Eh/e to the app's e/Å
  const potentials = potentialAtBohr(inMolecule).map((v) => v / ANGSTROM_PER_BOHR);
  return fitChargesToPotential(atoms, points, potentials, netCharge);
}

/** The free atoms, by method and element: computed once per worker. */
const freeAtoms = new Map<string, RadialDensity | null>();

/** A neutral atom in its ground state at the same level of theory, spherically
 *  averaged — Hirshfeld's reference atom. An atom with an effective core
 *  potential lacks its core here as it does in the molecule. */
function freeAtomDensity(M: any, method: Def2Method, element: string): RadialDensity | null {
  const key = `${method}:${element}`;
  if (!freeAtoms.has(key)) {
    let density: RadialDensity | null = null;
    try {
      const { wfn } = runScf(M, method, { atoms: [{ element, x: 0, y: 0, z: 0 }], bonds: [] }, 0, groundStateMultiplicity(element));
      density = wfn && sphericalDensity((points) => densityAt(M, wfn, Array.from(points)));
    } catch {
      density = null; // the engine could not converge the atom on its own
    }
    freeAtoms.set(key, density);
  }
  return freeAtoms.get(key)!;
}

/** Hirshfeld charges of the density, or null without a free atom to share by.
 *  A lanthanide's 4f shell takes its free atom half a minute or more to
 *  converge, so a molecule holding one goes without. */
function hirshfeldOf(M: any, method: Def2Method, atoms: Molecule['atoms'], netCharge: number, wfn: any): number[] | null {
  if (!cm5Covers(atoms) || atoms.some((a) => isLanthanide(a.element))) return null;
  const free = atoms.map((a) => freeAtomDensity(M, method, a.element));
  if (!free.every((f): f is RadialDensity => f !== null)) return null;
  const bohr = atoms.map((a) => ({ x: a.x / ANGSTROM_PER_BOHR, y: a.y / ANGSTROM_PER_BOHR, z: a.z / ANGSTROM_PER_BOHR }));
  return hirshfeldCharges(bohr, free, (points) => densityAt(M, wfn, Array.from(points)), netCharge).charges;
}

/**
 * The single point: restricted for a singlet, unrestricted otherwise, at the
 * structure's own charge and the spin the app gives it (its own, or the
 * lowest the electron count allows). Null when the SCF gives no energy.
 */
export async function def2SinglePoint(method: Def2Method, molecule: Molecule, locateFile?: (path: string) => string): Promise<Def2SinglePoint | null> {
  const M = await loadOcc(locateFile);
  const started = performance.now();
  const atoms = molecule.atoms;
  const netCharge = atoms.reduce((sum, a) => sum + (a.charge ?? 0), 0);
  const multiplicity = molecule.multiplicity ?? lowestMultiplicity(atoms);
  const restricted = multiplicity === 1;
  const { basis, theory, energy, wfn } = runScf(M, method, molecule, netCharge, multiplicity);
  if (!wfn) return null;

  const mu = wfn.dipoleMoment();
  const dipole = [0, 1, 2].map((c) => mu.get(c) * DEBYE_PER_E_BOHR) as [number, number, number];
  mu.delete?.();

  const chelpg = chelpgCharges(molecule, netCharge, (points) => potentialAt(M, wfn, points));
  const hirshfeld = hirshfeldOf(M, method, atoms, netCharge, wfn);
  const correction = cm5Corrections(atoms);

  const soup = densitySurface(atoms, {
    densityOnGrid: (grid) => densityOnGrid(M, wfn, grid),
    densityAt: (points) => densityAt(M, wfn, points),
    potentialAt: (points) => potentialAt(M, wfn, points),
    densityGradientAt: (points) => densityGradientAt(M, wfn, points),
  });
  const surface = soup && {
    positions: Float32Array.from(soup.positions),
    normals: soup.normals,
    potentials: Float32Array.from(soup.potentials),
    vertexCount: soup.vertexCount,
  };

  const canonical = canonicalOrbitals(basis, theory, wfn, multiplicity);
  const orbitals = restricted ? naturalSpace(molecule, { ...canonical, ...canonical.alpha }) : null;
  kept = { key: nextKey++, basis, atoms, fields: new Map() };
  return {
    method,
    // the engine's ωB97X-D stops at the functional; its dispersion is added here
    energy: method === 'wb97xd' ? energy + dispersionEnergy(atoms) : energy,
    restricted,
    multiplicity,
    basisFunctions: basis.nbf(),
    dipole,
    chelpg,
    hirshfeld,
    cm5: hirshfeld && hirshfeld.map((q, a) => q + correction[a]),
    surface,
    canonical,
    naturalBasis: orbitals ?? openShellNaturalBasis(molecule, canonical),
    orbitals,
    key: kept.key,
    seconds: (performance.now() - started) / 1000,
  };
}

/** The basis of the latest run, for `orbitalSurface`, and the orbital fields
 *  already sampled in it. */
let kept: { key: number; basis: any; atoms: Molecule['atoms']; fields: Map<string, OrbitalGrid> } | null = null;
let nextKey = 1;

/** One orbital's surface, its coefficients in the run's def2-SVP functions;
 *  null when that run is no longer the latest. */
export async function orbitalSurface(request: OrbitalSurfaceRequest): Promise<OrbitalSurface | null> {
  const M = await loadOcc();
  if (!kept || kept.key !== request.key) return null;
  const { basis, atoms, fields } = kept;
  return traceOrbital(M, (points, c, gradient) => basis.orbitalValues(points, c, gradient ? 1 : 0), atoms, request, fields);
}

/** For a test: the density integrated over a box around the molecule
 *  (electrons) — every electron the SCF placed, less any ECP's core. */
export async function electronsOnGrid(molecule: Molecule, locateFile: (path: string) => string, step = 0.1, reach = 6): Promise<number> {
  const M = await loadOcc(locateFile);
  const multiplicity = molecule.multiplicity ?? lowestMultiplicity(molecule.atoms);
  const { wfn } = runScf(M, 'hf', molecule, molecule.atoms.reduce((s, a) => s + (a.charge ?? 0), 0), multiplicity);
  // a box `reach` bohr past the nuclei
  const lo = [0, 1, 2].map((c) => Math.min(...molecule.atoms.map((a) => [a.x, a.y, a.z][c])) / ANGSTROM_PER_BOHR - reach);
  const hi = [0, 1, 2].map((c) => Math.max(...molecule.atoms.map((a) => [a.x, a.y, a.z][c])) / ANGSTROM_PER_BOHR + reach);
  const points: number[] = [];
  for (let x = lo[0]; x <= hi[0]; x += step) for (let y = lo[1]; y <= hi[1]; y += step) for (let z = lo[2]; z <= hi[2]; z += step) points.push(x, y, z);
  return densityAt(M, wfn, points).reduce((sum, rho) => sum + rho, 0) * step ** 3;
}

type Task = 'load' | 'single-point' | 'seconds' | 'surface';

self.onmessage = async (e: MessageEvent<{ id: number; threads: number; task: Task; method?: Def2Method; molecule?: Molecule; surface?: OrbitalSurfaceRequest }>) => {
  const { id, threads, task, method, molecule, surface } = e.data;
  allowThreads(threads);
  try {
    const result = task === 'load' ? (await loadOcc(), true)
      : task === 'seconds' ? await def2Seconds(method!, molecule!)
      : task === 'surface' ? await orbitalSurface(surface!)
      : await def2SinglePoint(method!, molecule!);
    // the surface's arrays move, not copy: a large molecule's are megabytes
    const transfer = result && typeof result === 'object' && 'surface' in result && result.surface
      ? [result.surface.positions.buffer, result.surface.normals.buffer, result.surface.potentials.buffer] : [];
    self.postMessage({ id, result }, { transfer });
  } catch (err) {
    self.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
};
