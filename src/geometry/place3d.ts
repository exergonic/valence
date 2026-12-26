import type { Molecule } from '../mol-parser';
import { applyWedgeStereo } from './stereo-wedge';
import { vecSub, vecDot, vecNormalize, crossProduct, rotateRodrigues, rotateToward, dihedralAngle, type Vec3 } from '../utils/vec3';
import { vseprBondVectors, SQUARE_PLANAR_VECTORS } from '../chem/vsepr/ideal-vsepr-vectors';
import { electronDomainCounts } from '../chem/vsepr/assign-orbitals';
import { takesImplicitHydrogens } from '../chem/fill-hydrogens';
import { dElectronCount } from '../chem/d-electron-count';
import { getCovalentRadius } from '../chem/radii';
import { newBondLimit } from './bond-integrity';
import { ringSystems, drawingFits, layOnDrawing, placeFromBondGraph } from './bridged-rings';
import type { RingShape } from './ring-shapes';
import { getLonePairDirections } from '../chem/vsepr/orient-lone-pairs';

/**
 * The starting length of a bond (Å): the sum of the two atoms' single-bond
 * covalent radii (Cordero 2008), shortened for a multiple bond — C–C 1.52,
 * C=C 1.32, C≡C 1.19, against 1.53/1.34/1.20 measured. A start at the right
 * scale bond by bond is what lets the optimiser spend its steps on the shape:
 * with one uniform scale factor over a unit skeleton, benzene began at C–C
 * 2.07 Å and C–H 1.31 Å and took 137 GFN2 steps (10 s) mostly shrinking.
 */
const MULTIPLE_BOND_SHORTENING: Record<number, number> = { 2: 0.87, 3: 0.78 };

function bondLengthFor(molecule: Molecule): (i: number, j: number) => number {
  const order = new Map<string, number>();
  for (const b of molecule.bonds) {
    order.set(`${Math.min(b.atom1Index, b.atom2Index)}-${Math.max(b.atom1Index, b.atom2Index)}`, b.order);
  }
  return (i, j) => {
    const single = getCovalentRadius(molecule.atoms[i].element) + getCovalentRadius(molecule.atoms[j].element);
    return single * (MULTIPLE_BOND_SHORTENING[order.get(`${Math.min(i, j)}-${Math.max(i, j)}`) ?? 1] ?? 1);
  };
}

/** Which side of the line p→q the point x lies on, in the sketch's plane. */
function sideOf(p: { x: number; y: number }, q: { x: number; y: number }, x: { x: number; y: number }): number {
  return (q.x - p.x) * (x.y - p.y) - (q.y - p.y) * (x.x - p.x);
}

/** Whether the sketch has x and y on opposite sides of the bond p–q. For heavy
 *  atoms: nobody drew where an added hydrogen lies. */
function drawnOpposite(molecule: Molecule, p: number, q: number, x: number, y: number): boolean {
  const [P, Q, X, Y] = [p, q, x, y].map((i) => molecule.atoms[i]);
  return sideOf(P, Q, X) * sideOf(P, Q, Y) < -1e-6;
}

/**
 * Whether the bond i–j is the C(=O)–O of an ester or an acid, or the C(=O)–N of
 * an amide with one group on its nitrogen: its carbonyl carbon and oxygen, and
 * the group beyond, an acid's being its hydrogen. These start Z, the group on
 * the side of the C=O, however they were drawn (decided with the user
 * 2026-12-26): E lies several kcal/mol up, behind a barrier no optimisation
 * crosses. An amide with two groups on its nitrogen has one on either side.
 */
function zAcylBond(molecule: Molecule, adj: number[][], i: number, j: number): { carbon: number; oxygen: number; group: number } | null {
  const element = (a: number) => molecule.atoms[a].element;
  for (const [carbon, hetero] of [[i, j], [j, i]]) {
    if (element(carbon) !== 'C' || !['O', 'N'].includes(element(hetero))) continue;
    const oxygen = adj[carbon].find((nb) => element(nb) === 'O' && molecule.bonds.some((b) => b.order === 2
      && ((b.atom1Index === carbon && b.atom2Index === nb) || (b.atom2Index === carbon && b.atom1Index === nb))));
    const beyond = adj[hetero].filter((nb) => nb !== carbon);
    const groups = element(hetero) === 'O' ? beyond : beyond.filter((nb) => element(nb) !== 'H');
    // a metal on an oxygen is a carboxylate's ion, no ester
    if (oxygen === undefined || groups.length !== 1 || !takesImplicitHydrogens(element(groups[0]))) continue;
    return { carbon, oxygen, group: groups[0] };
  }
  return null;
}

/**
 * The torsion about the bond parent–atom, chosen rather than left to chance.
 * The reference is a neighbour of the parent (heavy if it has one, and about a
 * single bond the one drawn across from the child, so that the structure lies
 * as it was drawn), and the
 * atom's first heavy child is turned to sit, about a single bond, ANTI to it
 * (180°: a straight chain becomes the all-anti zigzag, the alkane minimum,
 * with every other substituent staggered); about a double bond, CIS or TRANS
 * to it as the sketch draws them (0° or 180°), which is the configuration
 * the drawing asks for — the walk used to give cis- and trans-but-2-ene the
 * same 60° twist. The atom's free directions are turned together about the
 * bond, so their angles to each other are untouched.
 *
 * A cumulene's inner atoms are linear, and nothing on them says which way the
 * chain's end should face: the reference is what the other end carries. Each
 * C=C along the way holds its π bond at right angles to the last one's, so
 * the two ends are crossed at 90° over two double bonds (allene, a
 * carbodiimide) and lie in one plane over three, cis or trans as drawn. An
 * allene used to start flat, its torsion read off three atoms in a line.
 *
 * An ester's or an amide's C–O or C–N bond is Z, not as drawn (zAcylBond).
 */
