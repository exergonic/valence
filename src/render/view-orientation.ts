/**
 * How a molecule is first presented: which way is right, which is up, and
 * which faces the reader. The structure arrives in whatever frame its source
 * used (PubChem, CIR, the embedder), and water came up with its oxygen
 * pointing at the reader — the first move was always to rotate it.
 *
 * **As it was drawn** (asked for 2026-12-16; `firstView`): turned, and only
 * turned, to lie on its sketch as nearly as a rigid structure can, a wedge's
 * atom toward the reader. Where the sketch leaves a choice — all of it, for a
 * molecule with one heavy atom; the turn about the line, for a skeleton on one
 * — and for a structure that has no sketch, the rule below settles it.
 *
 * The rule (asked for 2026-10-19): the molecule's longest extent runs left
 * to right, its next longest top to bottom, and its thinnest faces the
 * reader, so a planar molecule shows its face. Extents are the principal
 * axes of the atoms' spread (every atom counts the same: water's hydrogens
 * are what make it wide). Three shapes need more than the rule:
 *
 *  - **An oblate top that is not flat** (NH₃, CH₃⁻): its two long axes are
 *    equal and the thin one is its symmetry axis, so the rule would look
 *    straight down the axis — the pyramid end-on, N at the reader, water's
 *    trouble again. It stands on its axis instead, seen from the side.
 *  - **A prolate top** (PCl₅): its long axis across, an atom off the axis up.
 *  - **A spherical top** (CH₄, SF₆, P₄): every direction is as long as every
 *    other. One bond points up and a second lies across the screen — the
 *    textbook wedge-and-dash methane, an axis-aligned octahedron.
 *
 * Each of the three leaves a direction free, and square on its atoms line up
 * one behind another, or one hides behind the centre: they are turned 25°
 * about the vertical and seen from 25° above. A prolate top's axis still runs
 * across the screen — the turn foreshortens it, and shows its equatorial
 * triangle a little face on, where edge on one of the three always sat on P.
 *  - **A linear molecule**: along the screen, with any up across it.
 *
 * Signs: the heavier end goes up and to the right (water's O at the top,
 * H–Cl and CH₃–Cl reading left to right as written).
 */
import { ATOMIC_MASS } from '../chem/assign-mass';
import type { Molecule } from '../mol-parser';
import { jacobiSymmetric } from '../utils/eigen';
import { bestRotation } from '../utils/superpose';
import { crossProduct, vecDot, vecNormalize, type Vec3 } from '../utils/vec3';

/** Two spreads within this fraction of the larger are the same length. */
const EQUAL_SPREAD = 0.05;
/** A molecule whose thinnest spread is under this fraction of its widest is flat. */
const FLAT_SPREAD = 0.01;
/** A symmetric molecule is turned this far about the vertical, and seen from
 *  this far above, so no atom hides behind another. Chosen by a scan over
 *  CH₄, SF₆, PCl₅ and NH₃ for the largest smallest on-screen gap between two
 *  atoms: 0.70 Å here, against 0.60 at 15°/20°. */
const SYMMETRIC_TURN_DEG = 25;
const SYMMETRIC_TILT_DEG = 25;

export interface PresentingFrame {
  centre: Vec3;
  /** Screen right, screen up, and toward the reader: a right-handed frame. */
  right: Vec3;
  up: Vec3;
  toward: Vec3;
}

type Placed = { element: string; x: number; y: number; z: number };

/** How much the unsketched view weighs beside the sketch: enough to settle what
 *  the sketch leaves open, too little to pull against it. */
const UNSKETCHED_WEIGHT = 1e-3;

