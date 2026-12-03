/**
 * The symmetry elements: are the operations gathered into the elements a
 * character table lists, each named as the table names it?
 *
 * The structures are the DFT minima of tests/references/dft (see its README),
 * snapped to their point group as the app shows them — and, for the
 * textbook four, also as they came from ORCA, a few hundredths of a mÅ off,
 * which the elements must not notice.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Molecule } from '../src/mol-parser';
import { parseMolBlock } from '../src/mol-parser';
import { symmetrizeMolecule } from '../src/geometry/symmetrize';
import { symmetryElements, type SymmetryElements } from '../src/geometry/symmetry-elements';
import { vecDot as dot } from '../src/utils/vec3';

function dftMinimum(file: string): Molecule {
  const lines = readFileSync(new URL(`./references/dft/${file}.xyz`, import.meta.url), 'utf8').trim().split(/\r?\n/).slice(2);
  const atoms = lines.map((line) => {
    const [element, x, y, z] = line.trim().split(/\s+/);
    return { element, x: Number(x), y: Number(y), z: Number(z), charge: 0 };
  });
  return { atoms, bonds: [] };
}

const snapped = (file: string): Molecule => ({ atoms: symmetrizeMolecule(dftMinimum(file)).atoms, bonds: [] });

/** The elements as a character table's header counts them: "3 σv". */
function census(elements: SymmetryElements): Record<string, number> {
  const count: Record<string, number> = {};
  for (const label of [...elements.axes.map((a) => a.label), ...elements.mirrors.map((m) => m.label)]) {
    count[label] = (count[label] ?? 0) + 1;
  }
  if (elements.inversion) count.i = 1;
  return count;
}

const principalOf = (elements: SymmetryElements) => elements.axes.filter((a) => a.principal).map((a) => a.label);

