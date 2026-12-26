/**
 * The Lewis structure and its E(2) read from Hartree–Fock/def2-SVP, through
 * natural atomic orbitals (natural-atomic-orbitals.ts, lewis-orbitals.ts),
 * against NBO 3.1 in Gaussian 09 at the same method, basis and geometry
 * (tests/references/nbo-hf.json).
 *
 * What is pinned is what E(2) is made of: the electrons on each atom, every
 * Lewis orbital's occupancy and energy, and each donation's gap and coupling.
 * E(2) itself is compared loosely. Valence uses NBO's published formula,
 * q F²/Δε with q the donor's occupancy; NBO 3.1's own printed values follow
 * another factor, nearer 2 for a donor that has given much away, so its
 * strongest resonances print up to a fifth higher from the same F and Δε
 * (NOTES.md, 2026-12-25).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Molecule } from '../src/mol-parser';
import { naturalLewisOrbitals, type GaussianSpace, type LewisOrbitals } from '../src/chem/localized-orbitals/lewis-orbitals';
import { minimalShells, naturalAtomicOrbitals } from '../src/chem/localized-orbitals/natural-atomic-orbitals';
import type { LocalizedOrbital } from '../src/chem/localized-orbitals/order-localized';

beforeAll(() => {
  const globals = globalThis as unknown as Record<string, unknown>;
  if (typeof globals.self === 'undefined') globals.self = globalThis;
});

type Kind = 'BD' | 'LP' | 'BD*' | 'LP*';
interface Reference {
  energy: number;
  bonds: [number, number, number][];
  electronsOnAtom: number[];
  orbitals: [Kind, number[], number, number][];
  donations: [number, number, number, number, number][];
}
const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const references = (JSON.parse(readFileSync(here('./references/nbo-hf.json'), 'utf-8')) as { molecules: Record<string, Reference> }).molecules;
const vendorFile = (name: string) => here(`../vendor/occ-hf-wasm/${name}`);

const EV_PER_HARTREE = 27.211386245988;
const KCAL_PER_EV = 23.060549;

function moleculeOf(name: string): Molecule {
  const lines = readFileSync(here(`./references/dft/${name}.xyz`), 'utf-8').trim().split('\n').slice(2);
  return {
    atoms: lines.map((line) => {
      const [element, x, y, z] = line.trim().split(/\s+/);
      return { element, x: Number(x), y: Number(y), z: Number(z) };
    }),
    bonds: references[name].bonds.map(([atom1Index, atom2Index, order]) => ({ atom1Index, atom2Index, order })),
  };
}

const runs = new Map<string, Promise<{ energy: number; space: GaussianSpace; lewis: LewisOrbitals }>>();
function run(name: string) {
  if (!runs.has(name)) {
    runs.set(name, (async () => {
      const { hfSinglePoint } = await import('../src/geometry/hf-single-point.worker');
      const molecule = moleculeOf(name);
      const { energy, orbitals: space } = (await hfSinglePoint(molecule, vendorFile))!;
      const result = naturalLewisOrbitals(molecule, space!);
      if ('refusal' in result) throw new Error(result.refusal);
      return { energy, space: space!, lewis: result.lewis };
    })());
  }
  return runs.get(name)!;
}

const NBO_KIND: Partial<Record<LocalizedOrbital['character'], Kind>> = {
  'lone pair': 'LP', sigma: 'BD', pi: 'BD', 'lone vacancy': 'LP*', 'sigma antibond': 'BD*', 'pi antibond': 'BD*',
};

/** For each NBO, the Valence orbital of its kind on its atoms nearest in energy. */
function matched(lewis: LewisOrbitals, reference: Reference): number[] {
  const used = new Set<number>();
  return reference.orbitals.map(([kind, atoms, , energy]) => {
    const candidates = lewis.orbitals.flatMap((o, i) =>
      (!used.has(i) && NBO_KIND[o.character] === kind && [...o.atoms].sort().join() === [...atoms].sort().join() ? [i] : []));
    candidates.sort((i, j) => Math.abs(lewis.orbitals[i].energy / EV_PER_HARTREE - energy) - Math.abs(lewis.orbitals[j].energy / EV_PER_HARTREE - energy));
    used.add(candidates[0]);
    return candidates[0];
  });
}

