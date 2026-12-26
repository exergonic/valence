/**
 * The app's local geometry pipeline, run in Node: computeLocalGeometry with the
 * GFN2 engine loaded from `vendor/occ-wasm` on disk instead of through the
 * worker's `?url` assets. Everything else — embedding, the symmetry kick, the
 * optimiser ladder, the saddle escape, the wedges, the unrefined fallback — is
 * the shipped code.
 */
import { fileURLToPath } from 'node:url';
import * as OCL from 'openchemlib';
import type { Molecule } from '../../src/mol-parser';
import { parseMolBlock } from '../../src/mol-parser';
import { fillMissingHydrogens } from '../../src/chem/fill-hydrogens';
import { breakSymmetry, embed3D } from '../../src/geometry/embed';
import { ringsToShape } from '../../src/geometry/place3d';
import { findRingShapes } from '../../src/geometry/ring-shape-search';
import { sampleRingShapes } from '../../src/geometry/ring-shapes';
import { computeLocalGeometry, type LocalGeometry } from '../../src/geometry/local-geometry';
import { symmetrizeMolecule } from '../../src/geometry/symmetrize';
import { EXAMPLES } from '../../src/ui/examples';

// The worker module registers `self.onmessage` at import time.
const globals = globalThis as unknown as Record<string, unknown>;
if (typeof globals.self === 'undefined') globals.self = globalThis;

const vendorFile = (name: string) =>
  fileURLToPath(new URL(`../../vendor/occ-wasm/${name.split('/').pop()}`, import.meta.url));

/** computeLocalGeometry, with the engine from disk. */
export async function localGeometry(molecule: Molecule): Promise<LocalGeometry | null> {
  const { optimizeWithGfn2 } = await import('../../src/geometry/gfn2-refine.worker');
  // the same kick refineWithGfn2 applies before posting to the worker
  return computeLocalGeometry(molecule, undefined, (start, onProgress) =>
    optimizeWithGfn2(breakSymmetry(start), vendorFile, onProgress), shapeRings);
}

// what the search's workers fetch
OCL.Resources.registerFromNodejs();

/** The app's search for the shapes of joined rings, on this thread. */
const shapeRings = (molecule: Molecule, systems: number[][]) => findRingShapes(molecule, systems, sampleRingShapes);

/** The start the app builds from a sketch, before any optimisation, from the best of
  *  the first `seeds` tries, for speed. */
export function startOf(sketch: Molecule, seeds = 12): ReturnType<typeof embed3D> {
  const filled = fillMissingHydrogens(sketch);
  const shapes = ringsToShape(filled).flatMap((system) =>
    sampleRingShapes(filled, system, Array.from({ length: seeds }, (_, k) => k + 1))
      .sort((a, b) => a.strain - b.strain).slice(0, 1));
  return embed3D(filled, shapes);
}

/**
 * Runs `run` with the clock the optimiser's 30 s budget reads (performance.now)
 * counting this thread's CPU time instead of the wall's. The budget is a rule
 * of the app, and stays 30 s; but in a full `bun run test`, beside every other
 * file and whatever else the machine is doing, the wall clock ran several times
 * faster than the work, and a run that takes 7 s alone reached the budget and
 * returned something else (NOTES.md, 2026-12-09). The engine is single-threaded
 * wasm on this thread, so its CPU time is the work done, whatever the load.
 * Tests run one at a time within a file, so swapping the global is safe.
 */
export async function onCpuClock<T>(run: () => Promise<T>): Promise<T> {
  type CpuUsage = { user: number; system: number }; // microseconds
  const cpu = (globalThis as unknown as { process: { threadCpuUsage(since?: CpuUsage): CpuUsage } }).process;
  const wallNow = performance.now;
  const origin = wallNow.call(performance);
  const start = cpu.threadCpuUsage();
  performance.now = () => {
    const used = cpu.threadCpuUsage(start);
    return origin + (used.user + used.system) / 1000;
  };
  try {
    return await run();
  } finally {
    performance.now = wallNow;
  }
}

const optimised = new Map<string, Promise<Molecule>>();

/** An example from the app through the local pipeline, as optimised — before
 *  the symmetry snap. One GFN2 run per example per test file, shared. */
export function optimisedExample(name: string): Promise<Molecule> {
  let run = optimised.get(name);
  if (!run) {
    run = (async () => {
      const sketch = parseMolBlock(EXAMPLES.find((e) => e.name.startsWith(name))!.mol);
      const local = await localGeometry(sketch);
      if (!local) throw new Error(`no local geometry for ${name}`);
      return local.molecule;
    })();
    optimised.set(name, run);
  }
  return run;
}

/** An example as the app shows it: optimised, then snapped to its point
 *  group as the panel does. */
export async function exampleGeometry(name: string): Promise<Molecule> {
  const molecule = await optimisedExample(name);
  return { atoms: symmetrizeMolecule(molecule).atoms, bonds: molecule.bonds };
}

/**
 * An MMFF94 conformer, the kind PubChem's 3D records are: the embedder's start
 * minimised on the force field by mmff94-ts. The app no longer optimises with
 * MMFF94; this is for the checks that guard a FETCHED structure (the 3-ring
 * pucker report) against that force field's artifacts.
 */
export async function mmff94Conformer(molecule: Molecule): Promise<Molecule> {
  const { optimize_lbfgs } = await import('mmff94-ts');
  const { toMMFFMol } = await import('../../src/geometry/mmff94-molecule');
  const { embed3D } = await import('../../src/geometry/embed');
  const start = breakSymmetry(embed3D(molecule).separated);
  const result = optimize_lbfgs(toMMFFMol(start), { max_iterations: 200 });
  return {
    ...start,
    atoms: start.atoms.map((a, i) => ({ ...a, x: result.molecule.atoms[i].x, y: result.molecule.atoms[i].y, z: result.molecule.atoms[i].z })),
  };
}
