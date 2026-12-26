/**
 * The Lewis structure and its E(2) read from Hartree–Fock and from ωB97X-D,
 * both at def2-SVP, through natural atomic orbitals
 * (natural-atomic-orbitals.ts, lewis-orbitals.ts), against NBO 3.1 in
 * Gaussian 09 at the same method, basis and geometry
 * (tests/references/nbo-hf.json, nbo-wb97xd.json).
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
import type { Def2Method } from '../src/geometry/def2-single-point';
import { dispersionEnergy } from '../src/chem/dispersion';
import { lewisOrbitals, type LewisOrbitals } from '../src/chem/localized-orbitals/lewis-orbitals';
import { localizeOrbitals } from '../src/chem/localized-orbitals/localize-pm';
import { orderLocalizedOrbitals } from '../src/chem/localized-orbitals/order-localized';
import { inEngineBasis, minimalShells, type NaturalSpace } from '../src/chem/localized-orbitals/natural-atomic-orbitals';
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
const read = (file: string) => (JSON.parse(readFileSync(here(`./references/${file}`), 'utf-8')) as { molecules: Record<string, Reference> }).molecules;
const references: Record<Def2Method, Record<string, Reference>> = { hf: read('nbo-hf.json'), wb97xd: read('nbo-wb97xd.json') };
const vendorFile = (name: string) => here(`../vendor/occ-wasm/${name}`);

const EV_PER_HARTREE = 27.211386245988;
const KCAL_PER_EV = 23.060549;

function moleculeOf(name: string): Molecule {
  const lines = readFileSync(here(`./references/dft/${name}.xyz`), 'utf-8').trim().split('\n').slice(2);
  return {
    atoms: lines.map((line) => {
      const [element, x, y, z] = line.trim().split(/\s+/);
      return { element, x: Number(x), y: Number(y), z: Number(z) };
    }),
    bonds: references.hf[name].bonds.map(([atom1Index, atom2Index, order]) => ({ atom1Index, atom2Index, order })),
  };
}

const runs = new Map<string, Promise<{ energy: number; space: NaturalSpace; lewis: LewisOrbitals }>>();
function run(name: string, method: Def2Method = 'hf') {
  const key = `${method}:${name}`;
  if (!runs.has(key)) {
    runs.set(key, (async () => {
      const { def2SinglePoint } = await import('../src/geometry/def2-single-point.worker');
      const molecule = moleculeOf(name);
      const { energy, orbitals: space } = (await def2SinglePoint(method, molecule, vendorFile))!;
      const result = lewisOrbitals(molecule, space!);
      if ('refusal' in result) throw new Error(result.refusal);
      // the reference's energies are the functional's alone
      return { energy: method === 'wb97xd' ? energy - dispersionEnergy(molecule.atoms) : energy, space: space!, lewis: result.lewis };
    })());
  }
  return runs.get(key)!;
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

describe('the def2-SVP Lewis orbitals against NBO 3.1', () => {
  // ωB97X-D's energies carry the two programs' different integration grids
  const cases = (['hf', 'wb97xd'] as const).flatMap((method) =>
    Object.entries(references[method]).map(([name, reference]) => ({ method, name, reference, grids: method === 'hf' ? 0 : 5e-5 })));
  for (const { method, name, reference, grids } of cases) {
    it(`${method} ${name}: the electrons on each atom, in orthonormal natural atomic orbitals`, async () => {
      const { energy, space } = await run(name, method);
      expect(Math.abs(energy - reference.energy)).toBeLessThan(1e-7 + grids);
      const electrons = reference.electronsOnAtom.map(() => 0);
      space.basis.forEach((o, i) => { electrons[o.atomIndex] += space.occupancies[i]; });
      electrons.forEach((q, a) => expect(Math.abs(q - reference.electronsOnAtom[a])).toBeLessThan(1e-4));
      // the MOs are orthonormal over the basis, so they are over the natural
      // set exactly when that set is orthonormal too, and complete
      space.coefficients.forEach((a, i) => space.coefficients.forEach((b, j) => {
        const overlap = a.reduce((sum, c, k) => sum + c * b[k], 0);
        expect(Math.abs(overlap - (i === j ? 1 : 0))).toBeLessThan(1e-8);
      }));
    }, 120_000);

    it(`${method} ${name}: every orbital's occupancy and energy, every donation's gap and coupling`, async () => {
      const { lewis } = await run(name, method);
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

describe('Hartree–Fock’s orbitals in the Localized view', () => {
  it('the engine draws them right: water’s five add up to its density, and the gradient is their slope', async () => {
    const lines = readFileSync(here('./references/dft/water.xyz'), 'utf-8').trim().split('\n').slice(2);
    const atoms = lines.map((line) => {
      const [element, x, y, z] = line.trim().split(/\s+/);
      return { element, x: Number(x), y: Number(y), z: Number(z) };
    });
    const water: Molecule = { atoms, bonds: [{ atom1Index: 0, atom2Index: 1, order: 1 }, { atom1Index: 0, atom2Index: 2, order: 1 }] };
    const { def2SinglePoint } = await import('../src/geometry/def2-single-point.worker');
    const space = (await def2SinglePoint('hf', water, vendorFile))!.orbitals!;

    const { default: createOccModule } = await import('../vendor/occ-wasm/occjs.js');
    const M = await createOccModule({ locateFile: vendorFile, print: () => {} });
    M.setNumThreads?.(1);
    M.setDataDirectory('/');
    M.setLogLevelString('warn');
    const matrixOf = (points: number[][]) => {
      const m = M.Mat3N.create(points.length);
      points.forEach((p, i) => p.forEach((x, c) => m.set(c, i, x)));
      return m;
    };
    const numbers: Record<string, number> = { H: 1, O: 8 };
    const molecule = new M.Molecule(M.IVec.fromArray(atoms.map((a) => numbers[a.element])), matrixOf(atoms.map((a) => [a.x, a.y, a.z])));
    const basis = M.AOBasis.load(molecule.atoms(), 'def2-svp');
    basis.setPure(true);
    const scf = new M.HartreeFockSCF(new M.HartreeFock(basis), M.SpinorbitalKind.Restricted);
    scf.setChargeMultiplicity(0, 1);
    scf.run();

    // points about the molecule, bohr, each with one a small step along y
    const step = 1e-4;
    const points = [[0.3, 0.2, 0.5], [1.1, -0.7, 0.4], [-0.9, 1.3, -0.6], [0.1, 2.2, 1.0]];
    const at = matrixOf([...points, ...points.map(([x, y, z]) => [x, y + step, z])]);
    const rho = scf.wavefunction().electronDensity(at, 0);
    const sum = points.map(() => 0);
    for (let k = 0; k < space.occupied; k++) {
      const c = inEngineBasis(space, space.coefficients[k]);
      const vector = M.Vec.create(c.length);
      c.forEach((x, i) => vector.set(i, x));
      const psi = basis.orbitalValues(at, vector, 1);
      points.forEach((_, i) => {
        sum[i] += 2 * psi.get(0, i) ** 2;
        expect((psi.get(0, points.length + i) - psi.get(0, i)) / step).toBeCloseTo((psi.get(2, i) + psi.get(2, points.length + i)) / 2, 5);
      });
    }
    points.forEach((_, i) => expect(sum[i]).toBeCloseTo(rho.get(i, 0), 7));
  }, 120_000);

  it('Pipek–Mezey: formamide’s bonds and lone pairs, no core among them, and four empties', async () => {
    const { space } = await run('formamide');
    const molecule = moleculeOf('formamide');
    const sets = localizeOrbitals(space, molecule.atoms.map((a) => a.element))!;
    // 24 electrons, 6 of them core; 15 valence orbitals
    expect([sets.occupied.length, sets.virtual.length]).toEqual([9, 6]);
    for (const c of sets.occupied) {
      expect(space.kinds.reduce((sum, kind, i) => sum + (kind === 'core' ? c[i] * c[i] : 0), 0)).toBeLessThan(1e-10);
    }
    const listed = orderLocalizedOrbitals(molecule, space, sets);
    const count = (character: string) => listed.filter((o) => o.character === character).length;
    expect(count('sigma') + count('pi') + count('lone pair')).toBe(9);
    expect(count('sigma antibond') + count('pi antibond')).toBe(6);
    expect(count('pi antibond')).toBe(1);
  }, 120_000);

  it('draws an orbital where it is: formamide’s C=O π, two lobes across the molecular plane', async () => {
    const { def2SinglePoint, orbitalSurface } = await import('../src/geometry/def2-single-point.worker');
    const { lewis } = await run('formamide');
    // a run of its own: the engine draws from its latest alone
    const { key, orbitals } = (await def2SinglePoint('hf', moleculeOf('formamide'), vendorFile))!;
    const space = orbitals!;
    const pi = lewis.orbitals.find((o) => o.character === 'pi')!;
    const surface = (await orbitalSurface({
      key, orbital: 'pi', coefficients: inEngineBasis(space, pi.coefficients), atoms: pi.atoms, mode: 'percentile', value: 0.8,
    }))!;
    expect(surface.vertexCount).toBeGreaterThan(500);
    // the plane's normal, from the N, C and O
    const [n, c, o] = moleculeOf('formamide').atoms;
    const [u, v] = [[n.x - c.x, n.y - c.y, n.z - c.z], [o.x - c.x, o.y - c.y, o.z - c.z]];
    const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const height = Math.hypot(...normal);
    const lobes = { above: new Set<number>(), below: new Set<number>() };
    for (let i = 0; i < surface.vertexCount; i++) {
      const p = [surface.positions[3 * i] - c.x, surface.positions[3 * i + 1] - c.y, surface.positions[3 * i + 2] - c.z];
      const above = (p[0] * normal[0] + p[1] * normal[1] + p[2] * normal[2]) / height;
      // at the nodal plane itself a grid point's rounding can tip a vertex over
      if (Math.abs(above) > 0.05) (above > 0 ? lobes.above : lobes.below).add(surface.phases[i]);
    }
    expect(lobes.above.size).toBe(1);
    expect(lobes.below.size).toBe(1);
    expect([...lobes.above][0]).toBe(-[...lobes.below][0]);
  }, 120_000);

  it('takes closed-shell main-group molecules alone, and says why of the rest', async () => {
    const { orbitalsRefusal } = await import('../src/render/rebuild');
    const refusal = (elements: string[], multiplicity?: number, method: 'gfn2' | Def2Method = 'hf') => {
      const currentMolecule: Molecule = { atoms: elements.map((element) => ({ element, x: 0, y: 0, z: 0 })), bonds: [], multiplicity };
      return orbitalsRefusal({ currentMolecule, display: { method }, def2: {}, def2Failed: {} } as unknown as Parameters<typeof orbitalsRefusal>[0]);
    };
    expect(refusal(['O', 'H', 'H'])).toBeNull();
    expect(refusal(['C', 'H', 'H', 'H'])).toMatch(/open shell/); // a doublet by its electron count
    expect(refusal(['O', 'O'], 3)).toMatch(/open shell/);
    expect(refusal(['Zn', 'Cl', 'Cl'])).toMatch(/main-group/);
    expect(refusal(['O', 'O'], 3, 'wb97xd')).toMatch(/ωB97X-D’s orbitals/);
    expect(refusal(['O', 'O'], 3, 'gfn2')).toBeNull(); // GFN2 localizes each spin
  });

  it('names the natural p orbitals along the molecule’s principal axes', async () => {
    const { space, lewis } = await run('formamide');
    // the axis of largest moment is the normal of a planar molecule: z
    const lonePair = lewis.orbitals.find((o) => o.character === 'lone pair' && o.atoms[0] === 0)!;
    const largest = lonePair.coefficients.reduce((best, c, i) => (Math.abs(c) > Math.abs(lonePair.coefficients[best]) ? i : best), 0);
    expect(space.basis[largest].label).toBe('N(1) 2pz');
    expect(Math.abs(lonePair.coefficients[largest])).toBeGreaterThan(0.99);
  }, 120_000);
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