function torsionTurn(
  molecule: Molecule,
  pos: Vec3[],
  adj: number[][],
  atom: number,
  parent: number,
  lead: number,
  directions: Vec3[],
  domains: number[],
): { angle: number; nearest: Vec3 } | null {
  const heavy = (i: number) => molecule.atoms[i].element !== 'H';
  const orderOf = (i: number, j: number) => molecule.bonds.find((b) =>
    (b.atom1Index === i && b.atom2Index === j) || (b.atom1Index === j && b.atom2Index === i))?.order ?? 1;
  const order = orderOf(parent, atom);
  if (order === 3) return null; // linear: no torsion to set

  // `far`, the atom at the other end of the double bond, or of the cumulene's
  // whole chain of them. The domain count tells a linear C from the bent S of
  // N=S=N, which has two double bonds and a lone pair.
  let far = parent;
  let before = atom;
  let doubleBonds = order === 2 ? 1 : 0;
  while (doubleBonds > 0 && domains[far] === 2) {
    const beyond = adj[far].find((nb) => nb !== before);
    if (beyond === undefined || orderOf(far, beyond) !== 2) break;
    [before, far] = [far, beyond];
    doubleBonds++;
  }

  // the free direction nearest a torsion with `from`, and the turn that puts it there
  const at = pos[atom];
  const turnTo = (from: number, target: number) => {
    const torsionOf = (v: Vec3) => dihedralAngle(pos[from], pos[far], at, [at[0] + v[0], at[1] + v[1], at[2] + v[2]]);
    const gap = (angle: number) => Math.atan2(Math.sin(target - angle), Math.cos(target - angle));
    const nearest = directions.reduce((best, v) => (Math.abs(gap(torsionOf(v))) < Math.abs(gap(torsionOf(best))) ? v : best));
    return { angle: gap(torsionOf(nearest)), nearest };
  };

  const acyl = zAcylBond(molecule, adj, parent, atom);
  if (acyl && order === 1) {
    if (parent === acyl.carbon && pos[acyl.oxygen]) return turnTo(acyl.oxygen, 0);
    if (parent !== acyl.carbon && pos[acyl.group]) return turnTo(acyl.group, lead === acyl.oxygen ? 0 : Math.PI);
  }

  const others = adj[far].filter((nb) => nb !== before && pos[nb]);
  const reference = (order === 1 ? others.find((nb) => heavy(nb) && drawnOpposite(molecule, far, atom, nb, lead)) : undefined)
    ?? others.find(heavy) ?? others[0];
  if (reference === undefined || lead === undefined) return null;

  let target = Math.PI;
  if (doubleBonds > 0 && doubleBonds % 2 === 0) {
    target = Math.PI / 2;
  } else if (order === 2 && heavy(reference) && heavy(lead)) {
    const [p, a, r, l] = [far, atom, reference, lead].map((i) => molecule.atoms[i]);
    const sideR = sideOf(p, a, r);
    const sideL = sideOf(p, a, l);
    // same side of the double bond in the sketch: cis
    if (Math.abs(sideR) > 1e-6 && Math.abs(sideL) > 1e-6 && Math.sign(sideR) === Math.sign(sideL)) target = 0;
  }

  return turnTo(reference, target);
}

/** An atom's free directions turned to that torsion, the lead's first. */
function setTorsion(
  molecule: Molecule,
  pos: Vec3[],
  adj: number[][],
  atom: number,
  parent: number,
  lead: number,
  directions: Vec3[],
  domains: number[],
): Vec3[] {
  const turn = torsionTurn(molecule, pos, adj, atom, parent, lead, directions, domains);
  if (!turn) return directions;
  const { angle, nearest } = turn;
  const axis = vecNormalize(vecSub(pos[atom], pos[parent]));
  const cosT = Math.cos(angle);
  const sinT = Math.sin(angle);
  const turned = directions.map((v) => rotateRodrigues(v, axis, cosT, sinT));
  // the lead's slot first, so the caller hands it to the lead
  const leadSlot = directions.indexOf(nearest);
  return [turned[leadSlot], ...turned.filter((_, i) => i !== leadSlot)];
}

/** `v` turned rigidly by the least rotation that lays `from` on `to`. Unlike
 *  rotateToward, which inverts when the two are opposed: a mirror image is
 *  another ring. */
