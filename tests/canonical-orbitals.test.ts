/**
 * Hartree–Fock's and ωB97X-D's canonical orbitals (chem/canonical-orbitals.ts)
 * against Gaussian 09's: every energy and every symmetry label, core and high
 * empty levels included, for the app's own example structures. The heavier
 * ones reach d functions (SF₆, PCl₅) and f (XeF₄).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Molecule } from '../src/mol-parser';
import { CORE_BELOW_EV, def2Ladders, valenceEmpties } from '../src/chem/canonical-orbitals';
import { realHarmonics, turnedShell } from '../src/chem/real-harmonics';
import type { Vec3 } from '../src/utils/vec3';

const EV_PER_HARTREE = 27.211386245988;

beforeAll(() => {
  const globals = globalThis as unknown as Record<string, unknown>;
  if (typeof globals.self === 'undefined') globals.self = globalThis;
});
const vendorFile = (name: string) => fileURLToPath(new URL(`../vendor/occ-wasm/${name.split('/').pop()}`, import.meta.url));

interface Reference { energies: number[]; labels: string[]; occupied: number }
type Run = { alpha: Reference; beta?: Reference };
const { molecules } = JSON.parse(readFileSync(new URL('./references/g09-orbitals.json', import.meta.url), 'utf-8')) as {
  molecules: Record<string, { multiplicity: number; atoms: Molecule['atoms']; hf: Run; wb97xd: Run }>;
};

/** Our label in Gaussian's spelling: a₁g is A1G, πu is PIU, e″ is E". */
function gaussianSpelling(label: string | null): string | null {
  return label && label.replace(/[₀-₉]/g, (c) => String('₀₁₂₃₄₅₆₇₈₉'.indexOf(c))).replace(/σ/g, 'sg').replace(/π/g, 'pi')
    .replace(/δ/g, 'dlta').replace(/′′|″/g, '"').replace(/′/g, "'").toUpperCase();
}

async function ladders(name: string, method: 'hf' | 'wb97xd') {
  const { def2SinglePoint } = await import('../src/geometry/def2-single-point.worker');
  const { atoms, multiplicity } = molecules[name];
  const molecule: Molecule = { atoms, bonds: [], multiplicity };
  const run = (await def2SinglePoint(method, molecule, vendorFile))!;
  return { molecule, run, ladders: def2Ladders(molecule, run.canonical, run.naturalBasis) };
}

describe('the canonical orbitals against Gaussian 09', () => {
  it.each(['Water', 'Formaldehyde', 'Methane', 'Ethene', 'Hydrogen bromide', 'Sulfur hexafluoride', 'Xenon tetrafluoride'])(
    'Hartree–Fock, %s: every energy and every label', async (name) => {
      const { alpha } = (await ladders(name, 'hf')).ladders;
      const reference = molecules[name].hf.alpha;
      expect(alpha.occupations.filter((o) => o === 2)).toHaveLength(reference.occupied);
      // the last digits are the high empty levels', a thousand eV up
      alpha.energies.forEach((e, k) => expect(Math.abs(e / EV_PER_HARTREE - reference.energies[k]), `MO ${k + 1}`).toBeLessThan(2e-4));
      expect(alpha.labels.map(gaussianSpelling)).toEqual(reference.labels);
    }, 120_000);

  it.each(['Water', 'Formaldehyde', 'Ethene', 'Phosphorus pentachloride'])(
    'ωB97X-D, %s: the levels the list shows', async (name) => {
      const { molecule, ladders: { alpha } } = await ladders(name, 'wb97xd');
      const reference = molecules[name].wb97xd.alpha;
      const last = reference.occupied + valenceEmpties(molecule, alpha.energies, reference.occupied);
      for (let k = 0; k < last; k++) {
        if (alpha.energies[k] < CORE_BELOW_EV) continue;
        // the two programs' integration grids: a few hundredths of an eV at most
        expect(Math.abs(alpha.energies[k] - reference.energies[k] * EV_PER_HARTREE), `MO ${k + 1}`).toBeLessThan(0.02);
        expect(gaussianSpelling(alpha.labels[k]), `MO ${k + 1}`).toBe(reference.labels[k]);
      }
      // the grid splits degenerate levels; the list has them as one
      const set = alpha.labels.findIndex((l) => l?.startsWith('e'));
      if (name === 'Phosphorus pentachloride') expect(alpha.energies[set + 1]).toBe(alpha.energies[set]);
    }, 120_000);

  it('triplet O₂: α is the spin with the two unpaired electrons, in both methods', async () => {
    for (const method of ['hf', 'wb97xd'] as const) {
      const { ladders: { alpha, beta } } = await ladders('Triplet oxygen', method);
      const reference = molecules['Triplet oxygen'][method];
      for (const [ladder, expected] of [[alpha, reference.alpha], [beta!, reference.beta!]] as const) {
        expect(ladder.occupations.filter((o) => o === 1)).toHaveLength(expected.occupied);
        ladder.energies.forEach((e, k) => expect(Math.abs(e / EV_PER_HARTREE - expected.energies[k])).toBeLessThan(1e-4));
      }
      expect([alpha, beta!].map((l) => l.occupations.reduce((a, b) => a + b, 0))).toEqual([9, 7]);
    }
  }, 60_000);

  it('pyridine’s π orbitals are b₁ and a₂, Mulliken’s choice of axes, where Gaussian has b₂ and a₂', async () => {
    const { ladders: { alpha } } = await ladders('Pyridine', 'hf');
    const swapped: Record<string, string> = { B1: 'B2', B2: 'B1' };
    expect(alpha.labels.map(gaussianSpelling)).toEqual(molecules.Pyridine.hf.alpha.labels.map((l) => swapped[l] ?? l));
  }, 60_000);
});

