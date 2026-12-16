/**
 * Where the VSEPR picture puts a radical's odd electron (assign-orbitals.ts):
 * in the p orbital its hybrids leave free, or, when that p is in a π bond, in
 * a hybrid of its own — an electron domain, so the vinyl radical is bent. At
 * ωB97X-D3/def2-TZVP minima (tests/references/dft), the radical carbon first.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Atom, Molecule } from '../src/mol-parser';
import { assignOrbitals } from '../src/chem/vsepr/assign-orbitals';
import { vseprShapeMismatches } from '../src/chem/vsepr/compare-shape';
import { oddElectronDirectionsByAtom } from '../src/chem/vsepr/orient-lone-pairs';
import { embed3D } from '../src/geometry/embed';
import { vecDot, vecNormalize, vecSub, type Vec3 } from '../src/utils/vec3';
import { localGeometry } from './helpers/local-geometry';

type Bond = [number, number, number];

/** A reference geometry: its heavy atoms' bonds as drawn, each H on the atom nearest it. */
function reference(file: string, heavyBonds: Bond[]): Molecule {
  const lines = readFileSync(new URL(`./references/dft/${file}.xyz`, import.meta.url), 'utf8').trim().split(/\r?\n/).slice(2);
  const atoms: Atom[] = lines.map((line, i) => {
    const [element, x, y, z] = line.trim().split(/\s+/);
    return { element, x: Number(x), y: Number(y), z: Number(z), ...(i === 0 ? { radical: 1 as const } : {}) };
  });
  const bonds = heavyBonds.map(([atom1Index, atom2Index, order]) => ({ atom1Index, atom2Index, order }));
  atoms.forEach((h, i) => {
    if (h.element !== 'H') return;
    const distance = (a: Atom) => Math.hypot(a.x - h.x, a.y - h.y, a.z - h.z);
    const heavy = atoms.map((a, j) => ({ a, j })).filter(({ a }) => a.element !== 'H');
    const nearest = heavy.reduce((best, c) => (distance(c.a) < distance(best.a) ? c : best));
    bonds.push({ atom1Index: nearest.j, atom2Index: i, order: 1 });
  });
  return { atoms, bonds };
}

/** Heavy atoms only, as sketched, the first with the dot. */
const sketch = (elements: string[], bonds: Bond[]): Molecule => ({
  atoms: elements.map((element, i) => ({ element, x: 1.3 * i, y: (i % 2) * 0.75, z: 0, ...(i === 0 ? { radical: 1 as const } : {}) })),
  bonds: bonds.map(([atom1Index, atom2Index, order]) => ({ atom1Index, atom2Index, order })),
});

const METHYL = () => reference('methyl-radical', []);
const VINYL = () => reference('vinyl-radical', [[0, 1, 2]]);
const FORMYL = () => reference('formyl-radical', [[0, 1, 2]]);
const PHENYL = () => reference('phenyl-radical', [[0, 1, 2], [1, 2, 1], [2, 3, 2], [3, 4, 1], [4, 5, 2], [5, 0, 1]]);
const CF3 = () => reference('trifluoromethyl-radical', [[0, 1, 1], [0, 2, 1], [0, 3, 1]]);
const BUTADIENYL = () => reference('butadien-2-yl-radical', [[0, 1, 2], [0, 2, 1], [2, 3, 2]]);

