import type { Molecule } from '../mol-parser';
import {
  vecSub, vecDot, crossProduct, vecNormalize, rotateRodrigues, findPerpendicular,
  vecScale as scale, vecAdd as add, vecLength as length, type Vec3,
} from '../utils/vec3';

const sign = (x: number) => (x > 0 ? 1 : x < 0 ? -1 : 0);

/**
 * Which enantiomer is this? The signed volume of the wedged atom with two of
 * the center's plain neighbors: positive when the triple (n1, n2, wedged) is
 * right-handed around the center, negative when it is the mirror image. A
 * rotation leaves it alone, and moving the wedged atom across the plane through
 * the center and those two neighbors flips it — exactly, because the sign is
 * just the wedged vector's component along (n1-c) x (n2-c).
 *
 * (A triple built from the three *plain* neighbors looks like a chirality
 * label but is not: around a regular tetrahedron the four choices of three
 * vertices alternate in sign — (+, −, +, −) — they do not share one. And
 * the swap below moves one of that triple's own atoms (the partner takes
 * the wedged atom's direction), so its sign does not transform cleanly
 * under the operation. The diagnostic has to track the labeled wedged
 * atom, the only one whose crossing of the (n1, n2) plane is the flip.)
 */
export function chiralitySign(pos: Vec3[], center: number, n1: number, n2: number, wedged: number): number {
  const c = pos[center];
  return sign(vecDot(crossProduct(vecSub(pos[n1], c), vecSub(pos[n2], c)), vecSub(pos[wedged], c)));
}

/** An allene, from the end carrying a wedge: `end` = `next` = … = `far`,
 *  `before` the atom of the chain bonded to `far`. */
interface AlleneAxis { end: number; next: number; before: number; far: number }

function adjacency(molecule: Molecule): number[][] {
  const adj: number[][] = molecule.atoms.map(() => []);
  for (const bond of molecule.bonds) {
    adj[bond.atom1Index].push(bond.atom2Index);
    adj[bond.atom2Index].push(bond.atom1Index);
  }
  return adj;
}

/**
 * The allenes with a wedge or hash at one end. Their two ends stand at right
 * angles, so with two different groups on each end they are chiral, with no
 * stereocentre. Any even number of cumulated double bonds is the same; the
 * ends of a cumulene with an odd number lie in one plane, cis or trans.
 */
function wedgedAllenes(molecule: Molecule, adj: number[][]): AlleneAxis[] {
  const order = (i: number, j: number) => molecule.bonds.find((b) =>
    (b.atom1Index === i && b.atom2Index === j) || (b.atom1Index === j && b.atom2Index === i))!.order;
  const cumulated = (i: number) => molecule.atoms[i].element === 'C'
    && adj[i].length === 2 && adj[i].every((nb) => order(i, nb) === 2);

  const wedgedEnds = new Set(molecule.bonds.filter((b) => b.stereo === 1 || b.stereo === 6).map((b) => b.atom1Index));
  const found: AlleneAxis[] = [];
  for (const end of wedgedEnds) {
    const next = adj[end].find(cumulated);
    if (next === undefined || cumulated(end) || order(end, next) !== 2) continue;
    let before = end;
    let far = next;
    let doubleBonds = 1;
    while (cumulated(far)) {
      [before, far] = [far, adj[far].find((nb) => nb !== before)!];
      doubleBonds++;
    }
    if (doubleBonds % 2 === 0) found.push({ end, next, before, far });
  }
  return found;
}

/** Does a wedge or hash say which enantiomer of an allene is drawn? PubChem's
 *  records do not: it resolves either one's SMILES to the same compound, with
 *  one conformer. */
export function hasWedgedAllene(molecule: Molecule): boolean {
  return wedgedAllenes(molecule, adjacency(molecule)).length > 0;
}

/** Two ends this near one plane (sin 6°) have no handedness to speak of. */
const FLAT = 0.1;