describe('HF/def2-SVP Lewis orbitals against NBO 3.1', () => {
  for (const [name, reference] of Object.entries(references)) {
    it(`${name}: the electrons on each atom, in orthonormal natural atomic orbitals`, async () => {
      const { energy, space } = await run(name);
      expect(Math.abs(energy - reference.energy)).toBeLessThan(1e-7);
      const { overlap: S } = space;
      const filled = space.coefficients.slice(0, space.occupied);
      const density = S.map((_, i) => S.map((__, j) => 2 * filled.reduce((sum, c) => sum + c[i] * c[j], 0)));
      const naos = naturalAtomicOrbitals(space.basis, S, density, space.shells)!;
      const electrons = reference.electronsOnAtom.map(() => 0);
      for (const o of naos) electrons[o.atomIndex] += o.occupancy;
      electrons.forEach((q, a) => expect(Math.abs(q - reference.electronsOnAtom[a])).toBeLessThan(1e-4));
      const applied = naos.map((o) => S.map((row) => row.reduce((sum, s, k) => sum + s * o.coefficients[k], 0)));
      naos.forEach((o, i) => applied.forEach((sv, j) => {
        const overlap = o.coefficients.reduce((sum, c, k) => sum + c * sv[k], 0);
        expect(Math.abs(overlap - (i === j ? 1 : 0))).toBeLessThan(1e-8);
      }));
    }, 120_000);

    it(`${name}: every orbital's occupancy and energy, every donation's gap and coupling`, async () => {
      const { lewis } = await run(name);
      const at = matched(lewis, reference);
      expect(new Set(at).size).toBe(lewis.orbitals.length); // the same Lewis structure, one to one
      reference.orbitals.forEach(([, , occupancy, energy], k) => {
        expect(Math.abs(lewis.orbitals[at[k]].occupancy! - occupancy)).toBeLessThan(2e-4);
        expect(Math.abs(lewis.orbitals[at[k]].energy / EV_PER_HARTREE - energy)).toBeLessThan(4e-3);
      });
      for (const [donor, acceptor, e2, gap, coupling] of reference.donations) {
        const [i, j] = [at[donor], at[acceptor]];
        // NBO prints two decimals of the gap and three of the coupling
        expect(Math.abs((lewis.orbitals[j].energy - lewis.orbitals[i].energy) / EV_PER_HARTREE - gap)).toBeLessThan(0.011);
        expect(Math.abs(Math.abs(lewis.couplings[i][j]) / EV_PER_HARTREE - coupling)).toBeLessThan(0.0015);
        expect(Math.abs(lewis.donation[i][j] * KCAL_PER_EV / e2 - 1)).toBeLessThan(0.12);
      }
    }, 120_000);
  }

  it('the chemistry: the amide’s n(N) → π*(C=O), fluorine into boron’s empty p, C–H anti to C–Br', async () => {
    const strongest = async (name: string) => {
      const { orbitals, donation } = (await run(name)).lewis;
      let best = { e2: 0, donor: orbitals[0], acceptor: orbitals[0] };
      donation.forEach((row, i) => row.forEach((e2, j) => {
        if (orbitals[i].occupied && e2 > best.e2) best = { e2, donor: orbitals[i], acceptor: orbitals[j] };
      }));
      return [best.donor.character, best.donor.atoms, best.acceptor.character, [...best.acceptor.atoms].sort()];
    };
    expect(await strongest('formamide')).toEqual(['lone pair', [0], 'pi antibond', [1, 2]]);
    const [donor, , acceptor, boron] = await strongest('boron-trifluoride');
    expect([donor, acceptor, boron]).toEqual(['lone pair', 'lone vacancy', [1]]);
    const [bond, , antibond, carbonBromine] = await strongest('bromoethane');
    expect([bond, antibond, carbonBromine]).toEqual(['sigma', 'sigma antibond', [1, 2]]);
  }, 240_000);
});

describe('the core and valence shells of an element in def2-SVP', () => {
  it('counts what the basis holds, less the core an effective potential replaces', () => {
    expect(minimalShells('H')).toEqual({ core: [0, 0, 0], valence: [1] });
    expect(minimalShells('C')).toEqual({ core: [1, 0, 0], valence: [1, 1] });
    expect(minimalShells('Na')).toEqual({ core: [2, 1, 0], valence: [1] });
    expect(minimalShells('Ca')).toEqual({ core: [3, 2, 0], valence: [1] });
    expect(minimalShells('Br')).toEqual({ core: [3, 2, 1], valence: [1, 1] });
    expect(minimalShells('I')).toEqual({ core: [1, 1, 1], valence: [1, 1] });
    expect(minimalShells('Ni')).toBeNull();
  });
});
