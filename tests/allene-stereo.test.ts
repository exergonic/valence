/**
 * A wedge at the end of an allene says which enantiomer is drawn: it stands
 * out of the page, and the other end lies in it. The names are CIP's helical
 * ones. Looking along the axis from the wedged end, (near) right to (far) up is
 * counterclockwise: M. OpenChemLib reads them from the 3D structure, knowing
 * nothing of the wedge; it reads the flat drawing to the same letter.
 */
import * as OCL from 'openchemlib';
import { describe, expect, it } from 'vitest';
import type { Molecule } from '../src/mol-parser';
import { embed3D, honourWedges } from '../src/geometry/embed';
import { hasWedgedAllene } from '../src/geometry/stereo-wedge';
import { stereodescriptors } from '../src/chem/stereodescriptors';
import { localGeometry, onCpuClock } from './helpers/local-geometry';

type Drawn = { elements: string[]; places: [number, number][]; bonds: [number, number, number, (1 | 6)?][] };

const sketch = ({ elements, places, bonds }: Drawn): Molecule => ({
  atoms: elements.map((element, i) => ({ element, x: places[i][0], y: places[i][1], z: 0 })),
  bonds: bonds.map(([atom1Index, atom2Index, order, stereo]) => ({ atom1Index, atom2Index, order, ...(stereo ? { stereo } : {}) })),
});

/** CH₃–CH=C=CH–CH₃, both methyls up the page, the left one on a wedge or hash. */
const pentadiene = (stereo?: 1 | 6): Drawn => ({
  elements: ['C', 'C', 'C', 'C', 'C'],
  places: [[-0.7, 1.2], [0, 0], [1.4, 0], [2.8, 0], [3.5, 1.2]],
  bonds: [[1, 0, 1, stereo], [1, 2, 2], [2, 3, 2], [3, 4, 1]],
});

const handedness = (molecule: Molecule) =>
  stereodescriptors(molecule)!.centres.map((c) => c.descriptor).filter((d) => d === 'M' || d === 'P').join('');

const built = (drawn: Drawn) => {
  const start = embed3D(sketch(drawn));
  return honourWedges(start.sketch, start.separated);
};

/** The drawing as OpenChemLib reads it, from its wedge. */
function drawnHandedness({ elements, places, bonds }: Drawn): string {
  const block = ['', '', '', `${String(elements.length).padStart(3)}${String(bonds.length).padStart(3)}  0  0  0  0  0  0  0  0999 V2000`,
    ...elements.map((e, i) => `${places[i].map((v) => v.toFixed(4).padStart(10)).join('')}    0.0000 ${e.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`),
    ...bonds.map(([i, j, order, stereo]) => [i + 1, j + 1, order, stereo ?? 0].map((v) => String(v).padStart(3)).join('')), 'M  END'].join('\n');
  const mol = OCL.Molecule.fromMolfile(block);
  mol.ensureHelperArrays(OCL.Molecule.cHelperCIP);
  return elements.map((_, i) => mol.getAtomCIPParity(i))
    .map((p) => (p === OCL.Molecule.cAtomCIPParityRorM ? 'M' : p === OCL.Molecule.cAtomCIPParitySorP ? 'P' : '')).join('');
}

describe('an allene drawn with a wedge', () => {
  it.each([[1, 'M'], [6, 'P']] as const)('penta-2,3-diene, stereo flag %i, starts %s, as drawn', (flag, name) => {
    const drawn = pentadiene(flag);
    const { molecule, warnings } = built(drawn);
    expect(handedness(molecule)).toBe(name);
    expect(drawnHandedness(drawn)).toBe(name);
    expect(warnings).toEqual([]);
  });

  it('turns with the drawing: the other methyl down, the axis up the page, the wedge on the other end', () => {
    const down = pentadiene(1);
    down.places[4] = [3.5, -1.2];
    expect(handedness(built(down).molecule)).toBe('P');

    const upright = pentadiene(1);
    upright.places = upright.places.map(([x, y]) => [-y, x]);
    expect(handedness(built(upright).molecule)).toBe('M');

    const otherEnd: Drawn = { ...pentadiene(), bonds: [[1, 0, 1], [1, 2, 2], [2, 3, 2], [3, 4, 1, 1]] };
    expect(handedness(built(otherEnd).molecule)).toBe(drawnHandedness(otherEnd));
    expect(handedness(built(otherEnd).molecule)).toBe('P');
  });

  it('agrees with OpenChemLib on four different groups, whatever the atom order', () => {
    // F(Cl)C=C=C(Br)CH₃, the Cl hashed as well as the F wedged
    const elements = ['Br', 'C', 'F', 'C', 'Cl', 'C', 'C'];
    const places: [number, number][] = [[3.5, 1.2], [1.4, 0], [-0.7, 1.2], [0, 0], [-0.7, -1.2], [2.8, 0], [3.5, -1.2]];
    for (const flag of [1, 6] as const) {
      const drawn: Drawn = { elements, places,
        bonds: [[3, 2, 1, flag], [3, 4, 1, flag === 1 ? 6 : 1], [3, 1, 2], [1, 5, 2], [5, 0, 1], [5, 6, 1]] };
      expect(drawnHandedness(drawn)).toMatch(/^[MP]$/);
      expect(handedness(built(drawn).molecule)).toBe(drawnHandedness(drawn));
    }
  });

  it('keeps its handedness through the optimisation, the two enantiomers alike in energy', async () => {
    const [m, p] = [(await onCpuClock(() => localGeometry(sketch(pentadiene(1)))))!, (await onCpuClock(() => localGeometry(sketch(pentadiene(6)))))!];
    expect([handedness(m.molecule), handedness(p.molecule)]).toEqual(['M', 'P']);
    expect([...m.warnings, ...p.warnings]).toEqual([]);
    expect(Math.abs(m.gfn2!.energyHartree - p.gfn2!.energyHartree)).toBeLessThan(5e-5); // 0.03 kcal/mol
  }, 60_000);

  it('says so when the drawing does not settle it', () => {
    const bothEnds: Drawn = { ...pentadiene(1), bonds: [[1, 0, 1, 1], [1, 2, 2], [2, 3, 2], [3, 4, 1, 1]] };
    expect(built(bothEnds).warnings).toEqual([expect.stringContaining('both ends are drawn out of the page')]);
    const inLine = pentadiene(1);
    inLine.places[4] = [4.2, 0];
    expect(built(inLine).warnings).toEqual([expect.stringContaining('in line with the axis')]);
  });

  it('is known to the panel, which then does not ask PubChem; other wedges are not', () => {
    expect(hasWedgedAllene(sketch(pentadiene(1)))).toBe(true);
    expect(hasWedgedAllene(sketch(pentadiene()))).toBe(false);
    // three cumulated double bonds: the ends lie in one plane
    expect(hasWedgedAllene(sketch({ elements: ['C', 'C', 'C', 'C', 'C', 'C'],
      places: [[-0.7, 1.2], [0, 0], [1.4, 0], [2.8, 0], [4.2, 0], [4.9, 1.2]],
      bonds: [[1, 0, 1, 1], [1, 2, 2], [2, 3, 2], [3, 4, 2], [4, 5, 1]] }))).toBe(false);
    // a wedge on an ordinary stereocentre
    expect(hasWedgedAllene(sketch({ elements: ['C', 'C', 'C', 'Br'], places: [[0, 0], [1.3, 0.7], [2.6, 0], [1.3, 2]],
      bonds: [[0, 1, 1], [1, 2, 1], [1, 3, 1, 1]] }))).toBe(false);
  });
});