describe('the symmetry elements', () => {
  it('water: a C2 and two σv', () => {
    for (const molecule of [snapped('water'), dftMinimum('water')]) {
      const elements = symmetryElements(molecule);
      expect(elements.symbol).toBe('C2v');
      expect(census(elements)).toEqual({ 'C₂': 1, σv: 2 });
      expect(principalOf(elements)).toEqual(['C₂']);
      // the C2 passes through O alone; one mirror is the molecular plane
      expect(elements.axes[0].atoms.map((i) => molecule.atoms[i].element)).toEqual(['O']);
      expect(elements.mirrors.map((m) => m.atoms.length).sort()).toEqual([1, 3]);
    }
  });

  it('ammonia: a C3 and three σv', () => {
    for (const molecule of [snapped('ammonia'), dftMinimum('ammonia')]) {
      const elements = symmetryElements(molecule);
      expect(elements.symbol).toBe('C3v');
      expect(census(elements)).toEqual({ 'C₃': 1, σv: 3 });
      expect(principalOf(elements)).toEqual(['C₃']);
    }
  });

  it('methane: four C3, three C2 that are also S4, six σd — and no principal axis', () => {
    for (const molecule of [snapped('methane'), dftMinimum('methane')]) {
      const elements = symmetryElements(molecule);
      expect(elements.symbol).toBe('Td');
      expect(census(elements)).toEqual({ 'C₃': 4, 'C₂ / S₄': 3, σd: 6 });
      expect(principalOf(elements)).toEqual([]);
      // each C3 runs along a C–H bond: through C and one H
      for (const axis of elements.axes.filter((a) => a.order === 3)) {
        expect(axis.atoms.map((i) => molecule.atoms[i].element).sort()).toEqual(['C', 'H']);
      }
    }
  });

  it('benzene: the D6h set', () => {
    for (const molecule of [snapped('benzene'), dftMinimum('benzene')]) {
      const elements = symmetryElements(molecule);
      expect(elements.symbol).toBe('D6h');
      expect(census(elements)).toEqual({ 'C₆ / S₆': 1, 'C₂′': 3, 'C₂″': 3, σh: 1, σv: 3, σd: 3, i: 1 });
      const principal = elements.axes.find((a) => a.principal)!;
      expect(principal.properOrders).toEqual([6, 3, 2]);
      // C2′ through atoms (C and H at each end), C2″ between the bonds
      for (const axis of elements.axes.filter((a) => a.label === 'C₂′')) expect(axis.atoms.length).toBe(4);
      for (const axis of elements.axes.filter((a) => a.label === 'C₂″')) expect(axis.atoms.length).toBe(0);
      // σv contains a C2′, σd a C2″
      for (const mirror of elements.mirrors.filter((m) => m.label === 'σv')) expect(mirror.atoms.length).toBe(4);
      for (const mirror of elements.mirrors.filter((m) => m.label === 'σd')) expect(mirror.atoms.length).toBe(0);
      // σh is the ring's plane, perpendicular to the C6
      const sigmaH = elements.mirrors.find((m) => m.label === 'σh')!;
      expect(Math.abs(dot(sigmaH.normal, principal.direction))).toBeCloseTo(1, 6);
      expect(sigmaH.atoms.length).toBe(12);
    }
  });

  it('names the other families as their tables do', () => {
    const expected: Array<[string, string, Record<string, number>, string[]]> = [
      // the S4 makes allene's C=C=C axis principal; its mirrors bisect the C2′s
      ['allene', 'D2d', { 'C₂ / S₄': 1, 'C₂′': 2, σd: 2 }, ['C₂ / S₄']],
      ['xenon-tetrafluoride', 'D4h', { 'C₄ / S₄': 1, 'C₂′': 2, 'C₂″': 2, σh: 1, σv: 2, σd: 2, i: 1 }, ['C₄ / S₄']],
      ['phosphorus-pentachloride', 'D3h', { 'C₃ / S₃': 1, 'C₂′': 3, σh: 1, σv: 3 }, ['C₃ / S₃']],
      ['bromine-pentafluoride', 'C4v', { 'C₄': 1, σv: 2, σd: 2 }, ['C₄']],
      ['SF6', 'Oh', { 'C₄ / S₄': 3, 'C₃ / S₆': 4, 'C₂': 6, σh: 3, σd: 6, i: 1 }, []],
      // no axis is principal, so the three mirrors are plain σ
      ['ethene', 'D2h', { 'C₂': 3, σ: 3, i: 1 }, []],
      ['dichlorofluoromethane', 'Cs', { σh: 1 }, []],
    ];
    for (const [file, symbol, count, principal] of expected) {
      const elements = symmetryElements(snapped(file));
      expect(`${file}: ${elements.symbol}`).toBe(`${file}: ${symbol}`);
      expect({ file, ...census(elements) }).toEqual({ file, ...count });
      expect({ file, principal: principalOf(elements) }).toEqual({ file, principal });
    }
  });

  it('BrF5: σv through the F atoms, σd between them', () => {
    const molecule = snapped('bromine-pentafluoride');
    const elements = symmetryElements(molecule);
    for (const mirror of elements.mirrors) {
      // Br and the axial F lie in every mirror; σv holds two equatorial F as well
      expect({ label: mirror.label, atoms: mirror.atoms.length }).toEqual({ label: mirror.label, atoms: mirror.label === 'σv' ? 4 : 2 });
    }
  });

  it('a linear molecule: the C∞ axis, and σh and i when it is centrosymmetric', () => {
    const ethyne = symmetryElements(snapped('ethyne'));
    expect(ethyne.symbol).toBe('D∞h');
    expect(census(ethyne)).toEqual({ 'C∞ / S∞': 1, σh: 1, i: 1 });
    expect(ethyne.continuous.length).toBe(2);
    const hf = symmetryElements(snapped('hydrogen-fluoride'));
    expect(hf.symbol).toBe('C∞v');
    expect(census(hf)).toEqual({ 'C∞': 1 });
    expect(hf.continuous.length).toBe(1);
  });

  it('a molecule with no symmetry has no elements', () => {
    // PubChem's L-alanine conformer, which is chiral and has nothing
    const sdf = readFileSync(new URL('./references/stereo/pc-L-alanine-3d.sdf', import.meta.url), 'utf8');
    const elements = symmetryElements(parseMolBlock(sdf));
    expect(elements.symbol).toBe('C1');
    expect(census(elements)).toEqual({});
    expect(elements.continuous).toEqual([]);
  });

  it('every element passes through the centre, and its operation maps the atoms onto themselves', () => {
    // the drawn element is the operation's: reflect every atom in each plane
    // and rotate it about each axis by 2π/n, and it must land on an atom of
    // its own element
    for (const file of ['benzene', 'methane', 'SF6', 'phosphorus-pentachloride']) {
      const molecule = snapped(file);
      const elements = symmetryElements(molecule);
      const centred = molecule.atoms.map((a) => [a.x - elements.centre[0], a.y - elements.centre[1], a.z - elements.centre[2]] as [number, number, number]);
      const lands = (image: (p: [number, number, number]) => number[]) => centred.every((p, i) => {
        const q = image(p);
        return centred.some((r, j) => molecule.atoms[j].element === molecule.atoms[i].element && Math.hypot(q[0] - r[0], q[1] - r[1], q[2] - r[2]) < 1e-3);
      });
      for (const m of elements.mirrors) {
        expect(lands((p) => { const d = 2 * dot(p, m.normal); return [p[0] - d * m.normal[0], p[1] - d * m.normal[1], p[2] - d * m.normal[2]]; })).toBe(true);
      }
      for (const a of elements.axes) {
        const [x, y, z] = a.direction;
        const t = (2 * Math.PI) / a.order;
        const c = Math.cos(t), s = Math.sin(t), k = 1 - c;
        expect(lands((p) => [
          (k * x * x + c) * p[0] + (k * x * y - s * z) * p[1] + (k * x * z + s * y) * p[2],
          (k * x * y + s * z) * p[0] + (k * y * y + c) * p[1] + (k * y * z - s * x) * p[2],
          (k * x * z - s * y) * p[0] + (k * y * z + s * x) * p[1] + (k * z * z + c) * p[2],
        ])).toBe(true);
      }
    }
  });
});