describe('what a ladder says of an orbital', () => {
  it('water’s HOMO is oxygen’s 2p out of the plane, in natural orbitals and in the engine’s own functions', async () => {
    const { run, ladders: { alpha } } = await ladders('Water', 'hf');
    const { basis, overlap, coefficients } = alpha.described(4);
    expect(overlap).toBeNull(); // orthonormal: the squares are shares
    expect(coefficients.reduce((sum, c) => sum + c * c, 0)).toBeCloseTo(1, 6);
    const largest = coefficients.reduce((best, c, i) => (Math.abs(c) > Math.abs(coefficients[best]) ? i : best), 0);
    expect(basis[largest].label).toMatch(/^O\(1\) 2p/);
    expect(coefficients[largest] ** 2).toBeGreaterThan(0.95);
    // turned to the frame and back, it is the engine's orbital, give or take its sign
    const drawn = alpha.drawn(4);
    const engine = run.canonical.alpha.coefficients[4];
    const sign = Math.sign(drawn.reduce((sum, c, i) => sum + c * engine[i], 0));
    drawn.forEach((c, i) => expect(c * sign).toBeCloseTo(engine[i], 8));
  }, 60_000);

  it('describes an open shell in natural orbitals too: triplet O₂’s π* is two 2p, no split shells', async () => {
    const { ladders: { alpha } } = await ladders('Triplet oxygen', 'wb97xd');
    const { basis, overlap, coefficients } = alpha.described(8); // the α HOMO
    expect(overlap).toBeNull();
    const shares = coefficients.map((c, i) => ({ label: basis[i].label, share: c * c })).sort((a, b) => b.share - a.share);
    expect(shares.reduce((sum, { share }) => sum + share, 0)).toBeCloseTo(1, 6);
    expect(shares.filter(({ share }) => share > 0.02).every(({ label }) => / 2p[xyz]$/.test(label))).toBe(true);
  }, 60_000);

  it('shows the empties the valence shells have room for: water’s two σ*, ethene’s six', async () => {
    const { atoms: water } = molecules.Water;
    const { atoms: ethene } = molecules.Ethene;
    expect(valenceEmpties({ atoms: water, bonds: [] }, molecules.Water.hf.alpha.energies.map((e) => e * EV_PER_HARTREE), 5)).toBe(2);
    expect(valenceEmpties({ atoms: ethene, bonds: [] }, molecules.Ethene.hf.alpha.energies.map((e) => e * EV_PER_HARTREE), 8)).toBe(6);
  });
});

describe('a shell turned', () => {
  const angle = 0.7;
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const [d, t] = [Math.cos(1.9), Math.sin(1.9)];
  // about z, then about x: no axis of the functions' own
  const turn = [[c, -s, 0], [d * s, d * c, -t], [t * s, t * c, d]];

  it.each([0, 1, 2, 3])('l = %i: the turned functions are the ones the matrix says', (l) => {
    const matrix = turnedShell(l, turn);
    const u: Vec3 = [0.36, -0.48, 0.8];
    const from = [0, 1, 2].map((k) => turn[0][k] * u[0] + turn[1][k] * u[1] + turn[2][k] * u[2]) as Vec3;
    const here = realHarmonics(l, u);
    realHarmonics(l, from).forEach((value, m) => {
      expect(matrix.reduce((sum, row, k) => sum + row[m] * here[k], 0)).toBeCloseTo(value, 10);
    });
  });
});
