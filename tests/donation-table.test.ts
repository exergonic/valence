/**
 * The Donations table (src/ui/donation-table.ts): which rows an atom's
 * donations are, their order, and that the copied columns reproduce each
 * E(2) as q·F²/ΔE — on methanethiol's GFN2-xTB Lewis-structure orbitals.
 */
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Atom, Molecule } from '../src/mol-parser';
import { gfn2Ladders, gfn2OrbitalSpace } from '../src/chem/gfn2-xtb/orbital-ladder';
import { lewisOrbitals, type Donation, type LewisOrbitals } from '../src/chem/localized-orbitals/lewis-orbitals';
import {
  BY_E2, E2_FLOOR_EV, E2_SHOWN_EV, donationRows, donationsText, involvesAtoms, orderDonations,
} from '../src/ui/donation-table';
import { localGeometry } from './helpers/local-geometry';

beforeAll(() => {
  const globals = globalThis as unknown as Record<string, unknown>;
  if (typeof globals.self === 'undefined') globals.self = globalThis;
});
const vendorFile = (name: string) => fileURLToPath(new URL(`../vendor/occ-wasm/${name}`, import.meta.url));
const KCAL_PER_EV = 23.060549;
const KCAL_PER_HARTREE = 627.5094740631;

/** Methanethiol, C1–S2 drawn, its hydrogens filled and the structure optimised. */
async function methanethiol(): Promise<{ molecule: Molecule; lewis: LewisOrbitals }> {
  const atoms: Atom[] = [{ element: 'C', x: 0, y: 0, z: 0 }, { element: 'S', x: 1.3, y: 0.75, z: 0 }];
  const molecule = (await localGeometry({ atoms, bonds: [{ atom1Index: 0, atom2Index: 1, order: 1 }] }))!.molecule;
  const { propertiesAt } = await import('../src/geometry/gfn2-refine.worker');
  const properties = await propertiesAt(molecule, vendorFile);
  const result = lewisOrbitals(molecule, gfn2OrbitalSpace(gfn2Ladders(molecule, properties!)!.alpha)!);
  if ('refusal' in result) throw new Error(result.refusal);
  return { molecule, lewis: result.lewis };
}

describe('the Donations table', () => {
  it('an atom chosen: every donation it takes part in, down to the floor, and none without it', async () => {
    const { molecule, lewis } = await methanethiol();
    const { orbitals, donation } = lewis;
    const sulfur = 1;
    const thiolH = molecule.bonds.flatMap((b) => [[b.atom1Index, b.atom2Index], [b.atom2Index, b.atom1Index]])
      .find(([a, h]) => a === sulfur && molecule.atoms[h].element === 'H')![1];
    const all = donationRows(orbitals, donation, []);
    const onSulfur = donationRows(orbitals, donation, [sulfur]);
    expect(all.every((d) => d.e2 >= E2_SHOWN_EV)).toBe(true);
    expect(onSulfur.every((d) => d.e2 >= E2_FLOOR_EV && involvesAtoms(orbitals, d, [sulfur]))).toBe(true);
    // the threshold no longer hides a sulfur donation: every one at or over the floor is there
    const expected = orbitals.flatMap((donor, i) => orbitals.map((acceptor, j) => ({ i, j, donor, acceptor })))
      .filter(({ i, j, donor, acceptor }) => donor.occupied && !acceptor.occupied && donation[i][j] >= E2_FLOOR_EV
        && (donor.atoms.includes(sulfur) || acceptor.atoms.includes(sulfur)));
    expect(onSulfur.length).toBe(expected.length);
    expect(onSulfur.some((d) => d.e2 < E2_SHOWN_EV)).toBe(true);
    // both atoms (S and its H): fewer than S's alone — S's lone pairs into C–H σ* drop out — each touching both
    const both = donationRows(orbitals, donation, [sulfur, thiolH]);
    expect(both.length).toBeGreaterThan(0);
    expect(both.length).toBeLessThan(onSulfur.length);
    expect(both.every((d) => involvesAtoms(orbitals, d, [thiolH]) && involvesAtoms(orbitals, d, [sulfur]))).toBe(true);
  });

  it('copies each E(2) with the gap, coupling and occupancy that give it back as q·F²/ΔE', async () => {
    const { lewis } = await methanethiol();
    const { orbitals, donation, couplings } = lewis;
    const rows = donationRows(orbitals, donation, [1]);
    const names = orbitals.map((_, i) => `orbital ${i}`);
    const text = donationsText(rows, orbitals, couplings, names, ['a heading']);
    const lines = text.trimEnd().split('\n');
    expect(lines[0]).toBe('a heading');
    expect(lines[2].split('\t')).toHaveLength(6);
    const body = lines.slice(3).map((line) => line.split('\t'));
    expect(body).toHaveLength(rows.length);
    for (const [, , e2, gap, coupling, q] of body) {
      const recomputed = Number(q) * Number(coupling) ** 2 / Number(gap) * KCAL_PER_HARTREE;
      // the printed digits only: E(2) to 0.01 kcal/mol, the rest to five places
      expect(Math.abs(recomputed - Number(e2))).toBeLessThan(0.02 + 0.002 * Number(e2));
    }
    expect(Number(body[0][2])).toBeCloseTo(rows[0].e2 * KCAL_PER_EV, 2);
  });
});

describe('the order of the rows', () => {
  const name = (i: number) => ['C10-H11 σ*', 'C2-H3 σ*', 'S1(LP)', 'S1(LP)', 'C2-S1 σ'][i];
  const rows: Donation[] = [
    { donor: 2, acceptor: 0, e2: 0.02 },
    { donor: 3, acceptor: 1, e2: 0.09 },
    { donor: 4, acceptor: 0, e2: 0.05 },
  ];
  it('by E(2), strongest first, as NBO lists them', () => {
    expect(orderDonations(rows, BY_E2, name).map((d) => d.e2)).toEqual([0.09, 0.05, 0.02]);
  });
  it('by acceptor, atom numbers in number order: C2 before C10', () => {
    expect(orderDonations(rows, { column: 'acceptor', descending: false }, name).map((d) => d.acceptor))
      .toEqual([1, 0, 0]);
  });
  it('by donor, two orbitals of one name strongest first, either way round', () => {
    expect(orderDonations(rows, { column: 'donor', descending: false }, name).map((d) => d.donor))
      .toEqual([4, 3, 2]);
    expect(orderDonations(rows, { column: 'donor', descending: true }, name).map((d) => d.donor))
      .toEqual([3, 2, 4]);
  });
});
