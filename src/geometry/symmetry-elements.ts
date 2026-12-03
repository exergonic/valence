/**
 * The symmetry elements of a structure: the axes, planes and centre its
 * point group's operations are performed about, named the way a character
 * table names them.
 *
 * Why. An operation is something done to the molecule (rotate by 120°); an
 * element is the geometric thing it is done about (the axis), and the element
 * is what a student is asked to find and draw. symmetrize.ts already finds the
 * operations — this gathers them into elements: every rotation about one line
 * is one axis (benzene's C6, C3 and C2 about its principal axis are one
 * element, a C6 that is also a C3 and a C2), every reflection one plane, and
 * the inversion one point.
 *
 * Every element passes through the centroid, because every operation the
 * detector accepts is about it.
 *
 * Improper axes are not drawn as elements of their own: an Sn always lies
 * along a proper axis (Sn² is a rotation about the same line, and S2 is the
 * inversion), so it is named on the axis it shares — methane's three C2 axes
 * are each "C₂ / S₄".
 *
 * The labels follow the character tables' conventions, stated where they
 * bite:
 *   - the principal axis is the one of highest order, if it is unique (an S2n
 *     breaks a tie: allene's C2 along C=C=C is also an S4). The cubic groups
 *     and D2h have none.
 *   - a mirror perpendicular to the principal axis is σh; one containing it is
 *     σv or σd. In a D group σv contains a C2′ and σd does not (it bisects two,
 *     or contains a C2″); in Cnv with n even the two classes are told apart by
 *     the atoms they pass through, σv the one through more.
 *   - with n even, Dn and Dnh have two classes of C2 perpendicular to the
 *     principal axis: C2′ through more atoms (benzene's, through C and H),
 *     C2″ through fewer (between the bonds). In Dnd they are one class.
 *   - Cs's one mirror is σh, as its table has it; D2h's three are plain σ, as
 *     no axis is principal.
 * Linear molecules have infinite groups, which the detector does not
 * enumerate: their axis (and, for D∞h, σh and i) are built directly, and the
 * infinite sets are said in words.
 */
import type { Molecule } from '../mol-parser';
import { vecDot as dot, vecSub as sub, vecLength as length, crossProduct as cross, vecScale as scale, type Vec3 } from '../utils/vec3';
import { SYMMETRY_TOLERANCE, detectPointGroup, mirrorNormal, rotationAngle, rotationAxis } from './symmetrize';

export interface SymmetryAxis {
  /** unit vector; the axis passes through the centre */
  direction: Vec3;
  /** n of the highest proper rotation Cn about it; Infinity on a linear molecule */
  order: number;
  /** every proper order about it, highest first — benzene's principal axis is [6, 3, 2] */
  properOrders: number[];
  /** n of the highest improper rotation Sn about it (n ≥ 3), or null */
  improperOrder: number | null;
  principal: boolean;
  /** 'C₆ / S₆', 'C₂′', 'C∞' */
  label: string;
  /** the atoms that lie on it, by index */
  atoms: number[];
}

export interface MirrorPlane {
  /** unit normal; the plane passes through the centre */
  normal: Vec3;
  label: 'σh' | 'σv' | 'σd' | 'σ';
  /** the atoms that lie in it, by index */
  atoms: number[];
}

export interface SymmetryElements {
  /** the Schoenflies symbol, as detectPointGroup names it ('Kh' for one atom) */
  symbol: string;
  /** the point every element passes through: the centroid */
  centre: Vec3;
  /** principal first, then by order */
  axes: SymmetryAxis[];
  /** σh, σv, σd, σ in that order */
  mirrors: MirrorPlane[];
  inversion: boolean;
  /** the infinite sets of a linear molecule or an atom, said in words: they
   *  cannot be drawn one by one */
  continuous: string[];
}

/** Two axes closer than this (|cos|) are one element. The operations come
 *  from a geometry exact to its own noise — a few mÅ unsnapped, which tilts an
 *  axis well under a degree — and distinct axes are tens of degrees apart. */
const SAME_AXIS = Math.cos((2 * Math.PI) / 180);
/** A direction within this (|cos|) of 90° to another is perpendicular to it. */
const PERPENDICULAR = Math.sin((2 * Math.PI) / 180);

const SUBSCRIPT = '₀₁₂₃₄₅₆₇₈₉';
const subscript = (n: number) => (Number.isFinite(n) ? String(n).replace(/\d/g, (d) => SUBSCRIPT[Number(d)]) : '∞');

const trace = (m: number[][]) => m[0][0] + m[1][1] + m[2][2];
const determinant = (m: number[][]) =>
  m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1])
  - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0])
  + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
const unit = (v: Vec3): Vec3 => scale(v, 1 / (length(v) || 1));