/**
 * Give each wedged allene the handedness drawn. The wedge says that end stands
 * out of the page; the other end lies in it, its groups drawn either side of
 * the axis. Seen along the axis the wedged group and a group of the other end
 * make a quarter turn, one way or the other. Where the geometry has it the
 * wrong way, the wedged end is turned half a turn about the axis, which
 * exchanges its two groups and nothing else.
 */
function applyAlleneStereo(molecule: Molecule, pos: Vec3[], adj: number[][], warnings: string[]): void {
  const at = (i: number) => molecule.atoms[i];
  // the groups drawn out of the page at one end, and to which side
  const raised = (end: number) => molecule.bonds
    .filter((b) => b.atom1Index === end && (b.stereo === 1 || b.stereo === 6))
    .map((b) => ({ atom: b.atom2Index, side: b.stereo === 1 ? 1 : -1 }));

  for (const { end, next, before, far } of wedgedAllenes(molecule, adj)) {
    const refuse = (reason: string) =>
      warnings.push(`C${end + 1}: the drawn wedge does not say which enantiomer of the allene this is — ${reason}`);
    const groups = raised(end);
    if (groups.length === 2 && groups[0].side === groups[1].side) {
      refuse('its two groups are drawn on the same side of the page');
      continue;
    }
    if (raised(far).length > 0) {
      // said once, from the lower-numbered end
      if (end < far) refuse('both ends are drawn out of the page; draw one end with plain bonds');
      continue;
    }
    // Read from the groups drawn there, not from a hydrogen: the filler puts
    // those anywhere on the page. A bare =CH₂ has no handedness to ask for.
    const farGroups = adj[far].filter((nb) => nb !== before && at(nb).element !== 'H');
    if (farGroups.length === 0) continue;
    const alongX = at(far).x - at(end).x;
    const alongY = at(far).y - at(end).y;
    // which side of the axis, on the page: the sine of the angle to it
    const pageSide = (i: number) => {
      const [x, y] = [at(i).x - at(far).x, at(i).y - at(far).y];
      return (alongX * y - alongY * x) / (Math.hypot(alongX, alongY) * Math.hypot(x, y) || 1);
    };
    const inPage = farGroups.find((i) => Math.abs(pageSide(i)) > FLAT);
    if (inPage === undefined) {
      refuse('the other end\'s group is drawn in line with the axis');
      continue;
    }
    const { atom: wedged, side } = groups[0];
    if ([end, next, far, wedged, inPage].some((i) => !pos[i])) continue;

    // the sine of the turn from the in-page group to the wedged one
    const turn = () => {
      const axis = vecNormalize(vecSub(pos[far], pos[end]));
      const across = (i: number, from: number) => {
        const v = vecSub(pos[i], pos[from]);
        return vecNormalize(vecSub(v, scale(axis, vecDot(v, axis))));
      };
      return vecDot(axis, crossProduct(across(inPage, far), across(wedged, end)));
    };
    const required = sign(pageSide(inPage)) * side;
    if (sign(turn()) === required && Math.abs(turn()) > FLAT) continue;
    if (Math.abs(turn()) <= FLAT) {
      warnings.push(`C${end + 1}: the two ends of the allene came out in one plane, so it has no handedness to show`);
      continue;
    }
    const branches = adj[end].filter((nb) => nb !== next).flatMap((nb) => collect(adj, nb, end));
    if (branches.includes(far)) {
      warnings.push(`C${end + 1}: the drawn wedge is not honored — the allene is in a ring, and its end cannot be turned`);
      continue;
    }
    const axis = vecNormalize(vecSub(pos[next], pos[end]));
    for (const i of new Set(branches)) {
      pos[i] = add(pos[end], rotateRodrigues(vecSub(pos[i], pos[end]), axis, -1, 0));
    }
  }
}

/** A stereocentre as the sketch asks for it: the wedged atom must lie on the
 *  `required` side of the plane through the centre, n1 and n2 (chiralitySign). */
