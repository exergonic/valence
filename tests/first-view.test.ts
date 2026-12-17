/**
 * A structure is first seen as its sketch lies on the page, turned and never
 * bent to it (view-orientation.ts, drawn-positions.ts).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseMolBlock, type Molecule } from '../src/mol-parser';
import { embed3D } from '../src/geometry/embed';
import { drawnPositionsOnto, withDrawnPositions } from '../src/geometry/drawn-positions';
import { firstView, presentingFrame } from '../src/render/view-orientation';
import { crossProduct, vecDot, type Vec3 } from '../src/utils/vec3';
import { EXAMPLES } from '../src/ui/examples';
import * as SKETCHES from './references/sketches';

const fixture = (name: string) => parseMolBlock(readFileSync(new URL(`./references/stereo/${name}`, import.meta.url), 'utf8'));
const built = (sketch: Molecule) => embed3D(withDrawnPositions(sketch)).separated;

/** Each atom on the screen: across, up, and toward the reader. */
function onScreen(molecule: Molecule): Vec3[] {
  const { centre, right, up, toward } = firstView(molecule);
  return molecule.atoms.map((a) => {
    const r: Vec3 = [a.x - centre[0], a.y - centre[1], a.z - centre[2]];
    return [vecDot(r, right), vecDot(r, up), vecDot(r, toward)];
  });
}

/** How many of the sketch's bonds point on the screen within 30° of the way they were drawn. */
function bondsAsDrawn(sketch: Molecule, screen: Vec3[]): number {
  return sketch.bonds.filter(({ atom1Index: i, atom2Index: j }) => {
    const seen = [screen[j][0] - screen[i][0], screen[j][1] - screen[i][1]];
    const drawn = [sketch.atoms[j].x - sketch.atoms[i].x, sketch.atoms[j].y - sketch.atoms[i].y];
    const cosine = (seen[0] * drawn[0] + seen[1] * drawn[1]) / (Math.hypot(...seen) * Math.hypot(...drawn));
    return cosine > Math.cos(Math.PI / 6);
  }).length;
}

/** The atoms of a molecule in another order, as a fetched record has them. */
function renumbered(molecule: Molecule): Molecule {
  const n = molecule.atoms.length;
  const to = molecule.atoms.map((_, i) => (i % 2 === 0 ? i / 2 : n - (i + 1) / 2)); // evens first, odds from the end
  const atoms: Molecule['atoms'] = new Array(n);
  molecule.atoms.forEach((a, i) => { atoms[to[i]] = { element: a.element, x: a.x, y: a.y, z: a.z }; });
  return { atoms, bonds: molecule.bonds.map((b) => ({ atom1Index: to[b.atom1Index], atom2Index: to[b.atom2Index], order: b.order })) };
}

