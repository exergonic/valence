// The ESP's pure pieces (chem/charge-model/esp.ts): the potential of point
// charges and atomic multipoles that the engine's exact one is checked
// against, the textbook red/green/blue scale, and its symmetric,
// percentile-clipped bound. The surface is the engines' (tests/gfn2.test.ts,
// tests/hartree-fock.test.ts).
import { describe, it, expect } from 'vitest';
import { espColor, espPotentialAt, espVmax, ESP_CUTOFF } from '../src/chem/charge-model/esp';
import type { Molecule } from '../src/mol-parser';

// Water in the app's own fixture geometry (from the examples), with round
// numbers for its charges.
const water = (): Molecule => ({
  atoms: [
    { element: 'O', x: 0, y: 0, z: 0 },
    { element: 'H', x: 0.7574, y: 0, z: -0.4692 },
    { element: 'H', x: -0.7574, y: 0, z: -0.4692 },
  ],
  bonds: [
    { atom1Index: 0, atom2Index: 1, order: 1 },
    { atom1Index: 0, atom2Index: 2, order: 1 },
  ],
});
const WATER_CHARGES = [-0.86, 0.43, 0.43];

describe('espPotentialAt — the physics', () => {
  it('water: the oxygen side is negative, the hydrogen side positive', () => {
    const mol = water();
    // A point just above the oxygen's vdW sphere is dominated by the −0.86
    // on O → negative potential; a point past a hydrogen is positive.
    const atO = espPotentialAt(0, 0, mol.atoms[0].z + 1.6, mol.atoms, WATER_CHARGES);
    const atH = espPotentialAt(mol.atoms[1].x * 2, 0, mol.atoms[1].z * 2, mol.atoms, WATER_CHARGES);
    expect(atO).toBeLessThan(0);
    expect(atH).toBeGreaterThan(0);
  });

  it('a single +1 charge has the monopole far-field V → Q/R', () => {
    const atoms = [{ element: 'H', x: 0, y: 0, z: 0 }];
    const charges = [1];
    // At 20 Å the self-distance floor is irrelevant: V = 1/20 = 0.05.
    expect(espPotentialAt(0, 0, 20, atoms, charges)).toBeCloseTo(0.05, 9);
  });

  it('a vertex ON the nucleus is finite — the cutoff floor kicks in', () => {
    const atoms = [{ element: 'H', x: 0, y: 0, z: 0 }];
    const charges = [1];
    // At r = 0 the field reads q/ESP_CUTOFF instead of blowing up.
    expect(espPotentialAt(0, 0, 0, atoms, charges)).toBeCloseTo(1 / ESP_CUTOFF, 9);
  });
});

describe('espColor — the textbook diverging map', () => {
  it('negative red, neutral green, positive blue', () => {
    expect(espColor(-1)).toEqual([255, 0, 0]);
    expect(espColor(0)).toEqual([0, 255, 0]);
    expect(espColor(1)).toEqual([0, 0, 255]);
  });

  it('interpolates through the expected midpoints', () => {
    // Piecewise-linear in RGB between the three stops.
    expect(espColor(-0.5)).toEqual([128, 128, 0]);
    expect(espColor(0.5)).toEqual([0, 128, 128]);
  });

  it('clamps out-of-range values', () => {
    expect(espColor(-2)).toEqual([255, 0, 0]);
    expect(espColor(4)).toEqual([0, 0, 255]);
  });
});

describe('espVmax — symmetric, percentile-clipped scale bound', () => {
  it('an outlier near-field does not set the scale', () => {
    // One surface vertex screams (+10) while the body of the surface is
    // modest. The percentile clip cuts the tail — for this 5-point set the
    // 60th percentile excludes the max; on a real surface (thousands of
    // vertices) the default 90th does the same job.
    const potentials = [0.1, 0.2, 0.3, 0.4, 10];
    const vmax = espVmax(potentials, 60);
    expect(vmax).toBe(0.4);
    // And the outlier maps to t = 25, which the color clamps to blue.
    expect(espColor(10 / vmax)).toEqual([0, 0, 255]);
  });

  it('all-zero potentials anchor at 1 (all-green surface, no NaNs)', () => {
    expect(espVmax([0, 0, 0])).toBe(1);
    expect(espVmax([])).toBe(1);
  });
});

describe('espPotentialAt with atomic dipoles', () => {
  // a unit dipole (e·Å) at the origin along +z: p·r/r³ — positive ahead of it,
  // negative behind, nothing side-on
  const atom = [{ element: 'O', x: 0, y: 0, z: 0 }];
  const p = { dipoles: [[0, 0, 1]] as Array<[number, number, number]>, quadrupoles: null };
  it('adds p·r/r³ to the charges', () => {
    expect(espPotentialAt(0, 0, 2, atom, [0], p)).toBeCloseTo(0.25, 9);
    expect(espPotentialAt(0, 0, -2, atom, [0], p)).toBeCloseTo(-0.25, 9);
    expect(espPotentialAt(2, 0, 0, atom, [0], p)).toBeCloseTo(0, 9);
    expect(espPotentialAt(0, 0, 2, atom, [0.5], p)).toBeCloseTo(0.5, 9);
  });
  it('is the charges alone without them', () => {
    expect(espPotentialAt(0, 0, 2, atom, [0.5], null)).toBeCloseTo(0.25, 9);
  });
});

describe('espPotentialAt with atomic quadrupoles', () => {
  // an axial quadrupole at the origin (Buckingham, traceless): Θzz = 1,
  // Θxx = Θyy = −½ — Θ:RR/R⁵ is 2× stronger along z than side-on, and the
  // opposite sign
  const atom = [{ element: 'C', x: 0, y: 0, z: 0 }];
  const theta = {
    dipoles: [[0, 0, 0]] as Array<[number, number, number]>,
    quadrupoles: [[-0.5, 0, -0.5, 0, 0, 1]] as Array<[number, number, number, number, number, number]>,
  };
  it('adds Θ:RR/R⁵ — positive along the axis, half as large and negative side-on', () => {
    expect(espPotentialAt(0, 0, 2, atom, [0], theta)).toBeCloseTo(1 * 4 / 32, 9);
    expect(espPotentialAt(2, 0, 0, atom, [0], theta)).toBeCloseTo(-0.5 * 4 / 32, 9);
    // averaged over a sphere a traceless quadrupole is nothing
    const r = 2 / Math.sqrt(3);
    expect(espPotentialAt(r, r, r, atom, [0], theta)).toBeCloseTo(0, 9);
  });
});