interface DrawnCentre { center: number; wedged: number; n1: number; n2: number; required: number; flag: 1 | 6 }

/**
 * What each wedge or hash asks for, read off the page. A wedge puts its atom in
 * front of the page, a hash behind it, and the plain bonds lie in the page, so
 * seen from in front the plain neighbours run round the centre as they are
 * drawn: that order, with the wedged atom's side, is the configuration.
 * Calibrated against PubChem's own 3D conformers of (R)- and (S)-2-bromobutane
 * (CIDs 637147 and 12236140) and L-alanine — see tests/stereo-wedge.test.ts.
 */
function drawnCentres(molecule: Molecule, pos: Vec3[], adj: number[][]): DrawnCentre[] {
  const centres: DrawnCentre[] = [];
  for (const bond of molecule.bonds) {
    const flag = bond.stereo;
    if (flag !== 1 && flag !== 6) continue;
    const center = bond.atom1Index; // the narrow end of the wedge
    const wedged = bond.atom2Index;

    // A tetrahedral center has exactly three other neighbors; anything else is
    // out of scope — leave it alone.
    const plain = adj[center].filter((nb) => nb !== wedged).sort((a, b) => a - b);
    if (plain.length !== 3) continue;

    // A hydrogen may be one the filler added, whose place on the page nobody
    // drew: the heavy neighbors say how the centre is drawn.
    const at = (i: number) => molecule.atoms[i];
    const drawnTo = (i: number) => [at(i).x - at(center).x, at(i).y - at(center).y];
    const drawn = plain.filter((nb) => at(nb).element !== 'H' && Math.hypot(...drawnTo(nb)) > 1e-6);
    let n1 = -1;
    let n2 = -1;
    let reference = 0;
    if (drawn.length === 3) {
      // All three are drawn: which way round they run. One pair's own angle will
      // not do — two neighbours more than 180° apart, with the wedge between
      // them, read the wrong way (linalool).
      const angle = (i: number) => Math.atan2(drawnTo(i)[1], drawnTo(i)[0]);
      const turn = (i: number) => (angle(i) - angle(drawn[0]) + 4 * Math.PI) % (2 * Math.PI);
      [n1, n2] = drawn;
      reference = sign(turn(drawn[2]) - turn(drawn[1]));
    } else {
      // Two drawn, or one (a CH₂ or CH₃ end: no stereocentre, but the wedge still
      // says its atom leaves the plane, and lifts the 2-bromoethyl cation's Br):
      // then a hydrogen where the filler put it stands in.
      const known = [...drawn, ...plain.filter((nb) => !drawn.includes(nb))];
      const second = known.slice(1).find((nb) => {
        const [p, q] = [drawnTo(known[0]), drawnTo(nb)];
        return Math.abs(p[0] * q[1] - p[1] * q[0]) > 1e-9;
      });
      if (second === undefined) continue; // all in line: the drawing does not say
      [n1, n2] = [known[0], second];
      const [p, q] = [drawnTo(n1), drawnTo(n2)];
      reference = sign(p[0] * q[1] - p[1] * q[0]);
    }
    // Skip anything the embedder never placed.
    if ([center, wedged, n1, n2].some((i) => !pos[i])) continue;
    centres.push({ center, wedged, n1, n2, required: flag === 1 ? reference : -reference, flag });
  }
  return centres;
}

/** Turn a branch rigidly about the centre so that its first atom points along `to`. */
function pointBranch(pos: Vec3[], center: number, branch: number[], to: Vec3): void {
  const c = pos[center];
  const from = vecSub(pos[branch[0]], c);
  let axis = crossProduct(from, to);
  let angle = Math.atan2(length(axis), vecDot(from, to));
  if (length(axis) < 1e-9) {
    axis = findPerpendicular(from);
    angle = vecDot(from, to) < 0 ? Math.PI : 0;
  }
  const unit = vecNormalize(axis);
  for (const i of branch) pos[i] = add(c, rotateRodrigues(vecSub(pos[i], c), unit, Math.cos(angle), Math.sin(angle)));
}