/** The view a structure is first seen in: as its sketch lies on the page. */
export function firstView(molecule: Molecule): PresentingFrame {
  const unsketched = presentingFrame(molecule.atoms);
  const sketched = molecule.atoms.flatMap((a, i) => (a.drawn ? [i] : []));
  if (sketched.length < 2 || isVseprShape(molecule, sketched)) return unsketched;

  // everything in the unsketched view's own right, up and toward
  const { centre, right, up, toward } = unsketched;
  const inView = molecule.atoms.map((a): Vec3 => {
    const r: Vec3 = [a.x - centre[0], a.y - centre[1], a.z - centre[2]];
    return [vecDot(r, right), vecDot(r, up), vecDot(r, toward)];
  });
  const about = (points: Vec3[]): Vec3[] => {
    const mean = [0, 1, 2].map((k) => points.reduce((s, p) => s + p[k], 0) / points.length);
    return points.map((p) => [p[0] - mean[0], p[1] - mean[1], p[2] - mean[2]]);
  };
  const { rows } = bestRotation(
    [...about(sketched.map((i) => inView[i])), ...inView],
    [...about(sketched.map((i) => molecule.atoms[i].drawn!)), ...inView],
    [...sketched.map(() => 1), ...inView.map(() => UNSKETCHED_WEIGHT)],
  );
  const back = (row: Vec3): Vec3 => vecNormalize([0, 1, 2].map((k) => row[0] * right[k] + row[1] * up[k] + row[2] * toward[k]) as Vec3);
  return { centre, right: back(rows[0]), up: back(rows[1]), toward: back(rows[2]) };
}

/** One centre other than carbon, with three or more heavy atoms about it that
 *  are not all in a plane: PCl₅, SF₄, SF₆. Its sketch is a flat star of bonds,
 *  and laid on that the shape is seen end on, the one way it does not show.
 *  A drawn wedge does say how it stands. */
function isVseprShape(molecule: Molecule, heavy: number[]): boolean {
  if (heavy.length < 4 || heavy.some((i) => molecule.atoms[i].drawn![2] !== 0)) return false;
  const centre = heavy.find((i) => heavy.every((j) => j === i
    || molecule.bonds.some((b) => (b.atom1Index === i && b.atom2Index === j) || (b.atom1Index === j && b.atom2Index === i))));
  if (centre === undefined || molecule.atoms[centre].element === 'C') return false;
  const { values } = spreadOf(heavy.map((i) => molecule.atoms[i])); // ascending
  return values[0] > FLAT_SPREAD * values[2];
}

/** The principal axes of some atoms' spread about their mean, thinnest first. */
function spreadOf(atoms: Placed[]) {
  const mean = (k: 'x' | 'y' | 'z') => atoms.reduce((s, a) => s + a[k], 0) / atoms.length;
  const [x, y, z] = [mean('x'), mean('y'), mean('z')];
  const offsets = atoms.map((a): Vec3 => [a.x - x, a.y - y, a.z - z]);
  return jacobiSymmetric([0, 1, 2].map((i) => [0, 1, 2].map((j) => offsets.reduce((s, r) => s + r[i] * r[j], 0))));
}