/**
 * The order of the rotation by `angle`: the smallest n that brings it back to
 * the start. Not round(2π/angle) — a C5² turns by 144°, and that rounds to a
 * C3 the molecule does not have.
 */
function rotationOrder(angle: number): number {
  for (let n = 2; n <= 12; n++) {
    const turns = (n * angle) / (2 * Math.PI);
    if (Math.abs(turns - Math.round(turns)) < 0.01) return n;
  }
  return Math.round((2 * Math.PI) / angle);
}

/** The atoms an operation leaves where they are: those on its element. */
const fixedAtoms = (permutation: number[]) => permutation.flatMap((target, i) => (target === i ? [i] : []));

/**
 * Which of two alternating classes a direction belongs to, among directions
 * spaced π/n apart around the principal axis — the C2′ and C2″ of D6h, the σv
 * and σd of C4v. Neighbours alternate, so the class is the parity of the
 * number of steps from the reference.
 */
function alternatingClass(direction: Vec3, reference: Vec3, principal: Vec3, n: number): number {
  const across = cross(principal, reference);
  let angle = Math.atan2(dot(direction, across), dot(direction, reference));
  if (angle < 0) angle += Math.PI;
  return Math.round(angle / (Math.PI / n)) % 2;
}

/** The two classes of `items`, the first holding the member through the most
 *  atoms (the first such, on a tie). */
function splitClasses<T extends { atoms: number[] }>(items: T[], direction: (t: T) => Vec3, principal: Vec3, n: number): [T[], T[]] {
  if (items.length === 0) return [[], []];
  const reference = items.reduce((best, t) => (t.atoms.length > best.atoms.length ? t : best));
  const first = items.filter((t) => alternatingClass(direction(t), direction(reference), principal, n) === 0);
  return [first, items.filter((t) => !first.includes(t))];
}

function centroidOf(molecule: Molecule): Vec3 {
  const centre: Vec3 = [0, 0, 0];
  for (const a of molecule.atoms) {
    centre[0] += a.x / molecule.atoms.length;
    centre[1] += a.y / molecule.atoms.length;
    centre[2] += a.z / molecule.atoms.length;
  }
  return centre;
}

/** A linear molecule's elements: its axis, and σh and i if it is D∞h. */
function linearElements(molecule: Molecule, symbol: string, centre: Vec3, tolerance: number): SymmetryElements {
  const centered = molecule.atoms.map((a): Vec3 => sub([a.x, a.y, a.z], centre));
  const farthest = centered.reduce((best, q) => (length(q) > length(best) ? q : best), centered[0]);
  const direction = unit(farthest);
  const centrosymmetric = symbol === 'D∞h';
  const axis: SymmetryAxis = {
    direction, order: Infinity, properOrders: [], improperOrder: centrosymmetric ? Infinity : null, principal: true,
    label: centrosymmetric ? 'C∞ / S∞' : 'C∞', atoms: centered.map((_, i) => i),
  };
  const mirrors: MirrorPlane[] = centrosymmetric
    ? [{ normal: direction, label: 'σh', atoms: centered.flatMap((p, i) => (Math.abs(dot(p, direction)) <= tolerance ? [i] : [])) }]
    : [];
  const continuous = ['∞σv: every plane that contains the axis'];
  if (centrosymmetric) continuous.push('∞C₂′: every line through the centre perpendicular to the axis');
  return { symbol, centre, axes: [axis], mirrors, inversion: centrosymmetric, continuous };
}

/**
 * The symmetry elements of `molecule`'s point group, at `tolerance` (Å) — the
 * same permission detectPointGroup takes, so the elements are those of the
 * group the rest of the app names.
 */