function turnOnto(v: Vec3, from: Vec3, to: Vec3): Vec3 {
  if (vecDot(from, to) > -1 + 1e-6) return rotateToward(v, from, to);
  const across = vecNormalize(crossProduct(from, Math.abs(from[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]));
  return rotateRodrigues(v, across, -1, 0);
}

/**
 * The directions of an atom's ideal shape that its bonds leave open: the shape
 * is turned so its first direction lies along the first bond, then spun about
 * it to bring its nearest direction round to the second; each bond takes the
 * direction nearest it, and the rest are where its other neighbours go.
 * Without the spin a ring atom's groups pointed wherever the first turn left
 * them: a CH₂OH and the OH on the next carbon began 1.44 Å apart (sucrose,
 * 2026-12-26).
 */
function openSlots(shape: Vec3[], bonds: Vec3[]): Vec3[] {
  const along = bonds.filter((v) => Math.hypot(...v) > 1e-6).map(vecNormalize);
  if (along.length === 0) return shape;
  let turned = shape.map((v) => rotateToward(v, shape[0], along[0]));
  const nearestTo = (bond: Vec3, free: number[]) =>
    free.reduce((best, i) => (vecDot(bond, turned[i]) > vecDot(bond, turned[best]) ? i : best), free[0]);
  if (along.length > 1 && shape.length > 1) {
    const axis = along[0];
    const near = turned[nearestTo(along[1], shape.map((_, i) => i).slice(1))];
    // both seen down the first bond; one in line with it has no side to show
    const across = (v: Vec3): Vec3 => vecSub(v, [0, 1, 2].map((c) => axis[c] * vecDot(v, axis)) as Vec3);
    const [from, to] = [across(near), across(along[1])];
    if (Math.hypot(...from) > 1e-3 && Math.hypot(...to) > 1e-3) {
      const angle = Math.atan2(vecDot(crossProduct(from, to), axis), vecDot(from, to));
      turned = turned.map((v) => rotateRodrigues(v, axis, Math.cos(angle), Math.sin(angle)));
    }
  }
  let free = turned.map((_, i) => i);
  for (const bond of along) {
    if (free.length === 0) break;
    const taken = nearestTo(bond, free);
    free = free.filter((i) => i !== taken);
  }
  return free.map((i) => turned[i]);
}

/**
 * Ring bonds: a bond (a, b) is in a ring when a still reaches b after
 * removing the bond itself. The graph-walk embedder cannot close a
 * ring — it walks around the ring in a zig-zag and the closure bond
 * ends up meters off, with adjacent ring H's overlapping (cyclooctane
 * H-H at 0.90 Å). Ring atoms are therefore seeded from the 2D input
 * coordinates, which are a proper polygon.
 */
export function ringBonds(molecule: Molecule): Set<string> {
  const adj: number[][] = Array.from({ length: molecule.atoms.length }, () => []);
  for (const bond of molecule.bonds) {
    adj[bond.atom1Index].push(bond.atom2Index);
    adj[bond.atom2Index].push(bond.atom1Index);
  }
  const rings = new Set<string>();
  for (const bond of molecule.bonds) {
    const a = bond.atom1Index;
    const b = bond.atom2Index;
    // BFS from a, skipping the direct a-b edge: is b still reachable?
    const seen = new Set<number>([a]);
    const queue = adj[a].filter((nb) => nb !== b);
    for (const nb of queue) seen.add(nb);
    let found = false;
    let head = 0;
    while (head < queue.length && !found) {
      const node = queue[head++];
      for (const nb of adj[node]) {
        if (nb === b) {
          found = true;
          break;
        }
        if (!seen.has(nb)) {
          seen.add(nb);
          queue.push(nb);
        }
      }
    }
    if (found) rings.add(`${Math.min(a, b)}-${Math.max(a, b)}`);
  }
  return rings;
}

/** Does the molecule contain any ring bonds? (The symmetry-breaking
 *  kick in the refinement path applies only to ring molecules.) */
export function hasRingBonds(molecule: Molecule): boolean {
  return ringBonds(molecule).size > 0;
}

/** Å: a nonbonded contact this close in a start is a clash — well under any
 *  real one (a geminal H···H is 1.78 Å). A pair is also a clash when the
 *  bonding guard would call it a new bond (`newBondLimit`): the
 *  1,1-diphenylethylene bromonium started with its Br 1.89 Å from a phenyl's
 *  ortho carbon, past 1.5 Å but well inside C···Br's 2.36 Å (2026-10-24). */
const CLASH = 1.5;

/**
 * Rings are seeded flat from the sketch, so their orientation is the
 * drawing's, never chosen: two rings on one carbon (1,1-diphenylethane) start
 * coplanar, their inner ortho H's 0.61 Å apart, and the overlap pass then
 * squeezed each of those C–H bonds to 0.83 Å (2026-10-23). A ring hung on a
 * single bond is free to turn about it — the real molecule's phenyls twist
 * out of each other's way — so where the ring's side of such a bond clashes
 * with the rest, it is turned to the angle (in 15° steps) that leaves the
 * most room, the pass repeating while it helps. The smaller side turns, when both hold a ring.
 */
function turnClashingRings(molecule: Molecule, pos: Vec3[], adj: number[][], rings: Set<string>, ringAtoms: Set<number>): void {
  const n = molecule.atoms.length;
  // the atoms on `from`'s side of the bond from–across
  const sideOf = (from: number, across: number) => {
    const side = new Set<number>([from]);
    const queue = [from];
    while (queue.length > 0) {
      const atom = queue.shift()!;
      for (const nb of adj[atom]) {
        if ((atom === from && nb === across) || side.has(nb)) continue;
        side.add(nb);
        queue.push(nb);
      }
    }
    return side;
  };
  const distance = (i: number, j: number) => Math.hypot(pos[i][0] - pos[j][0], pos[i][1] - pos[j][1], pos[i][2] - pos[j][2]);

  // a pair sharing a neighbour is exempt, as in the guard: its distance is
  // set by the angle between two bonds, and no turn changes it
  const shareNeighbour = (i: number, j: number) => adj[i].some((k) => adj[j].includes(k));
  const STEPS = 24; // 15° apart

  // Turning one ring changes what the next one sees — two phenyls on one
  // carbon have to settle together — so the pass repeats while it helps.
  for (let pass = 0; pass < 4; pass++) {
    let turnedAny = false;
    for (const bond of molecule.bonds) {
      const [a, b] = [bond.atom1Index, bond.atom2Index];
      if (bond.order !== 1 || rings.has(`${Math.min(a, b)}-${Math.max(a, b)}`)) continue;
      if (zAcylBond(molecule, adj, a, b)) continue; // planar, and Z: the bonds either side of it can turn
      const sides = [sideOf(a, b), sideOf(b, a)].filter((side) => [...side].some((i) => ringAtoms.has(i)));
      if (sides.length === 0) continue;
      const turning = sides.reduce((small, side) => (side.size < small.size ? side : small));
      const rest = Array.from({ length: n }, (_, i) => i).filter((i) => !turning.has(i));
      const pivot = turning.has(a) ? a : b;
      const fixed = pivot === a ? b : a;
      // the tightest contact across the bond, as its distance less the distance
      // that makes it a clash: negative is a clash
      const room = () => {
        let tightest = Infinity;
        for (const i of turning) {
          for (const j of rest) {
            if ((i === pivot && j === fixed) || shareNeighbour(i, j)) continue;
            const limit = Math.max(CLASH, newBondLimit(molecule.atoms[i].element, molecule.atoms[j].element));
            tightest = Math.min(tightest, distance(i, j) - limit);
          }
        }
        return tightest;
      };
      if (room() >= 0) continue;

      const axis = vecNormalize(vecSub(pos[pivot], pos[fixed]));
      const start = new Map([...turning].map((i) => [i, pos[i]]));
      const turnTo = (angle: number) => {
        const [cosT, sinT] = [Math.cos(angle), Math.sin(angle)];
        for (const [i, p] of start) {
          const v = rotateRodrigues(vecSub(p, pos[fixed]), axis, cosT, sinT);
          pos[i] = [pos[fixed][0] + v[0], pos[fixed][1] + v[1], pos[fixed][2] + v[2]];
        }
      };
      let best = 0;
      let bestRoom = room();
      for (let k = 1; k < STEPS; k++) {
        turnTo((2 * Math.PI * k) / STEPS);
        const r = room();
        if (r > bestRoom) {
          bestRoom = r;
          best = k;
        }
      }
      turnTo((2 * Math.PI * best) / STEPS);
      if (best !== 0) turnedAny = true;
    }
    if (!turnedAny) break;
  }
}

/** A placed molecule with its clashing groups turned apart, as the embedder's
 *  own are: for a start whose ring was flipped to its other chair, which
 *  carries each group to a new place. */
export function turnClashesApart(molecule: Molecule): Molecule {
  const pos = molecule.atoms.map((a): Vec3 => [a.x, a.y, a.z]);
  const adj: number[][] = molecule.atoms.map(() => []);
  for (const { atom1Index: i, atom2Index: j } of molecule.bonds) {
    adj[i].push(j);
    adj[j].push(i);
  }
  const rings = ringBonds(molecule);
  turnClashingRings(molecule, pos, adj, rings, new Set([...rings].flatMap((key) => key.split('-').map(Number))));
  return { ...molecule, atoms: molecule.atoms.map((a, i) => ({ ...a, x: pos[i][0], y: pos[i][1], z: pos[i][2] })) };
}

// The 3D embedder: graph-walk placement along ideal hybrid vectors at
// covalent bond lengths, each torsion chosen as the atom is placed (anti about
// single bonds, the sketch's cis/trans about double bonds — setTorsion). Its
// output is the GFN2 optimiser's start, and the structure shown when that
// optimisation cannot run.
/**
 * A four-coordinate d⁸ metal in a singlet is square planar: in a tetrahedral
 * field its eight d electrons would put four in the triply degenerate t₂ set,
 * which no closed shell can hold. Started tetrahedral, [Ni(CN)₄]²⁻ never
 * converged — GFN2's SCC oscillates there (NOTES.md, 2026-10-06). A triplet
 * (NiCl₄²⁻, the high-spin partner) keeps the tetrahedral start.
 */
function squarePlanarD8(molecule: Molecule, atom: number, coordinationNumber: number): boolean {
  return coordinationNumber === 4
    && (molecule.multiplicity ?? 1) === 1
    && dElectronCount(molecule, atom) === 8;
}

/**
 * The ring systems with a shape of their own, for ring-shape-search.ts to find:
 * rings that share atoms, one too large for its pucker to be guessed, or one of
 * six or seven with a group on it, whose pucker decides where the group points
 * (lovastatin's lactone). Not a saturated ring of six, whose chair is chosen by
 * its groups (ring-flip.ts); nor a ring of five, whose pucker moves round it
 * almost freely, so that GFN2-xTB finds it (chosen here, by strain, it left
 * raffinose 6 kcal/mol higher); nor a flat system drawn flat (naphthalene); nor
 * one with a centre of more than four domains, or a metal, which OpenChemLib
 * would build as a tetrahedron.
 */
export function ringsToShape(molecule: Molecule): number[][] {
  const bonds = [...ringBonds(molecule)].map((key) => key.split('-').map(Number) as [number, number]);
  const domains = electronDomainCounts(molecule);
  const unsaturated = new Set(molecule.bonds.flatMap((b) => (b.order >= 2 ? [b.atom1Index, b.atom2Index] : [])));
  return ringSystems(molecule.atoms.length, bonds).filter((system) => {
    const joined = system.some((i) => bonds.filter((bond) => bond.includes(i)).length > 2);
    const saturatedSix = system.length === 6 && !system.some((i) => unsaturated.has(i));
    const carriesGroup = molecule.bonds.some(({ atom1Index: i, atom2Index: j }) => [[i, j], [j, i]].some(([at, group]) =>
      system.includes(at) && !system.includes(group) && domains[at] === 4 && molecule.atoms[group].element !== 'H'));
    return (joined || system.length > 7 || (system.length > 5 && !saturatedSix && carriesGroup))
      && system.every((i) => domains[i] > 0 && domains[i] <= 4)
      && !(system.every((i) => unsaturated.has(i)) && drawingFits(molecule, system, bonds, ringScale(molecule, bonds)));
  });
}

/** What brings the drawing's rings to their bonds' covalent lengths: one
 *  factor for them all, for a ring has to close. */
function ringScale(molecule: Molecule, bonds: [number, number][]): number {
  const bondLength = bondLengthFor(molecule);
  let drawn = 0;
  let wanted = 0;
  for (const [i, j] of bonds) {
    drawn += Math.hypot(molecule.atoms[i].x - molecule.atoms[j].x, molecule.atoms[i].y - molecule.atoms[j].y);
    wanted += bondLength(i, j);
  }
  return drawn > 1e-9 ? wanted / drawn : 1;
}

/** `shapes`: the least strained shape of each system in `ringsToShape`. One
 *  without is placed from the drawing, or its bond graph. */
export function place3D(molecule: Molecule, shapes: RingShape[] = []): [number, number, number][] {
  const n = molecule.atoms.length;
  const adj: number[][] = Array.from({ length: n }, () => []);
  // atoms carrying a π bond: planar in a ring, trigonal or linear anywhere
  const hasPi = new Array<boolean>(n).fill(false);
  for (const bond of molecule.bonds) {
    adj[bond.atom1Index].push(bond.atom2Index);
    adj[bond.atom2Index].push(bond.atom1Index);
    if (bond.order >= 2) {
      hasPi[bond.atom1Index] = true;
      hasPi[bond.atom2Index] = true;
    }
  }
  const bondLength = bondLengthFor(molecule);
  const domains = electronDomainCounts(molecule);

  const pos: [number, number, number][] = new Array(n);
  const placed = new Set<number>();

  // Seed ring atoms from the 2D input: the sketcher's ring is a proper
  // polygon (correct closure, correct angles, no overlaps), while the
  // graph walk would leave the ring a broken zig-zag that the
  // optimizer then spends hundreds of iterations rebuilding. A saturated
  // ring is lifted with alternating ±z offsets (a rough pucker): a flat
  // cyclohexane is a high-energy symmetric start whose collective
  // puckering costs the optimizer hundreds of iterations. A ring atom
  // with a π bond stays in the plane (see below).
  const rings = ringBonds(molecule);
  const ringAtoms = new Set<number>();
  for (const key of rings) {
    const [i, j] = key.split('-').map(Number);
    ringAtoms.add(i);
    ringAtoms.add(j);
  }
  // Traverse the ring cycle so the alternation is consistent.
  const ringList: number[] = [];
  if (ringAtoms.size > 0) {
    const first = [...ringAtoms][0];
    const ringAdj = new Map<number, number[]>();
    for (const key of rings) {
      const [i, j] = key.split('-').map(Number);
      if (!ringAdj.has(i)) ringAdj.set(i, []);
      if (!ringAdj.has(j)) ringAdj.set(j, []);
      ringAdj.get(i)!.push(j);
      ringAdj.get(j)!.push(i);
    }
    let prev = -1;
    let curr = first;
    while (ringList.length < ringAtoms.size) {
      ringList.push(curr);
      const nbs = ringAdj.get(curr)!.filter((nb) => nb !== prev && !ringList.includes(nb));
      if (nbs.length === 0) {
        // The walk exhausted its cycle. Molecules with SEVERAL
        // SEPARATE rings (biphenyl, the triphenyl ylide) have
        // multiple disjoint cycles — restart the walk at the next
        // unplaced ring atom, or we crash later on pos[i] for the
        // unplaced rings (the centroid loop reads every ring atom).
        const next = [...ringAtoms].find((a) => !ringList.includes(a));
        if (next === undefined) break;
        prev = -1;
        curr = next;
      } else {
        prev = curr;
        curr = nbs[0];
      }
    }
  }
  const ringBondList = [...rings].map((key) => key.split('-').map(Number) as [number, number]);
  const scale = ringScale(molecule, ringBondList);
  // Only saturated ring atoms are lifted. An atom with a π bond is trigonal
  // and its ring is planar: puckering benzene, as this did for every ring,
  // only gave the optimiser a ring to flatten.
  const PUCKER = 0.25; // Å, about cyclohexane's chair
  ringList.forEach((i, k) => {
    const lift = hasPi[i] ? 0 : (k % 2 === 0 ? 1 : -1) * PUCKER;
    pos[i] = [molecule.atoms[i].x * scale, molecule.atoms[i].y * scale, lift];
    placed.add(i);
  });

  // A bridged ring system has no flat drawing — one bridge crosses the ring
  // the others make — so a system whose drawing is not a shape it can have
  // is placed from its bond graph instead (bridged-rings.ts).
  const fromBondGraph = new Set<number>();
  // A C=C out of such a ring, to an atom that carries more: that atom is the
  // walk's to place, which lays the bond cis or trans as drawn. Set beside its
  // ring ahead of the walk, and reached from its far side, it came out as
  // either (vitamin D₃, 2026-12-26).
  const leavesByDoubleBond = (atom: number, nb: number) => adj[nb].length > 1 && molecule.bonds.some((b) => b.order === 2
    && ((b.atom1Index === atom && b.atom2Index === nb) || (b.atom2Index === atom && b.atom1Index === nb)));
  const carriedBy = new Map<number, number>(); // what is placed on a ring atom ahead of the walk, and on which
  for (const system of ringSystems(n, ringBondList)) {
    // rings with a shape of their own (ring-shapes.ts), laid on the drawing
    const shape = shapes.find((s) => s.system.length === system.length && s.system.every((i) => system.includes(i)));
    if (shape) {
      const middle = [0, 1, 2].map((c) => shape.atoms.reduce((sum, p) => sum + p[c], 0) / system.length) as Vec3;
      const { rows, view, centre } = layOnDrawing(shape.atoms.map((p) => vecSub(p, middle)),
        shape.system.map((i) => [molecule.atoms[i].x * scale, molecule.atoms[i].y * scale]));
      const laid = (v: Vec3): Vec3 => [vecDot(rows[0], v), vecDot(rows[1], v), vecDot(view, v)];
      shape.system.forEach((atom, k) => {
        const [x, y, z] = laid(vecSub(shape.atoms[k], middle));
        pos[atom] = [x + centre[0], y + centre[1], z];
        fromBondGraph.add(atom);
      });
      for (const [atom, others] of shape.carried) {
        for (const [nb, direction] of others) {
          if (ringAtoms.has(nb)) continue; // another ring system, set in place by the walk
          if (leavesByDoubleBond(atom, nb)) continue;
          const v = vecNormalize(laid(direction));
          const length = bondLength(atom, nb);
          pos[nb] = [pos[atom][0] + length * v[0], pos[atom][1] + length * v[1], pos[atom][2] + length * v[2]];
          placed.add(nb);
          carriedBy.set(nb, atom);
        }
      }
      continue;
    }
    if (drawingFits(molecule, system, ringBondList, scale)) continue;
    const cage = placeFromBondGraph(molecule, system, ringBondList, bondLength, scale);
    system.forEach((atom, k) => {
      pos[atom] = cage[k];
      fromBondGraph.add(atom);
    });
  }

  // Two rings sharing one atom stand at right angles there; drawn flat, that
  // atom is a cross, with no handedness for a wedge to set (griseofulvin came
  // out inverted either way it was drawn). The smaller side is turned a quarter
  // round the line between its two bonds; which way, the wedges decide after.
  const ringNeighbours = (i: number) => adj[i].filter((nb) => rings.has(`${Math.min(i, nb)}-${Math.max(i, nb)}`));
  for (const spiro of ringAtoms) {
    if (fromBondGraph.has(spiro) || ringNeighbours(spiro).length !== 4) continue;
    const sides = ringNeighbours(spiro).map((nb) => {
      const side = [nb];
      for (const atom of side) {
        for (const next of ringNeighbours(atom)) if (next !== spiro && !side.includes(next)) side.push(next);
      }
      return side;
    }).filter((side) => ringNeighbours(spiro).filter((nb) => side.includes(nb)).length === 2);
    if (sides.length === 0) continue; // a cage's atom: its four bonds are one system
    const turning = sides.reduce((small, side) => (side.length < small.length ? side : small));
    const [u, v] = ringNeighbours(spiro).filter((nb) => turning.includes(nb)).map((nb) => vecNormalize(vecSub(pos[nb], pos[spiro])));
    const between: Vec3 = [u[0] + v[0], u[1] + v[1], u[2] + v[2]];
    if (Math.hypot(...between) < 1e-6) continue;
    for (const i of turning) {
      const turned = rotateRodrigues(vecSub(pos[i], pos[spiro]), vecNormalize(between), 0, 1);
      pos[i] = [pos[spiro][0] + turned[0], pos[spiro][1] + turned[1], pos[spiro][2] + turned[2]];
    }
  }

  // Ring H placement. A tetrahedral ring atom has two slots, one above the
  // ring and one below, both leaning outward: away from the atom's own two
  // ring bonds. (Until 2026-12-26 the first H went straight up the ring's
  // normal, which at a puckered atom can lean in over the ring; a group a
  // wedge then put in its place leaned in with it, and sucrose's CH₂OH began
  // 1.25 Å from the OH across the ring.)
  // "Outward" is the atom's own ring's: it was taken from the centroid of
  // every ring atom, and with two rings on one carbon (1,1-diphenylethane)
  // that centroid lies between the rings, so the inner atoms' H's pointed
  // into their own ring — 0.35 Å from a ring carbon, which the overlap pass
  // then tore to 1.85 Å from its neighbour (2026-10-23).
  if (ringAtoms.size > 0) {
    for (const i of ringAtoms) {
      if (fromBondGraph.has(i)) continue;
      const ringNbs = adj[i].filter((nb) => ringAtoms.has(nb));
      if (ringNbs.length !== 2) continue;
      const hNbs = adj[i].filter((nb) => molecule.atoms[nb].element === 'H' && !placed.has(nb));
      if (hNbs.length === 0) continue;
      const v1 = [pos[ringNbs[0]][0] - pos[i][0], pos[ringNbs[0]][1] - pos[i][1], pos[ringNbs[0]][2] - pos[i][2]];
      const v2 = [pos[ringNbs[1]][0] - pos[i][0], pos[ringNbs[1]][1] - pos[i][1], pos[ringNbs[1]][2] - pos[i][2]];
      const l1 = Math.hypot(...v1) || 1;
      const l2 = Math.hypot(...v2) || 1;
      const u1 = [v1[0] / l1, v1[1] / l1, v1[2] / l1];
      const u2 = [v2[0] / l2, v2[1] / l2, v2[2] / l2];
      // Ring normal from the two ring bonds.
      let n: [number, number, number] = [
        u1[1] * u2[2] - u1[2] * u2[1],
        u1[2] * u2[0] - u1[0] * u2[2],
        u1[0] * u2[1] - u1[1] * u2[0],
      ];
      const ln = Math.hypot(...n);
      if (ln < 1e-9) continue;
      n = [n[0] / ln, n[1] / ln, n[2] / ln];
      // Outward: opposite the sum of the two ring-bond directions, which
      // lies in their plane and bisects the ring angle (never zero here —
      // the bonds are not collinear, or the normal above would be).
      const out = [-(u1[0] + u2[0]), -(u1[1] + u2[1]), -(u1[2] + u2[2])];
      const lo = Math.hypot(...out);
      const eq: [number, number, number] = [out[0] / lo, out[1] / lo, out[2] / lo];

      // A trigonal ring atom (three neighbours: an aromatic or vinylic CH)
      // has only the in-plane slot; axial first put benzene's H's straight up
      // out of the ring.
      const HALF_TETRAHEDRAL = (109.47 / 2) * Math.PI / 180;
      const leaning = (side: 1 | -1) => [0, 1, 2].map((c) =>
        Math.cos(HALF_TETRAHEDRAL) * eq[c] + side * Math.sin(HALF_TETRAHEDRAL) * n[c]);
      const slots = adj[i].length === 3 ? [eq] : [leaning(1), leaning(-1)];
      for (let k = 0; k < hNbs.length && k < slots.length; k++) {
        const h = hNbs[k];
        const length = bondLength(i, h);
        pos[h] = [
          pos[i][0] + length * slots[k][0],
          pos[i][1] + length * slots[k][1],
          pos[i][2] + length * slots[k][2],
        ];
        placed.add(h);
        carriedBy.set(h, i);
      }
    }
  }

  // A bridged system's atoms already sit where their bonds put them in 3D,
  // so what each carries goes in the directions its ring bonds leave open —
  // the slots a lone pair would take — heavy atoms first. The flat ring's
  // rule above (one axial, one outward) assumes a ring plane, and a cage
  // atom has none. An atom with more to carry than open slots is left to the
  // walk.
  for (const i of fromBondGraph) {
    const unplaced = adj[i].filter((nb) => !placed.has(nb) && !leavesByDoubleBond(i, nb));
    if (unplaced.length === 0) continue;
    const bonds = adj[i].filter((nb) => placed.has(nb)).map((nb) => vecSub(pos[nb], pos[i]));
    const open = getLonePairDirections(bonds, Math.max(domains[i], adj[i].length));
    if (open.length < unplaced.length) continue;
    const heavy = unplaced.filter((nb) => molecule.atoms[nb].element !== 'H');
    [...heavy, ...unplaced.filter((nb) => molecule.atoms[nb].element === 'H')].forEach((nb, k) => {
      const length = bondLength(i, nb);
      pos[nb] = [pos[i][0] + length * open[k][0], pos[i][1] + length * open[k][1], pos[i][2] + length * open[k][2]];
      placed.add(nb);
      carriedBy.set(nb, i);
    });
  }

  // Root the walk on a ring atom when the molecule has a ring: the ring was
  // just seeded from the drawn coordinates, and rooting inside it keeps the
  // rest of the walk in that same frame. Rooting on a substituent instead
  // parks it at the origin while the ring stays where it was drawn — the
  // all-cis hexol's first oxygen ended up 5 A from the carbon it belongs to,
  // and the refinement, dragging it back, inverted a neighbouring center.
  let root = 0;
  for (let i = 0; i < n; i++) {
    if (molecule.atoms[i].element !== 'H' && adj[i].length > 0 && placed.has(i)) {
      root = i;
      break;
    }
  }
  if (!placed.has(root)) {
    for (let i = 0; i < n; i++) {
      if (molecule.atoms[i].element !== 'H' && adj[i].length > 0) {
        root = i;
        break;
      }
    }
    pos[root] = [0, 0, 0];
  }

  placed.add(root);

  // Lone pairs are electron domains too: the bonds go where the AXₘEₙ
  // shape puts them, not where the neighbour count alone would. Counted by
  // neighbours only, water started linear, ClF₃ trigonal planar (GFN2 found
  // a flat stationary point there, 15 kcal/mol above the T-shape, and
  // stayed) and ICl₄⁻ tetrahedral (it ended distorted, 17 kcal/mol above
  // square planar). A metal is not counted (domains 0): its neighbours set
  // its shape.
  //
  // Seven domains (IF₇ AX₇, XeF₆ AX₆E) are left undone on purpose, for now:
  // they start octahedral (the count tops out at six), not as a pentagonal
  // bipyramid. Decided with the user 2026-10-13 — they are rare in a
  // general-chemistry lesson, and GFN2 is left to find their shape.
  const vectorsOf = (atom: number) => (squarePlanarD8(molecule, atom, adj[atom].length)
    ? SQUARE_PLANAR_VECTORS
    : vseprBondVectors(domains[atom], adj[atom].length));

  // The walk starts from one ring system. Every other is a piece, with the
  // hydrogens and branches its atoms already carry, that keeps its shape and is
  // set in place when the walk reaches it. Left where they were drawn, two
  // rings joined through an atom had whatever distance was left for the last
  // bond: sucrose's C–O began at 3.16 Å with groups 0.5 Å apart, and GFN2 made
  // new bonds of the wreck (2026-12-26).
  const pieces = new Map<number, Map<number, Vec3>>(); // each atom's piece: its atoms, where they were drawn
  const rootSystem: number[] = [];
  for (const system of ringSystems(n, ringBondList)) {
    const atoms = [...system];
    for (const [atom, carrier] of carriedBy) if (system.includes(carrier)) atoms.push(atom);
    if (atoms.includes(root)) {
      rootSystem.push(...atoms);
      continue;
    }
    const piece = new Map(atoms.map((atom) => [atom, pos[atom]]));
    for (const atom of atoms) {
      pieces.set(atom, piece);
      placed.delete(atom);
      delete pos[atom];
    }
  }

  /** Set the piece holding `atom` in place: `atom` at `at`, its bond to
   *  `parent` in a slot its own bonds leave open, turned about that bond as the
   *  walk turns any branch. */
  const placePiece = (atom: number, parent: number, at: Vec3): number[] => {
    const piece = pieces.get(atom)!;
    const drawn = piece.get(atom)!;
    const within = adj[atom].filter((nb) => piece.has(nb));
    const slot = openSlots(vectorsOf(atom), within.map((nb) => vecSub(piece.get(nb)!, drawn)))[0];
    const toParent = vecNormalize(vecSub(pos[parent], at));
    for (const [i, p] of piece) {
      const v = slot ? turnOnto(vecSub(p, drawn), slot, toParent) : vecSub(p, drawn);
      pos[i] = [at[0] + v[0], at[1] + v[1], at[2] + v[2]];
      placed.add(i);
    }
    // of the ring's own two bonds, the one drawn across from what the parent
    // already carries: anti to that, the ring lies on the side it was drawn
    const heavy = (i: number) => molecule.atoms[i].element !== 'H';
    const behind = adj[parent].filter((nb) => nb !== atom && placed.has(nb) && heavy(nb));
    const lead = within.find((nb) => heavy(nb) && behind.some((b) => drawnOpposite(molecule, parent, atom, b, nb)))
      ?? within.find(heavy);
    if (lead !== undefined) {
      const turn = torsionTurn(molecule, pos, adj, atom, parent, lead, [vecSub(pos[lead], at)], domains);
      if (turn) {
        const axis = vecNormalize(vecSub(at, pos[parent]));
        for (const i of piece.keys()) {
          if (i === atom) continue;
          const v = rotateRodrigues(vecSub(pos[i], at), axis, Math.cos(turn.angle), Math.sin(turn.angle));
          pos[i] = [at[0] + v[0], at[1] + v[1], at[2] + v[2]];
        }
      }
    }
    return [...piece.keys()];
  };

  const queue = [root, ...rootSystem];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    const unplaced = adj[curr].filter((ni) => !placed.has(ni));
    if (unplaced.length === 0) continue;

    const placedNeighbors = adj[curr].filter((ni) => placed.has(ni));
    let available = openSlots(vectorsOf(curr), placedNeighbors.map((pn) => vecSub(pos[pn], pos[curr])));
    if (available.length === 0) continue;

    // Heavy atoms before hydrogens: the first heavy child takes the slot
    // the torsion below is chosen for.
    const ordered = [
      ...unplaced.filter((nb) => molecule.atoms[nb].element !== 'H'),
      ...unplaced.filter((nb) => molecule.atoms[nb].element === 'H'),
    ];
    // An atom grown from one placed neighbour (a chain, a branch, a ring's
    // substituent) is free to turn about that bond, and the minimal rotation
    // that aligned its directions left the torsion arbitrary — chains came
    // out eclipsed and coiled (octane's C3 and C8 0.17 A apart). Set it.
    if (placedNeighbors.length === 1) {
      available = setTorsion(molecule, pos, adj, curr, placedNeighbors[0], ordered[0], available, domains);
    }

    for (let k = 0; k < ordered.length; k++) {
      const vec = available[k % available.length];
      const nb = ordered[k];
      const length = bondLength(curr, nb);
      const at: Vec3 = [
        pos[curr][0] + length * vec[0],
        pos[curr][1] + length * vec[1],
        pos[curr][2] + length * vec[2],
      ];
      if (pieces.has(nb)) {
        queue.push(...placePiece(nb, curr, at));
        continue;
      }
      pos[nb] = at;
      placed.add(nb);
      queue.push(nb);
    }
  }

  turnClashingRings(molecule, pos, adj, rings, ringAtoms);

  // The drawn wedge and hash bonds fix each stereocenter's configuration, and
  // the graph walk knows nothing about them. This runs last, after the torsion
  // pass: a torsion rotation can carry a wedged atom along with a plain
  // neighbor, which would undo the very configuration just established.
  // Its warnings are deliberately dropped here — the final enforcement happens
  // after the optimisation (embed.ts, honourWedges), which collects them.
  applyWedgeStereo(molecule, pos);
  // The wedges' swap turns a branch rigidly onto its partner's direction and
  // leaves the branch's own rotor wherever that puts it: a wedged
  // cis-1,2-dimethylcyclohexane's methyl came out with an H 1.46 Å from the
  // ring's C6 (2026-11-24). A rigid turn about an acyclic bond keeps every
  // configuration — each centre's neighbours turn together, or lie on the
  // axis — so the clashes the swap left are turned out again.
  turnClashingRings(molecule, pos, adj, rings, ringAtoms);

  // Unplaced atoms (isolated) keep their 2D input coordinates.
  return pos.map((p, i) => p || [molecule.atoms[i].x, molecule.atoms[i].y, 0]);
}