describe('a radical’s odd electron', () => {
  it('takes the free p of CH₃•: sp², flat', () => {
    expect(assignOrbitals(METHYL())[0]).toMatchObject({ hybridization: 'sp²', lonePairs: 0, oddElectronInHybrid: false, hasPi: true });
  });

  it('takes a hybrid where the p is in a π bond: vinyl, formyl and phenyl are sp², not sp', () => {
    // phenyl's neighbours have π bonds too, but the ring keeps it bent
    for (const molecule of [VINYL(), FORMYL(), PHENYL()]) {
      expect(assignOrbitals(molecule)[0]).toMatchObject({ hybridization: 'sp²', lonePairs: 0, oddElectronInHybrid: true, hasPi: true });
    }
  });

  it('has its p on the C₃ axis of CF₃•, pyramidal though the count says sp²', () => {
    const { atoms, bonds } = CF3();
    // whichever C–F bond is listed first: the p used to be square to that one
    for (const order of [[0, 1, 2], [1, 2, 0], [2, 0, 1]]) {
      const [carbon] = assignOrbitals({ atoms, bonds: order.map((i) => bonds[i]) });
      expect(carbon).toMatchObject({ hybridization: 'sp²', oddElectronInHybrid: false, hasPi: true });
      const toF = [1, 2, 3].map((i) => vecDot(carbon.piDirection!,
        vecNormalize([atoms[i].x - atoms[0].x, atoms[i].y - atoms[0].y, atoms[i].z - atoms[0].z])));
      // equal angles to all three, about 18° past the 90° of a flat centre
      expect(Math.abs(toF[0])).toBeGreaterThan(0.25);
      expect(toF[1]).toBeCloseTo(toF[0], 2);
      expect(toF[2]).toBeCloseTo(toF[0], 2);
    }
  });

  it('takes a hybrid beside a lone pair (H₂C=N•), and at the end of a triple bond (HC≡C•)', () => {
    const iminyl = embed3D(sketch(['N', 'C'], [[0, 1, 2]])).separated;
    expect(assignOrbitals(iminyl)[0]).toMatchObject({ hybridization: 'sp²', lonePairs: 1, oddElectronInHybrid: true });
    const ethynyl = embed3D(sketch(['C', 'C'], [[0, 1, 3]])).separated;
    expect(assignOrbitals(ethynyl)[0]).toMatchObject({ hybridization: 'sp', lonePairs: 0, oddElectronInHybrid: true });
  });

  it('is in a second p where it delocalizes: buta-1,3-dien-2-yl is straight, sp', () => {
    expect(assignOrbitals(BUTADIENYL())[0]).toMatchObject({ hybridization: 'sp', lonePairs: 0, oddElectronInHybrid: false });
  });

  it('points away from vinyl’s two bonds, in their plane, its p lined up with the other carbon’s', () => {
    const vinyl = VINYL();
    const orbitals = assignOrbitals(vinyl);
    const at = (i: number): Vec3 => [vinyl.atoms[i].x, vinyl.atoms[i].y, vinyl.atoms[i].z];
    const bonds = vinyl.bonds.filter((b) => b.atom1Index === 0 || b.atom2Index === 0)
      .map((b) => vecNormalize(vecSub(at(b.atom1Index === 0 ? b.atom2Index : b.atom1Index), at(0))));
    const direction = oddElectronDirectionsByAtom(vinyl, orbitals)[0]!;
    expect(bonds).toHaveLength(2);
    expect(vecDot(direction, bonds[0])).toBeCloseTo(vecDot(direction, bonds[1]), 6);
    expect(vecDot(direction, bonds[0])).toBeLessThan(0);
    expect(Math.abs(vecDot(direction, orbitals[0].piDirection!))).toBeLessThan(1e-3);
    // one π bond needs its two p orbitals side by side; the carbon called sp had its p in the plane
    expect(Math.abs(vecDot(orbitals[0].piDirection!, orbitals[1].piDirection!))).toBeGreaterThan(0.999);
    // every other atom has none
    expect(oddElectronDirectionsByAtom(vinyl, orbitals).filter(Boolean)).toHaveLength(1);
  });

  it('leaves no centre called a shape VSEPR does not predict, bent or straight', () => {
    for (const molecule of [METHYL(), VINYL(), FORMYL(), PHENYL(), BUTADIENYL()]) expect(vseprShapeMismatches(molecule)).toEqual([]);
  });

  it('starts 1-methylvinyl bent, and GFN2 finishes: from a straight start it returned nothing', async () => {
    const result = (await localGeometry(sketch(['C', 'C', 'C'], [[0, 1, 2], [0, 2, 1]])))!;
    expect(result.engine).toBe('gfn2');
    expect(result.gfn2!.converged).toBe(true);
    const [c, u, v] = [0, 1, 2].map((i) => result.molecule.atoms[i]).map((a): Vec3 => [a.x, a.y, a.z]);
    const angle = (Math.acos(vecDot(vecNormalize(vecSub(u, c)), vecNormalize(vecSub(v, c)))) * 180) / Math.PI;
    expect(angle).toBeGreaterThan(135); // ωB97X-D3 140.5°, GFN2 142.5°
    expect(angle).toBeLessThan(150);
  });
});