export function presentingFrame(atoms: Placed[]): PresentingFrame {
  const n = atoms.length;
  const centre: Vec3 = [0, 0, 0];
  for (const a of atoms) { centre[0] += a.x / n; centre[1] += a.y / n; centre[2] += a.z / n; }
  const offsets = atoms.map((a): Vec3 => [a.x - centre[0], a.y - centre[1], a.z - centre[2]]);
  const masses = atoms.map((a) => ATOMIC_MASS[a.element] ?? 1);
  const fallback: PresentingFrame = { centre, right: [1, 0, 0], up: [0, 1, 0], toward: [0, 0, 1] };
  if (n < 2) return fallback;

  const { values, vectors } = spreadOf(atoms); // ascending
  const axis = (k: number): Vec3 => [vectors[0][k], vectors[1][k], vectors[2][k]];
  const [thin, middle, long] = values;
  const same = (a: number, b: number) => Math.abs(a - b) <= EQUAL_SPREAD * Math.max(a, b, 1e-12);

  // A symmetric shape leaves one direction for this function to choose, and
  // square on, that choice lines atoms up one behind another — methane's two
  // lower-left H, PCl₅'s two lower equatorial Cl, NH₃'s two back H. Those
  // shapes are turned about the vertical and seen from a little above.
  let right: Vec3;
  let up: Vec3;
  let turn = 0;
  let tilt = 0;
  if (same(thin, long)) {
    // spherical top: the farthest atom up, the one farthest off that line across
    up = vecNormalize(offsets.reduce((far, r) => (vecDot(r, r) > vecDot(far, far) + 1e-9 ? r : far)));
    right = throughAtom(offsets, up);
    turn = SYMMETRIC_TURN_DEG;
    tilt = SYMMETRIC_TILT_DEG;
  } else if (same(middle, long) && thin > FLAT_SPREAD * long) {
    // an oblate top that is not flat: stand it on its symmetry axis
    up = axis(0);
    right = throughAtom(offsets, up);
    turn = SYMMETRIC_TURN_DEG;
    tilt = SYMMETRIC_TILT_DEG;
  } else if (middle <= FLAT_SPREAD * long) {
    // linear: along the screen
    right = axis(2);
    up = perpendicularTo(right);
  } else if (same(thin, middle)) {
    // a prolate top (PCl₅): its long axis across, an atom off it straight up
    right = axis(2);
    up = throughAtom(offsets, right);
    turn = SYMMETRIC_TURN_DEG;
    tilt = SYMMETRIC_TILT_DEG;
  } else {
    right = axis(2);
    up = axis(1);
  }

  // the heavier end up and to the right; on a tie, keep what the axes gave
  const heavyAlong = (v: Vec3) => offsets.reduce((s, r, i) => s + masses[i] * vecDot(r, v), 0);
  if (heavyAlong(up) < -1e-6) up = up.map((x) => -x) as Vec3;
  if (heavyAlong(right) < -1e-6) right = right.map((x) => -x) as Vec3;

  // the look from above first, about the screen's horizontal, then the turn
  // about the new vertical: in that order the axis across stays level
  const radians = Math.PI / 180;
  const facing = crossProduct(right, up);
  const tiltedUp = up.map((x, k) => Math.cos(tilt * radians) * x - Math.sin(tilt * radians) * facing[k]) as Vec3;
  const tiltedFacing = facing.map((x, k) => Math.cos(tilt * radians) * x + Math.sin(tilt * radians) * up[k]) as Vec3;
  const turnedRight = right.map((x, k) => Math.cos(turn * radians) * x + Math.sin(turn * radians) * tiltedFacing[k]) as Vec3;
  const toward = crossProduct(turnedRight, tiltedUp);
  return { centre, right: vecNormalize(turnedRight), up: vecNormalize(tiltedUp), toward: vecNormalize(toward) };
}

/**
 * How far from a molecule of this size (its bounding box's diagonal) the camera
 * stands. 1.5 sizes away leaves room above and below, and in a picture at least
 * half as wide as it is tall, at the sides. A narrower one (the scene beside
 * both panels in a small window) needs it farther: hexa-2,3,4-trienenitrile
 * lost its nitrogen past the edge (2026-12-16).
 */
export function framingDistance(size: number, fovDegrees: number, aspect: number): number {
  const widthSeen = 2 * Math.tan((fovDegrees * Math.PI) / 360) * aspect; // per unit of distance
  return Math.max(1.5 * size, (1.15 * size) / widthSeen);
}

/** The direction from an axis to the atom farthest off it (lowest index on a
 *  tie), perpendicular to the axis: a symmetric molecule's free direction,
 *  pinned to an atom. */
function throughAtom(offsets: Vec3[], axis: Vec3): Vec3 {
  let best: Vec3 | null = null;
  let bestLength = 1e-3;
  for (const r of offsets) {
    const along = vecDot(r, axis);
    const off: Vec3 = [r[0] - along * axis[0], r[1] - along * axis[1], r[2] - along * axis[2]];
    const length = Math.hypot(...off);
    if (length > bestLength + 1e-9) {
      best = off;
      bestLength = length;
    }
  }
  return best ? vecNormalize(best) : perpendicularTo(axis);
}

/** Any unit vector perpendicular to v. */
function perpendicularTo(v: Vec3): Vec3 {
  const helper: Vec3 = Math.abs(v[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  return vecNormalize(crossProduct(crossProduct(v, helper), v));
}
