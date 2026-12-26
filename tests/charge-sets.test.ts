import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseMolBlock } from '../src/mol-parser';
import { fitChargesToPotential, chelpgPoints } from '../src/chem/charge-model/esp-fit';
import { cm5Corrections, hirshfeldCharges, sphericalDensity } from '../src/chem/charge-model/cm5';
import { PUBCHEM_CHLOROETHOXIDE_SDF } from './fixtures';

const chloroethoxide = parseMolBlock(PUBCHEM_CHLOROETHOXIDE_SDF);

const gaussian = JSON.parse(readFileSync(fileURLToPath(new URL('./references/g09-charges.json', import.meta.url)), 'utf-8')) as {
  molecules: Record<string, { geometry: string; gridPoints?: number }>;
};

// The fit itself: potentials made by known point charges must give those
// charges back, on the CHELPG grid around a real conformer.
describe('CHELPG charges', () => {
  it('recovers the point charges that made the potential', () => {
    const made = [-0.4, -0.9, 0.1, 0.3, 0.02, 0.02, -0.07, -0.07];
    const points = chelpgPoints(chloroethoxide.atoms);
    const potentials: number[] = [];
    for (let p = 0; p < points.length / 3; p++) {
      potentials.push(chloroethoxide.atoms.reduce((v, a, j) =>
        v + made[j] / Math.hypot(points[3 * p] - a.x, points[3 * p + 1] - a.y, points[3 * p + 2] - a.z), 0));
    }
    const fitted = fitChargesToPotential(chloroethoxide.atoms, points, potentials, -1);
    fitted.forEach((q, j) => expect(q).toBeCloseTo(made[j], 6));
  });

  // the count is a fine check on both the grid and the radii: a radius 0.05 Å
  // off changes it by tens
  for (const [name, { geometry, gridPoints }] of Object.entries(gaussian.molecules)) {
    if (gridPoints === undefined) continue;
    it(`fits ${name} on as many points as Gaussian 09`, () => {
      const xyz = readFileSync(fileURLToPath(new URL(`./references/dft/${geometry}`, import.meta.url)), 'utf-8');
      const atoms = xyz.trim().split('\n').slice(2).map((line) => {
        const [element, x, y, z] = line.trim().split(/\s+/);
        return { element, x: Number(x), y: Number(y), z: Number(z) };
      });
      expect(chelpgPoints(atoms).length / 3).toBe(gridPoints);
    });
  }
});

// The CM5 correction against the Fortran xTB oracle: xtb --gfn 1 prints its
// Mulliken and CM5 charges side by side, and CM5 − Mulliken there is exactly
// this correction (xtb adds it to GFN1's Mulliken charges; we add it to
// GFN2's Hirshfeld charges). PubChem's 2-chloroethanolate, charge −1.
describe('CM5 correction', () => {
  it('matches xtb’s CM5 − Mulliken for 2-chloroethanolate', () => {
    const mulliken = [-0.34817, -0.84065, 0.08630, 0.25883, -0.00324, -0.00397, -0.07470, -0.07439];
    const cm5 = [-0.35809, -0.89720, -0.01275, 0.18749, 0.05358, 0.05275, -0.01308, -0.01270];
    const correction = cm5Corrections(chloroethoxide.atoms);
    correction.forEach((c, a) => expect(c).toBeCloseTo(cm5[a] - mulliken[a], 4));
    expect(correction.reduce((s, c) => s + c, 0)).toBeCloseTo(0, 10);
  });
});

// Two free atoms side by side: no charge has moved, so the partition must find
// none — and a full electron taken off one is that atom's whole charge.
describe('Hirshfeld charges', () => {
  it('finds no charge in a promolecule, and all of one where it was taken', () => {
    const slater = (zeta: number, electrons: number) => (r: number) => (electrons * zeta ** 3 / Math.PI) * Math.exp(-2 * zeta * r);
    const atoms = [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 12 }]; // bohr, too far apart to share
    const shapes = [slater(1.6, 6), slater(1.0, 1)];
    const at = (rho: (r: number) => number, z: number) => (points: Float64Array) =>
      Array.from({ length: points.length / 3 }, (_, p) => rho(Math.hypot(points[3 * p], points[3 * p + 1], points[3 * p + 2] - z)));
    const free = shapes.map((rho) => sphericalDensity(at(rho, 0)));
    const molecule = (second: number) => (points: Float64Array) => {
      const a = at(shapes[0], 0)(points), b = at(shapes[1], 12)(points);
      return a.map((rho, i) => rho + second * b[i]);
    };
    for (const q of hirshfeldCharges(atoms, free, molecule(1), 0).charges) expect(q).toBeCloseTo(0, 3);
    const cation = hirshfeldCharges(atoms, free, molecule(0), 1).charges;
    expect(cation[0]).toBeCloseTo(0, 2);
    expect(cation[1]).toBeCloseTo(1, 2);
  });
});
