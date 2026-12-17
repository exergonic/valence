/**
 * Chains of linear atoms through the local pipeline. OCC's first optimiser,
 * Berny, broke down on them (its coordinates had the angle, singular at 180°,
 * and no torsion across the linear stretch); the run then fell back to the
 * Cartesian optimisers and spent the 30 s budget. The energies are xtb 6.7.1's (--gfn 2 --ohess vtight) from the
 * app's geometries, each with no imaginary mode (2026-12-16).
 */
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Molecule } from '../src/mol-parser';
import { embed3D } from '../src/geometry/embed';
import { dihedralAngle, type Vec3 } from '../src/utils/vec3';
import { localGeometry, onCpuClock } from './helpers/local-geometry';

/** A sketch: elements, their places on the page, and the bonds between them. */
const sketch = (elements: string, places: [number, number][], orders: number[]): Molecule => ({
  atoms: [...elements].map((element, i) => ({ element, x: places[i][0], y: places[i][1], z: 0 })),
  bonds: orders.map((order, i) => ({ atom1Index: i, atom2Index: i + 1, order })),
});

const TRANS_HEXA_2_3_4_TRIENE = sketch('CCCCCC',
  [[0.65, 1.1], [1.3, 0], [2.6, 0], [3.9, 0], [5.2, 0], [5.85, -1.1]], [1, 2, 2, 2, 1]);
const TRANS_HEXA_2_3_4_TRIENENITRILE = sketch('CCCCCCN',
  [[0.65, 1.1], [1.3, 0], [2.6, 0], [3.9, 0], [5.2, 0], [5.85, -1.1], [6.5, -2.2]], [1, 2, 2, 2, 1, 3]);
const HEPTA_1_2_5_6_TETRAENE = sketch('CCCCCCC',
  [[0, 0], [1.3, 0], [2.6, 0], [3.25, 1.1], [4.55, 1.1], [5.85, 1.1], [7.15, 1.1]], [2, 2, 1, 1, 2, 2]);

const at = (m: Molecule, i: number): Vec3 => [m.atoms[i].x, m.atoms[i].y, m.atoms[i].z];

describe('a chain of linear atoms', () => {
  it.each([
    ['trans-hexa-2,3,4-triene', TRANS_HEXA_2_3_4_TRIENE, -16.820922808],
    ['trans-hexa-2,3,4-trienenitrile', TRANS_HEXA_2_3_4_TRIENENITRILE, -18.173969907],
    ['hepta-1,2,5,6-tetraene', HEPTA_1_2_5_6_TETRAENE, -18.914788139],
  ])('%s reaches xtb’s minimum without the Cartesian fallback', async (_name, molecule, oracle) => {
    const result = (await onCpuClock(() => localGeometry(molecule)))!;
    expect(result.engine).toBe('gfn2');
    expect(result.gfn2!.converged).toBe(true);
    expect(result.gfn2!.lowestFrequency).toBeGreaterThan(0);
    // 0.03 kcal/mol, what the loose gate leaves on a soft torsion
    expect(Math.abs(result.gfn2!.energyHartree - oracle)).toBeLessThan(5e-5);
    // three relaxations, the saddle escape's two among them; the fallback alone takes hundreds
    expect(result.gfn2!.iterations).toBeLessThan(150);
  }, 60_000);

  it('keeps the triene trans, its two methyls 180° apart across the linear stretch', async () => {
    const { molecule } = (await onCpuClock(() => localGeometry(TRANS_HEXA_2_3_4_TRIENE)))!;
    const across = dihedralAngle(at(molecule, 0), at(molecule, 1), at(molecule, 4), at(molecule, 5));
    expect(Math.abs(across)).toBeGreaterThan((175 * Math.PI) / 180);
  }, 60_000);
});

describe('an optimisation that stops short', () => {
  it('returns the lowest point it evaluated, with that point’s energy', async () => {
    const { energyAt, optimizeWithGfn2 } = await import('../src/geometry/gfn2-refine.worker');
    const vendorFile = (name: string) =>
      fileURLToPath(new URL(`../vendor/occ-wasm/${name.split('/').pop()}`, import.meta.url));
    const start = embed3D(TRANS_HEXA_2_3_4_TRIENE).separated;
    const energies: number[] = [];

    // the clock jumps past the budget after the fourth evaluation
    const wallNow = performance.now;
    let jump = 0;
    performance.now = () => wallNow.call(performance) + jump;
    let stopped;
    try {
      stopped = (await optimizeWithGfn2(start, vendorFile, ({ evaluations, energyHartree }) => {
        if (energyHartree !== null) energies.push(energyHartree);
        if (evaluations >= 4) jump = 60_000;
      }))!;
    } finally {
      performance.now = wallNow;
    }
    expect(stopped.converged).toBe(false);
    expect(stopped.energyHartree).toBe(Math.min(...energies));

    // the geometry is that point's, not the step the optimiser would have taken next
    expect(await energyAt(stopped.molecule, vendorFile)).toBeCloseTo(stopped.energyHartree, 7);
  }, 60_000);
});
