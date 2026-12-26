/**
 * The on-demand Hartree–Fock single point (def2-single-point.worker.ts) against
 * ORCA's HF/def2-SVP on the same geometries (tests/references/orca-hf.json):
 * energies to a microhartree and dipoles to 10⁻³ e·bohr — the same method and
 * basis, so they must agree, an ECP (HI) and an open shell (triplet O₂)
 * included. Then what the app draws from it: the density holds every electron
 * the SCF placed, Br₂'s surface has the σ-holes GFN2's lacks, and the
 * charges are Gaussian 09's (tests/references/g09-charges.json).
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

const vendorFile = (name: string) => fileURLToPath(new URL(`../vendor/occ-wasm/${name}`, import.meta.url));
const oracle = JSON.parse(readFileSync(fileURLToPath(new URL('./references/orca-hf.json', import.meta.url)), 'utf-8')) as {
  molecules: Record<string, { geometry: string | null; charge: number; multiplicity: number; energy: number; dipole: number[] }>;
};
const DEBYE_PER_E_BOHR = 2.541746473;

function reference(name: string): Molecule {
  const entry = oracle.molecules[name];
  if (!entry.geometry) {
    // Br₂ as the app builds it (CIR), the geometry of the GFN2 test too
    return { atoms: [{ element: 'Br', x: -1.13, y: 0, z: 0 }, { element: 'Br', x: 1.13, y: 0, z: 0 }], bonds: [], multiplicity: 1 };
  }
  return { ...read(entry.geometry), multiplicity: entry.multiplicity };
}

function read(geometry: string): Molecule {
  const lines = readFileSync(fileURLToPath(new URL(`./references/dft/${geometry}`, import.meta.url)), 'utf-8').trim().split('\n').slice(2);
  const atoms = lines.map((line) => {
    const [element, x, y, z] = line.trim().split(/\s+/);
    return { element, x: Number(x), y: Number(y), z: Number(z) };
  });
  return { atoms, bonds: [] };
}

describe('HF/def2-SVP against ORCA', () => {
  for (const name of Object.keys(oracle.molecules)) {
    it(`${name}: the energy and the dipole`, async () => {
      const { def2SinglePoint } = await import('../src/geometry/def2-single-point.worker');
      const result = (await def2SinglePoint('hf', reference(name), vendorFile))!;
      const entry = oracle.molecules[name];
      expect(result.restricted).toBe(entry.multiplicity === 1);
      expect(Math.abs(result.energy - entry.energy)).toBeLessThan(1e-6);
      result.dipole.forEach((debye, c) => expect(Math.abs(debye / DEBYE_PER_E_BOHR - entry.dipole[c])).toBeLessThan(1e-3));
    }, 180_000);
  }
});

describe('what the app draws from the HF density', () => {
  it('the density holds every electron the SCF placed: all of water’s, O₂’s triplet, HI less iodine’s ECP core', async () => {
    const { electronsOnGrid } = await import('../src/geometry/def2-single-point.worker');
    // a uniform 0.1-bohr grid over-counts a little at each nuclear cusp (O₂:
    // 16.10); a reading of one spin alone would give 7 or 9
    const within = async (name: string, electrons: number) =>
      expect(Math.abs((await electronsOnGrid(reference(name), vendorFile)) - electrons)).toBeLessThan(0.2);
    await within('water', 10);
    await within('dioxygen', 16);
    // 54 electrons, 28 of them iodine's core in the def2 ECP
    await within('hydrogen-iodide', 26);
  }, 300_000);

  // ωB97X-D's too: the app sends the reader to either for them
  for (const method of ['hf', 'wb97xd'] as const) {
    it(`Br₂’s surface has its σ-holes: positive at the tips, negative around the belt (${method})`, async () => {
      const { def2SinglePoint } = await import('../src/geometry/def2-single-point.worker');
      const { surface } = (await def2SinglePoint(method, reference('br2'), vendorFile))!;
      let tip = 0, belt = 0;
      for (let v = 0; v < surface!.vertexCount; v++) {
        const [x, y, z] = [0, 1, 2].map((c) => surface!.positions[3 * v + c]);
        if (Math.abs(x) > Math.abs(surface!.positions[3 * tip])) tip = v;
        // beside an atom, out across the bond
        if (Math.abs(Math.abs(x) - 1.13) < 0.1 && Math.hypot(y, z) > Math.hypot(surface!.positions[3 * belt + 1], surface!.positions[3 * belt + 2])) belt = v;
      }
      expect(surface!.potentials[tip]).toBeGreaterThan(0);
      expect(surface!.potentials[belt]).toBeLessThan(0);
    }, 180_000);
  }

});

const gaussian = JSON.parse(readFileSync(fileURLToPath(new URL('./references/g09-charges.json', import.meta.url)), 'utf-8')) as {
  molecules: Record<string, { geometry: string; HF: { chelpg?: number[]; hirshfeld: number[] } }>;
};

describe('the HF charges against Gaussian 09', () => {
  for (const name of ['water', 'methanol', 'formamide', 'hydrogen-chloride', 'hydrogen-bromide', 'boron-trifluoride']) {
    it(name, async () => {
      const { def2SinglePoint } = await import('../src/geometry/def2-single-point.worker');
      const { cm5Corrections } = await import('../src/chem/charge-model/cm5');
      const { geometry, HF } = gaussian.molecules[name];
      const molecule = read(geometry);
      const result = (await def2SinglePoint('hf', molecule, vendorFile))!;
      for (const charges of [result.chelpg, result.hirshfeld!, result.cm5!]) {
        expect(charges.reduce((a, b) => a + b, 0)).toBeCloseTo(0, 6);
      }
      // the same grid and radii, but laid along the principal axes
      HF.chelpg?.forEach((q, a) => expect(Math.abs(result.chelpg[a] - q)).toBeLessThan(0.01));
      // programs disagree on a free atom by some hundredths of an e (ORCA's
      // charge on disiloxane's Si is 0.07 below Gaussian's): ours is the
      // ground state at the same level, spherically averaged
      HF.hirshfeld.forEach((q, a) => expect(Math.abs(result.hirshfeld![a] - q)).toBeLessThan(0.06));
      const correction = cm5Corrections(molecule.atoms);
      result.cm5!.forEach((q, a) => expect(q).toBeCloseTo(result.hirshfeld![a] + correction[a], 9));
    }, 180_000);
  }
});
