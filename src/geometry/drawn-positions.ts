/**
 * Where each atom of a 3D structure was drawn. The structure first appears as
 * its sketch lies on the page (view-orientation.ts), so its atoms carry their
 * places there. A local build keeps the sketch's atoms and their order, and the
 * places ride along; a fetched structure is numbered afresh, and its atoms are
 * first matched to the sketch's.
 */
import type { Molecule } from '../mol-parser';
import { implicitHydrogenCounts } from '../chem/fill-hydrogens';
import { bestRotation } from '../utils/superpose';
import type { Vec3 } from '../utils/vec3';

/** How far off the page a wedge lifts its atom, as a share of a drawn bond. */
const WEDGE_RISE = 0.6;
/** Enough for any ring system's own symmetry (cubane 48); past it the best of
 *  those tried will do, since it only chooses how the structure is first seen. */
const MAX_MATCHES = 2000;

/** The sketch, its atoms carrying their places on the page: x across, y up,
 *  and toward the reader or away for an atom at the wide end of a wedge or
 *  hash. Hydrogens are left out: the structure is faced by its skeleton. */
export function withDrawnPositions(sketch: Molecule): Molecule {
  const rise = sketch.atoms.map(() => 0);
  for (const { atom1Index, atom2Index, stereo } of sketch.bonds) {
    if (stereo !== 1 && stereo !== 6) continue;
    const [from, to] = [sketch.atoms[atom1Index], sketch.atoms[atom2Index]];
    rise[atom2Index] = (stereo === 1 ? 1 : -1) * WEDGE_RISE * Math.hypot(to.x - from.x, to.y - from.y);
  }
  return {
    ...sketch,
    atoms: sketch.atoms.map((a, i) => (a.element === 'H' ? a : { ...a, drawn: [a.x, a.y, rise[i]] as Vec3 })),
  };
}

/**
 * A fetched structure, each heavy atom given the place of the sketch's atom it
 * is. Atoms correspond when element, charge, hydrogens and neighbours do; bond
 * orders are not compared, since a ring's double bonds may be drawn either way
 * round. Where the molecule's own symmetry allows several matches, the one
 * whose structure lies best on the drawing is taken.
 */
export function drawnPositionsOnto(fetched: Molecule, sketch: Molecule): Molecule {
  const drawn = withDrawnPositions(sketch).atoms;
  const a = skeleton(sketch, true);
  const b = skeleton(fetched, false);
  if (a.heavy.length !== b.heavy.length) return fetched;

  // outward from atom to bonded atom, so each choice is checked at once
  const order: number[] = [];
  for (const first of a.heavy) {
    if (order.includes(first)) continue;
    order.push(first);
    for (let k = order.length - 1; k < order.length; k++) {
      for (const nb of a.neighbours[order[k]]) if (!order.includes(nb)) order.push(nb);
    }
  }

  const about = (points: Vec3[]): Vec3[] => {
    const mean = [0, 1, 2].map((k) => points.reduce((s, p) => s + p[k], 0) / points.length);
    return points.map((p) => [p[0] - mean[0], p[1] - mean[1], p[2] - mean[2]]);
  };
  const targets = about(order.map((i) => drawn[i].drawn!));
  const match = new Map<number, number>(); // sketch atom → fetched atom
  const taken = new Set<number>();
  let best: { score: number; match: Map<number, number> } | null = null;
  let tried = 0;
  const extend = (depth: number): void => {
    if (tried >= MAX_MATCHES) return;
    if (depth === order.length) {
      tried += 1;
      const points = about(order.map((i): Vec3 => {
        const { x, y, z } = fetched.atoms[match.get(i)!];
        return [x, y, z];
      }));
      const { score } = bestRotation(points, targets);
      if (!best || score > best.score + 1e-6) best = { score, match: new Map(match) };
      return;
    }
    const i = order[depth];
    const placed = a.neighbours[i].filter((nb) => match.has(nb));
    const candidates = placed.length > 0 ? b.neighbours[match.get(placed[0])!] : b.heavy;
    for (const j of candidates) {
      if (taken.has(j) || b.label[j] !== a.label[i]) continue;
      if (!placed.every((nb) => b.neighbours[j].includes(match.get(nb)!))) continue;
      match.set(i, j);
      taken.add(j);
      extend(depth + 1);
      match.delete(i);
      taken.delete(j);
    }
  };
  extend(0);
  if (!best) return fetched;

  const atoms = [...fetched.atoms];
  for (const [i, j] of (best as { match: Map<number, number> }).match) atoms[j] = { ...atoms[j], drawn: drawn[i].drawn };
  return { ...fetched, atoms };
}

/** The heavy atoms, who is bonded to whom among them, and each one's element,
 *  charge, hydrogens (drawn and, for a sketch, implied) and neighbour count. */
function skeleton(molecule: Molecule, sketch: boolean) {
  const hydrogens = sketch ? [...implicitHydrogenCounts(molecule)] : molecule.atoms.map(() => 0);
  const neighbours: number[][] = molecule.atoms.map(() => []);
  const isH = (i: number) => molecule.atoms[i].element === 'H';
  for (const { atom1Index: i, atom2Index: j } of molecule.bonds) {
    if (isH(i) && isH(j)) continue;
    if (isH(i)) hydrogens[j] += 1;
    else if (isH(j)) hydrogens[i] += 1;
    else {
      neighbours[i].push(j);
      neighbours[j].push(i);
    }
  }
  return {
    heavy: molecule.atoms.map((_, i) => i).filter((i) => !isH(i)),
    neighbours,
    label: molecule.atoms.map((atom, i) => `${atom.element} ${atom.charge ?? 0} ${hydrogens[i]} ${neighbours[i].length}`),
  };
}
