/**
 * The on-demand ωB97X-D/def2-SVP single point (Chai and Head-Gordon, 2008;
 * def2-single-point.worker.ts) against Gaussian 09's on the same geometries:
 * energies (tests/references/g09-wb97xd.json), the methyl radical's doublet
 * included, and charges (g09-charges.json). The engine gives the Kohn–Sham
 * energy alone, so Gaussian's empirical dispersion is taken out of its total
 * first. What is left between them is the two programs' integration grids:
 * tens of microhartrees at most. Its Lewis orbitals and E(2) are checked with
 * Hartree–Fock's (natural-lewis-orbitals.test.ts).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Molecule } from '../src/mol-parser';

beforeAll(() => {
  // The worker module registers `self.onmessage` at import time.
  const globals = globalThis as unknown as Record<string, unknown>;
  if (typeof globals.self === 'undefined') globals.self = globalThis;
});

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const vendorFile = (file: string) => here(`../vendor/occ-wasm/${file}`);
const { molecules } = JSON.parse(readFileSync(here('./references/g09-wb97xd.json'), 'utf-8')) as {
  molecules: Record<string, { atoms: Molecule['atoms']; multiplicity?: number; energy: number; dispersion: number }>;
};
const gaussian = JSON.parse(readFileSync(here('./references/g09-charges.json'), 'utf-8')) as {
  molecules: Record<string, { geometry: string; 'wB97X-D'?: { chelpg?: number[]; hirshfeld: number[] } }>;
};

describe('ωB97X-D/def2-SVP against Gaussian 09', () => {
  for (const [name, { atoms, multiplicity = 1, energy, dispersion }] of Object.entries(molecules)) {
    it(`${name}: the energy without its dispersion`, async () => {
      const { def2SinglePoint } = await import('../src/geometry/def2-single-point.worker');
      const result = (await def2SinglePoint('wb97xd', { atoms, bonds: [], multiplicity }, vendorFile))!;
      expect(result.restricted).toBe(multiplicity === 1);
      expect(Math.abs(result.energy - (energy - dispersion))).toBeLessThan(5e-5);
    }, 180_000);
  }

  for (const [name, { geometry, 'wB97X-D': reference }] of Object.entries(gaussian.molecules)) {
    if (!reference) continue;
    it(`${name}: the charges`, async () => {
      const { def2SinglePoint } = await import('../src/geometry/def2-single-point.worker');
      const atoms = readFileSync(here(`./references/dft/${geometry}`), 'utf-8').trim().split('\n').slice(2).map((line) => {
        const [element, x, y, z] = line.trim().split(/\s+/);
        return { element, x: Number(x), y: Number(y), z: Number(z) };
      });
      const { chelpg, hirshfeld } = (await def2SinglePoint('wb97xd', { atoms, bonds: [] }, vendorFile))!;
      // as Hartree–Fock's (hartree-fock.test.ts): the same grid turned to the
      // principal axes, and free atoms of our own
      reference.chelpg?.forEach((q, a) => expect(Math.abs(chelpg[a] - q)).toBeLessThan(0.01));
      reference.hirshfeld.forEach((q, a) => expect(Math.abs(hirshfeld![a] - q)).toBeLessThan(0.06));
    }, 180_000);
  }
});