export function symmetryElements(molecule: Molecule, tolerance = SYMMETRY_TOLERANCE): SymmetryElements {
  const centre = centroidOf(molecule);
  if (molecule.atoms.length === 1) {
    return {
      symbol: 'Kh', centre, axes: [], mirrors: [], inversion: true,
      continuous: ['A lone atom: every line through it is a C∞ axis and every plane through it a mirror'],
    };
  }
  const group = detectPointGroup(molecule, tolerance);
  if (group.symbol === 'D∞h' || group.symbol === 'C∞v') return linearElements(molecule, group.symbol, centre, tolerance);

  // gather the operations into elements
  const axes: SymmetryAxis[] = [];
  const mirrors: MirrorPlane[] = [];
  let inversion = false;
  const axisAlong = (direction: Vec3): SymmetryAxis => {
    const found = axes.find((a) => Math.abs(dot(a.direction, direction)) > SAME_AXIS);
    if (found) return found;
    const axis: SymmetryAxis = { direction, order: 0, properOrders: [], improperOrder: null, principal: false, label: '', atoms: [] };
    axes.push(axis);
    return axis;
  };
  for (const op of group.operations) {
    const m = op.matrix;
    const angle = rotationAngle(m);
    if (determinant(m) > 0) {
      if (angle < 1e-6) continue; // the identity
      const axis = axisAlong(rotationAxis(m));
      const n = rotationOrder(angle);
      if (!axis.properOrders.includes(n)) axis.properOrders.push(n);
      axis.atoms = fixedAtoms(op.permutation);
    } else if (trace(m) < -2.9) {
      inversion = true;
    } else if (angle < 1e-6) {
      mirrors.push({ normal: mirrorNormal(m), label: 'σ', atoms: fixedAtoms(op.permutation) });
    } else {
      const axis = axisAlong(rotationAxis(m));
      axis.improperOrder = Math.max(axis.improperOrder ?? 0, rotationOrder(angle));
    }
  }
  for (const axis of axes) {
    axis.properOrders.sort((a, b) => b - a);
    axis.order = axis.properOrders[0] ?? 0;
  }
  axes.sort((a, b) => b.order - a.order || (b.improperOrder ?? 0) - (a.improperOrder ?? 0));

  // the principal axis: the highest order, if no other axis ties it
  const rank = (a: SymmetryAxis) => [a.order, a.improperOrder ?? 0];
  const [top, next] = axes;
  if (top && (!next || rank(top)[0] > rank(next)[0] || (rank(top)[0] === rank(next)[0] && rank(top)[1] > rank(next)[1]))) {
    top.principal = true;
  }
  const principal = axes.find((a) => a.principal) ?? null;

  nameElements(group.symbol, axes, mirrors, principal);
  const kindOrder = ['σh', 'σv', 'σd', 'σ'];
  mirrors.sort((a, b) => kindOrder.indexOf(a.label) - kindOrder.indexOf(b.label));
  return { symbol: group.symbol, centre, axes, mirrors, inversion, continuous: [] };
}

/** The character-table names: see the header for the conventions. */
function nameElements(symbol: string, axes: SymmetryAxis[], mirrors: MirrorPlane[], principal: SymmetryAxis | null): void {
  const properLabel = (a: SymmetryAxis, prime = '') => `C${subscript(a.order)}${prime}`;
  for (const axis of axes) {
    axis.label = axis.order > 0 ? properLabel(axis) : '';
    if (axis.improperOrder) axis.label += `${axis.label ? ' / ' : ''}S${subscript(axis.improperOrder)}`;
  }

  const n = Number(/^[CDS](\d+)/.exec(symbol)?.[1] ?? 0);
  const dihedral = symbol.startsWith('D');

  if (symbol === 'Td') {
    for (const m of mirrors) m.label = 'σd';
    return;
  }
  if (symbol === 'Oh' || symbol === 'Th') {
    // Oh: the three mirrors across a C4 are σh, the six along the face
    // diagonals σd; Th has only the three
    const fourFold = axes.filter((a) => a.order === 4 || symbol === 'Th');
    for (const m of mirrors) m.label = fourFold.some((a) => Math.abs(dot(a.direction, m.normal)) > SAME_AXIS) ? 'σh' : 'σd';
    return;
  }
  if (symbol === 'Cs') {
    for (const m of mirrors) m.label = 'σh';
    return;
  }
  if (!principal) return; // D2, D2h and the rest: plain σ and C2

  const p = principal.direction;
  const perpendicular = axes.filter((a) => a !== principal && Math.abs(dot(a.direction, p)) < PERPENDICULAR);
  // the C2s across the principal axis: C2′, and C2″ for the second class of Dn and Dnh with n even
  let primed = perpendicular;
  if (dihedral) {
    if (n % 2 === 0 && !symbol.endsWith('d')) {
      const [first, second] = splitClasses(perpendicular, (a) => a.direction, p, n);
      primed = first;
      for (const a of second) a.label = properLabel(a, '″');
    }
    for (const a of primed) a.label = properLabel(a, '′');
  }

  const vertical = mirrors.filter((m) => Math.abs(dot(m.normal, p)) < PERPENDICULAR);
  for (const m of mirrors) if (Math.abs(dot(m.normal, p)) > SAME_AXIS) m.label = 'σh';
  if (dihedral) {
    // a vertical mirror contains a C2′ (σv), or bisects them (σd)
    for (const m of vertical) {
      m.label = primed.some((a) => Math.abs(dot(a.direction, m.normal)) < PERPENDICULAR) ? 'σv' : 'σd';
    }
  } else if (n % 2 === 0 && n > 2) {
    const [first, second] = splitClasses(vertical, (m) => m.normal, p, n);
    for (const m of first) m.label = 'σv';
    for (const m of second) m.label = 'σd';
  } else {
    for (const m of vertical) m.label = 'σv';
  }
}