/** The branches at a centre that do not lead back to it through a ring, each
 *  from the atom on the centre outwards. */
function ownBranches(adj: number[][], center: number): number[][] {
  return adj[center].map((nb) => collect(adj, nb, center))
    .filter((branch) => adj[center].filter((nb) => branch.includes(nb)).length === 1);
}

/** Away from a ring-fusion atom's three ring bonds, where its one branch belongs. */
function awayFromRing(pos: Vec3[], adj: number[][], center: number, branch: number[]): Vec3 {
  return adj[center].filter((nb) => nb !== branch[0])
    .reduce((sum, nb) => vecSub(sum, vecNormalize(vecSub(pos[nb], pos[center]))), [0, 0, 0] as Vec3);
}

/** A ring-fusion atom whose branch lies in among its ring bonds: no tetrahedron,
 *  and so no configuration, whatever the signs say. A neighbor pushed through
 *  its own plane leaves one so (cholesterol's C17). */
function isFoldedIn(pos: Vec3[], adj: number[][], center: number): boolean {
  const branches = ownBranches(adj, center);
  if (branches.length !== 1 || adj[center].length !== 4) return false;
  const [branch] = branches;
  return vecDot(vecSub(pos[branch[0]], pos[center]), awayFromRing(pos, adj, center, branch)) < 0;
}

/**
 * Invert a centre, moving as little as possible; false when it cannot be done.
 *
 * Exchanging two ligands is what inverts a tetrahedral centre: each takes the
 * other's direction, so the two can never end up in the same slot. (Turning
 * the wedged branch onto the mirror of its direction also flips the sign
 * exactly, but with no idea that something is already sitting there: a drawn
 * all-cis hexamethylcyclohexane came back with a ring hydrogen and its methyl
 * 0.46 Å apart, sharing one axial slot.) Only a branch that does not lead back
 * to the centre can be exchanged: through a ring, "the branch" is the rest of
 * the molecule, and a drawn all-cis hexol came back with 5.06 Å ring bonds.
 *
 * A ring-fusion atom has one such branch, and three ring bonds that stay. Its
 * configuration is the face of the ring the branch is on, so the centre is
 * pushed through the plane of its three ring neighbours, and the branch with it.
 */
function invert(pos: Vec3[], adj: number[][], center: number, wedged: number): boolean {
  const branches = ownBranches(adj, center)
    // the wedged atom's, then the smallest: a hydrogen, a methyl
    .sort((a, b) => Number(b[0] === wedged) - Number(a[0] === wedged) || a.length - b.length);
  if (branches.length >= 2) {
    const [one, other] = branches;
    const c = pos[center];
    const [v, w] = [vecSub(pos[one[0]], c), vecSub(pos[other[0]], c)];
    if (length(v) < 1e-6 || length(w) < 1e-6) return false;
    // two that already point the same way are the collision the exchange
    // exists to prevent: the first is turned away instead
    const together = vecDot(vecNormalize(v), vecNormalize(w)) > 1 - 1e-9;
    pointBranch(pos, center, one, together ? scale(v, -1) : w);
    pointBranch(pos, center, other, v);
    return true;
  }
  if (branches.length === 1) {
    const [branch] = branches;
    const c = pos[center];
    const [p, q, r] = adj[center].filter((nb) => nb !== branch[0]).map((nb) => pos[nb]);
    const across = crossProduct(vecSub(q, p), vecSub(r, p));
    if (length(across) < 1e-6) return false;
    const normal = vecNormalize(across);
    const height = vecDot(vecSub(c, p), normal);
    const branchSide = sign(vecDot(vecSub(pos[branch[0]], c), normal));
    if (branchSide === 0) return false;
    const moved = scale(normal, -2 * height);
    pos[center] = add(c, moved);
    for (const i of branch) pos[i] = add(pos[i], moved);
    pointBranch(pos, center, branch, scale(normal, -branchSide));
    return true;
  }
  // A spiro centre: two of its ligands are one ring. Half a turn of that ring
  // about the line between its two bonds exchanges them.
  const ring = adj[center].map((nb) => collect(adj, nb, center))
    .filter((side) => adj[center].filter((nb) => side.includes(nb)).length === 2)
    .sort((a, b) => a.length - b.length)[0];
  if (!ring) return false; // three or four ligands in one cage
  const c = pos[center];
  const between = adj[center].filter((nb) => ring.includes(nb))
    .reduce((sum, nb) => add(sum, vecNormalize(vecSub(pos[nb], c))), [0, 0, 0] as Vec3);
  if (length(between) < 1e-6) return false;
  const axis = vecNormalize(between);
  for (const i of ring) pos[i] = add(c, rotateRodrigues(vecSub(pos[i], c), axis, -1, 0));
  return true;
}