describe('the first view', () => {
  it('lays the sketches on the page as drawn: at least 80 % of all their bonds', () => {
    let bonds = 0;
    let asDrawn = 0;
    for (const block of Object.values(SKETCHES)) {
      const sketch = parseMolBlock(block);
      bonds += sketch.bonds.length;
      asDrawn += bondsAsDrawn(sketch, onScreen(built(sketch)));
    }
    expect(bonds).toBeGreaterThan(300);
    expect(asDrawn / bonds).toBeGreaterThan(0.8);
  });

  it.each(['NAPHTHALENE', 'OCTANE', 'TRANS_BUTENE', 'METHYLCYCLOHEXANE', 'TRANS_DECALIN'] as const)('%s: every bond', (name) => {
    const sketch = parseMolBlock(SKETCHES[name]);
    expect(bondsAsDrawn(sketch, onScreen(built(sketch)))).toBe(sketch.bonds.length);
  });

  it('is a right-handed frame: a molecule is turned, never mirrored', () => {
    const { right, up, toward } = firstView(built(parseMolBlock(SKETCHES.CAMPHOR_1R)));
    expect(vecDot(crossProduct(right, up), toward)).toBeCloseTo(1, 9);
  });

  it('brings a wedge’s atom toward the reader, and sends a hash’s away', () => {
    const at = (drawing: Molecule) => {
      const bond = drawing.bonds.find((b) => b.stereo)!;
      const screen = onScreen(built(drawing));
      return screen[bond.atom2Index][2] - screen[bond.atom1Index][2];
    };
    const wedge = parseMolBlock(SKETCHES.HEXAN_2_AMINE_WEDGED);
    const flag = wedge.bonds.find((b) => b.stereo)!.stereo;
    expect(Math.sign(at(wedge))).toBe(flag === 1 ? 1 : -1);
    const other: Molecule = { ...wedge, bonds: wedge.bonds.map((b) => (b.stereo ? { ...b, stereo: flag === 1 ? 6 : 1 } : b)) };
    expect(Math.sign(at(other))).toBe(flag === 1 ? -1 : 1);
  });

  it('points a straight skeleton the way it was drawn, the rest as unsketched', () => {
    for (const [x, y] of [[0, 1], [1, 0], [-1, 1]]) {
      const propyne: Molecule = {
        atoms: [0, 1, 2].map((k) => ({ element: 'C', x: 1.4 * k * x, y: 1.4 * k * y, z: 0 })),
        bonds: [{ atom1Index: 0, atom2Index: 1, order: 1 }, { atom1Index: 1, atom2Index: 2, order: 3 }],
      };
      expect(bondsAsDrawn(propyne, onScreen(built(propyne)))).toBe(2);
    }
  });

  it('keeps the old view where there is no sketch, one heavy atom, or a VSEPR shape', () => {
    const benzene = parseMolBlock(EXAMPLES.find((e) => e.name.startsWith('Benzene'))!.mol);
    expect(firstView(benzene)).toEqual(presentingFrame(benzene.atoms));
    const methane = built({ atoms: [{ element: 'C', x: 0, y: 0, z: 0 }], bonds: [] });
    expect(firstView(methane)).toEqual(presentingFrame(methane.atoms));
    // SF₆ and PCl₅, whose sketches are flat stars of bonds
    for (const name of ['Sulfur hexafluoride', 'Phosphorus pentachloride', 'Sulfur tetrafluoride']) {
      const structure = parseMolBlock(EXAMPLES.find((e) => e.name.startsWith(name))!.mol);
      const star = structure.atoms.map((_, i) => (i === 0 ? [0, 0] : [Math.cos(i), Math.sin(i)]));
      const drawn: Molecule = { ...structure, atoms: structure.atoms.map((a, i) => ({ ...a, drawn: [star[i][0], star[i][1], 0] })) };
      expect(firstView(drawn)).toEqual(presentingFrame(structure.atoms));
    }
  });
});

describe('a fetched structure', () => {
  it('has its atoms matched to the sketch’s, whatever their order', () => {
    for (const name of ['CAMPHOR_1R', 'BETA_D_GLUCOSE', 'MENTHOL', 'DIPHENYLETHANE', 'CUBANE', 'ADAMANTANE'] as const) {
      const sketch = parseMolBlock(SKETCHES[name]);
      const fetched = drawnPositionsOnto(renumbered(built(sketch)), sketch);
      const heavy = fetched.atoms.filter((a) => a.element !== 'H');
      expect(heavy.every((a) => a.drawn), name).toBe(true);
      // seen as well as the same structure with its own atom order — give or
      // take a bond: between matches its symmetry allows (camphor's two methyls)
      // the fit weighs distances, not how many angles pass 30°
      const screen = onScreen(fetched);
      const order = sketch.atoms.map((s) => fetched.atoms.findIndex((a) => a.drawn?.[0] === s.x && a.drawn?.[1] === s.y));
      expect(bondsAsDrawn(sketch, order.map((i) => screen[i])), name)
        .toBeGreaterThanOrEqual(bondsAsDrawn(sketch, onScreen(built(sketch))) - 1);
    }
  });

  it('lies as drawn from PubChem’s own pair of records: L-alanine, its wedge toward the reader', () => {
    const sketch = fixture('pc-L-alanine.sdf');
    const fetched = drawnPositionsOnto(fixture('pc-L-alanine-3d.sdf'), sketch);
    const screen = onScreen(fetched);
    const of = (i: number) => fetched.atoms.findIndex((a) => a.drawn?.[0] === sketch.atoms[i].x && a.drawn?.[1] === sketch.atoms[i].y);
    const bond = sketch.bonds.find((b) => b.stereo && sketch.atoms[b.atom2Index].element !== 'H')!;
    const lift = screen[of(bond.atom2Index)][2] - screen[of(bond.atom1Index)][2];
    expect(Math.sign(lift)).toBe(bond.stereo === 1 ? 1 : -1);
  });

  it('is left as it came when the atoms do not correspond', () => {
    const fetched = built(parseMolBlock(SKETCHES.BUTANE));
    const bare: Molecule = { ...fetched, atoms: fetched.atoms.map(({ element, x, y, z }) => ({ element, x, y, z })) };
    expect(drawnPositionsOnto(bare, parseMolBlock(SKETCHES.PENTANE)).atoms.some((a) => a.drawn)).toBe(false);
  });
});
