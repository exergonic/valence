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
 * The required configuration is read off the drawing: the 2D cross product of
 * two plain neighbors around the center is the page-plane reference, and the
 * wedge flag says which side the wedged atom is on. Calibrated against
 * PubChem's own 3D conformers of (R)- and (S)-2-bromobutane (CIDs 637147 and
 * 12236140) and L-alanine — see tests/stereo-wedge.test.ts.
 *
 * Returns warning strings: one per center whose configuration the sketch
 * asked for but the geometry was too distorted to enforce. The invert swap
 * flips the chirality sign exactly only while the two swapped ligands sit on
 * opposite sides of the (n1, n2) plane, so after the move the sign is
 * re-checked; a failure undoes the swap and reports instead of leaving a
 * silently wrong structure.
 *
 * A wedge at the end of an allene is read by applyAlleneStereo.
 */
export function applyWedgeStereo(molecule: Molecule, pos: Vec3[]): string[] {
  const warnings: string[] = [];
  const adj = adjacency(molecule);
  applyAlleneStereo(molecule, pos, adj, warnings);

  for (const bond of molecule.bonds) {
    const flag = bond.stereo;
    if (flag !== 1 && flag !== 6) continue;
    const center = bond.atom1Index; // the narrow end of the wedge
    const wedged = bond.atom2Index;

    // A tetrahedral center has exactly three other neighbors. Two wedges on one
    // center, or a non-tetrahedral center, is out of scope — leave it alone.
    const plain = adj[center].filter((nb) => nb !== wedged).sort((a, b) => a - b);
    if (plain.length !== 3) continue;

    // The page-plane reference comes from two neighbors whose sketched
    // positions are non-degenerate. Hydrogens added by fillMissingHydrogens sit
    // on top of their parent, so their drawn position carries no direction —
    // skip such pairs. Index order keeps the choice deterministic, which is
    // what the calibration above assumed.
    const at = (i: number) => molecule.atoms[i];
    const c2d = at(center);
    const cross2d = (i: number, j: number) =>
      (at(i).x - c2d.x) * (at(j).y - c2d.y) - (at(i).y - c2d.y) * (at(j).x - c2d.x);
    let n1 = -1;
    let n2 = -1;
    outer: for (let i = 0; i < plain.length; i++) {
      for (let j = i + 1; j < plain.length; j++) {
        if (cross2d(plain[i], plain[j]) !== 0) {
          n1 = plain[i];
          n2 = plain[j];
          break outer;
        }
      }
    }
    if (n1 < 0 || n2 < 0) continue;

    // Skip anything the embedder never placed.
    if ([center, wedged, n1, n2].some((i) => !pos[i])) continue;

    const reference = sign(cross2d(n1, n2));
    // A wedge puts the wedged atom in front of the page, a hash behind it; that
    // sign flip is what makes (R) and (S) differ. The polarity is calibrated
    // against PubChem's 3D conformers — a wedge requires +reference, a hash
    // -reference (see tests/stereo-wedge.test.ts).
    const required = flag === 1 ? reference : -reference;
    if (chiralitySign(pos, center, n1, n2, wedged) === required) continue;

    // Invert the center by swapping the wedged atom with a terminal plain
    // neighbor — exchanging two ligands is what inverts a tetrahedral center.
    // The wedged atom takes the neighbor's direction and the neighbor takes its
    // old one, so the two can never end up in the same slot. (Turning the
    // wedged branch onto the mirror of its direction also flips the sign
    // exactly, but the mirror is chosen from geometry alone, with no idea that
    // something is already sitting there: a drawn all-cis
    // hexamethylcyclohexane came back with a ring hydrogen and its methyl 6
    // degrees apart — 0.46 A — sharing one axial slot.)
    const branch = collect(adj, wedged, center);
    // The inversion is a local operation only while the wedged atom is
    // terminal. If a plain neighbor sits inside the branch, turning the branch
    // would carry that neighbor along — a rigid motion of everything but the
    // center, which leaves the configuration exactly as it was. A wedge drawn
    // on a ring bond is such a center; it is left alone rather than mangled.
    // (Swapping whole branches instead is worse: in a ring "the branch on the
    // other side" is reachable the long way round, so it is the rest of the
    // molecule, and a drawn all-cis hexol came back with 5.06 A ring bonds.)
    if (plain.some((nb) => branch.includes(nb))) continue;

    // The partner must be terminal too: moving a neighbor that carries its own
    // substituents would either stretch its bonds or drag its branch. A center
    // with no terminal plain neighbor keeps the configuration it was given.
    const swap =
      plain.find((nb) => adj[nb].length === 1 && molecule.atoms[nb].element === 'H') ??
      plain.find((nb) => adj[nb].length === 1);
    if (swap === undefined) continue;

    const c = pos[center];
    const vW = vecSub(pos[wedged], c);
    const vS = vecSub(pos[swap], c);
    const lenS = length(vS);
    if (length(vW) < 1e-6 || lenS < 1e-6) continue;

    // Snapshots for the re-check below: a failed inversion is undone, leaving
    // the geometry exactly as the embedder handed it over.
    const branchBefore = branch.map((i) => [pos[i][0], pos[i][1], pos[i][2]] as Vec3);
    const swapBefore: Vec3 = [pos[swap][0], pos[swap][1], pos[swap][2]];

    let axis = crossProduct(vW, vS);
    let angle = Math.atan2(length(axis), vecDot(vW, vS));
    if (length(axis) < 1e-9) {
      // Wedged atom and partner already point the same way — the collision this
      // swap exists to prevent. Turn the branch half a turn so they separate.
      axis = findPerpendicular(vW);
      angle = Math.PI;
    }
    const axisHat = vecNormalize(axis);
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    for (const i of branch) {
      pos[i] = add(c, rotateRodrigues(vecSub(pos[i], c), axisHat, cosA, sinA));
    }
    // The partner takes the wedged atom's old direction, at its own bond length.
    pos[swap] = add(c, scale(vecNormalize(vW), lenS));

    // The flip above is exact only while the two swapped ligands sit on
    // opposite sides of the (n1, n2) plane — guaranteed near a regular
    // tetrahedron, not for a badly distorted center. Re-check the label
    // instead of trusting the geometry: on a failure the move is undone and
    // the center keeps the configuration the embedder gave it, reported
    // rather than silently wrong.
    if (chiralitySign(pos, center, n1, n2, wedged) !== required) {
      for (let k = 0; k < branch.length; k++) pos[branch[k]] = branchBefore[k];
      pos[swap] = swapBefore;
      warnings.push(
        `C${center + 1}: drawn ${flag === 1 ? 'wedge' : 'hash'} not honored — center too distorted to invert by swapping substituents; configuration may not match the sketch`,
      );
    }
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