/**
 * Put the drawn wedge and hash bonds onto a 3D seed.
 *
 * A sketcher's wedge means "this atom is in front of the page, the plain bonds
 * are in it, the undrawn one is behind" — which fixes the configuration. The
 * graph-walk embedder knows nothing about that, so it can hand back either
 * enantiomer: a drawn (S)-2-bromobutane used to come out identical to the (R)
 * drawing, both of them (R). This runs after placement and inverts any center
 * whose configuration disagrees with the sketch.
 *
 * Returns a warning for each center left other than as drawn, because it cannot
 * be inverted or is too distorted for the move to do it (the move is then
 * undone). Until 2026-12-26 a center with no terminal ligand was left as it
 * was, right or wrong, and nothing said so: drawn sucrose came out with its
 * fructose carbon inverted or not by the luck of the drawing.
 *
 * A wedge at the end of an allene is read by applyAlleneStereo.
 */
export function applyWedgeStereo(molecule: Molecule, pos: Vec3[]): string[] {
  const warnings: string[] = [];
  const adj = adjacency(molecule);
  applyAlleneStereo(molecule, pos, adj, warnings);

  const centres = drawnCentres(molecule, pos, adj);
  const signIsRight = ({ center, n1, n2, wedged, required }: DrawnCentre) => chiralitySign(pos, center, n1, n2, wedged) === required;
  const asDrawn = (drawn: DrawnCentre) => signIsRight(drawn) && !isFoldedIn(pos, adj, drawn.center);
  // Pushing one ring-fusion atom through its plane can tip its neighbour, so
  // the pass repeats while anything is left to put right.
  for (let pass = 0; pass < 4 && !centres.every(asDrawn); pass++) {
    for (const drawn of centres) {
      if (asDrawn(drawn)) continue;
      const before = pos.map((p) => p && ([...p] as Vec3));
      if (isFoldedIn(pos, adj, drawn.center)) {
        const [branch] = ownBranches(adj, drawn.center);
        pointBranch(pos, drawn.center, branch, awayFromRing(pos, adj, drawn.center, branch));
      }
      if (asDrawn(drawn)) continue;
      if (!invert(pos, adj, drawn.center, drawn.wedged) || !signIsRight(drawn)) before.forEach((p, i) => { pos[i] = p; });
    }
  }
  for (const drawn of centres) {
    if (asDrawn(drawn)) continue;
    warnings.push(`${molecule.atoms[drawn.center].element}${drawn.center + 1}: drawn ${drawn.flag === 1 ? 'wedge' : 'hash'} not honored — `
      + 'the center could not be inverted; its configuration does not match the sketch');
  }
  return warnings;
}

/** Atoms reachable from `start` without passing through `block`. */
function collect(adj: number[][], start: number, block: number): number[] {
  const seen = new Set<number>([start, block]);
  const queue = [start];
  const out: number[] = [];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    out.push(curr);
    for (const nb of adj[curr]) {
      if (seen.has(nb)) continue;
      seen.add(nb);
      queue.push(nb);
    }
  }
  return out;
}
