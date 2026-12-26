/**
 * The Lewis structure the user drew, made into orbitals the NBO way, and the
 * donor–acceptor energies E(2) between them.
 *
 * Pipek–Mezey picks its own localized orbitals, and with them its own
 * resonance structure: formamide drawn O=C–N localizes as O⁻–C=N⁺ (an N–C π
 * and an oxygen π lone pair), so the amide's n(N) → π*(C=O) donation is not
 * there to show. NBO answers that by choosing a Lewis structure, the one with
 * the most electrons in it or one the user names ($CHOOSE). Here the sketch
 * names it, as it names everything else: the drawing is the specification.
 *
 * The recipe is NBO's, in miniature (Reed, Curtiss & Weinhold, Chem. Rev.
 * 1988, 88, 899):
 *
 *  1. Take an orthonormal set of atomic orbitals, each still on its atom.
 *     For GFN2, whose basis is minimal, the Löwdin set (S^-1/2), the closest
 *     to the AOs themselves. For Hartree–Fock/def2-SVP, with several functions
 *     to a shell, NBO's own natural atomic orbitals
 *     (natural-atomic-orbitals.ts); its core orbitals are set aside first.
 *  2. Each lone pair the drawing implies (valence electrons, less the drawn
 *     bonds and charge, halved) is a top eigenvector of its atom's block of
 *     the density matrix, which is then projected out.
 *  3. Each drawn bond is the top eigenvector(s) of its two atoms' block of
 *     what is left: one for a single bond, two for a double, three for a
 *     triple. Within a multiple bond the most s-rich is the σ.
 *  4. Each bond's two halves are hybrids. An atom's hybrids from its several
 *     bonds are orthogonalized together, then each bond is re-formed from its
 *     pair, the occupancy-maximizing combination the bond and the other one its
 *     antibond.
 *  5. What an atom has left over is empty: an empty valence orbital (boron's
 *     p in BF₃, NBO's lone vacancy, LV) or, mostly d, a Rydberg-like polarization function.
 *
 * A bond drawn to an alkali metal is ionic, as in the VSEPR picture
 * (assign-orbitals.ts, ionicContacts): the metal's electron goes to the atom
 * it touches, which takes it as one more lone pair, and the metal keeps only
 * empty orbitals — NaOH is Na⁺ and ⁻OH, and the hydroxide's lone pairs donate
 * into the Na⁺'s empty 3s, the covalent part of an ionic bond.
 *
 * The set spans the basis and is orthonormal by construction. GFN2's Fock
 * matrix taken into it has a diagonal (each orbital's energy) and couplings,
 * and the coupling between a filled Lewis orbital i and an empty one j gives
 * the second-order stabilization
 *
 *     E(2) = qᵢ F²ᵢⱼ / (εⱼ − εᵢ)
 *
 * with qᵢ the donor's occupancy. This is NBO's E(2): a perturbative estimate
 * of what the donation is worth. It overstates strong resonance, and GFN2's
 * empty orbitals sit low (smaller εⱼ − εᵢ), so the numbers are for trends.
 *
 * An atom with two or three lone pairs has them in two kinds, as NBO's do:
 * one s-rich, pointing away from the bonds (σ), and the rest pure p, across
 * them (π) — water's n(σ) and n(π), a halogen's one σ and two π. They are
 * named so (kindsOfLonePairs): the π lone pair is the higher, and the one
 * that donates.
 */
import type { Molecule } from '../../mol-parser';
import { jacobiSymmetric } from '../../utils/eigen';
import { multiply, multiplyVector, quadratic } from '../../utils/matrix';
import { isAlkaliMetal, isDBlock, showsOnlyValenceS } from '../elements';
import { ionicContacts } from '../vsepr/assign-orbitals';
import { VALENCE_ELECTRONS } from '../valence-electrons';
import { shellPopulations } from './mulliken-populations';
import { naturalAtomicOrbitals, type MinimalShells, type ShellFunction } from './natural-atomic-orbitals';
import type { OrbitalSpace } from './localize-pm';
import type { LocalizedCharacter, LocalizedOrbital } from './order-localized';

export interface LewisOrbitals {
  /** The filled Lewis orbitals (lone pairs and bonds), ascending ⟨φ|F|φ⟩,
   *  then the empty ones (antibonds, empty valence orbitals), ascending. The
   *  core orbitals and the Rydbergs (d; an alkali metal's p; a second 2p) are
   *  left out: they take part in the set, not in the list. */
  orbitals: LocalizedOrbital[];
  /** ⟨φᵢ|F|φⱼ⟩ in eV between the orbitals above, in their order. */
  couplings: number[][];
  /** E(2) in eV between a filled orbital and an empty one, stored both ways
   *  round ([donor][acceptor] = [acceptor][donor]); 0 for any other pair. */
  donation: number[][];
  /** The share of the electrons the Lewis orbitals hold, 0–1. The rest is
   *  delocalization: what E(2) accounts for. */
  lewisShare: number;
  /** How many Rydberg orbitals were left out of the list. */
  rydbergs: number;
}

/** The orbitals, or why the drawing cannot be made into them. */
export type LewisResult = { lewis: LewisOrbitals } | { refusal: string };

const refuse = (refusal: string): LewisResult => ({ refusal });

/** The atomic orbitals the Lewis structure is read in: orthonormal, each on
 *  one atom, with the density and the Fock matrix (eV) written in them. */
interface AtomicSet {
  orbitals: Array<{ atomIndex: number; angular: 's' | 'p' | 'd' | 'f'; kind: 'core' | 'valence' | 'rydberg' }>;
  density: number[][];
  fock: number[][];
  /** Filled orbitals in all, the core's included. */
  occupied: number;
  /** An orbital of this set in the calculation's own basis functions. */
  inBasis(vector: number[]): number[];
  /** Each atom's share of an orbital, by shell. */
  shares(vector: number[]): Array<{ s: number; p: number; d: number }>;
}

/**
 * The Lewis-structure orbitals of a closed-shell GFN2 calculation, from the
 * molecule's drawn bonds, bond orders and formal charges.
 */
export function lewisOrbitals(molecule: Molecule, space: OrbitalSpace): LewisResult {
  const { basis, overlap } = space;
  const { half, inverseHalf } = squareRoots(overlap);
  const inBasis = (vector: number[]) => multiplyVector(inverseHalf, vector);
  return readLewisStructure(molecule, {
    // GFN2's d on the main group is a polarization function; an alkali
    // metal's valence shell is its ns alone, as in NBO's natural minimal
    // basis, so Na⁺'s 3p are Rydbergs too
    orbitals: basis.map(({ atomIndex, angular }) => ({
      atomIndex,
      angular,
      kind: angular === 'd' || (angular !== 's' && isAlkaliMetal(molecule.atoms[atomIndex].element)) ? 'rydberg' : 'valence',
    })),
    density: closedShellDensity(space.coefficients.slice(0, space.occupied).map((c) => multiplyVector(half, c))),
    fock: multiply(inverseHalf, multiply(space.hamiltonian, inverseHalf)),
    occupied: space.occupied,
    inBasis,
    shares: (vector) => shellPopulations(inBasis(vector), overlap, basis, molecule.atoms.length),
  });
}

/** A closed-shell calculation in a basis with more than one function to a
 *  shell: Hartree–Fock's, in def2-SVP. */
export interface GaussianSpace {
  basis: ShellFunction[];
  overlap: number[][];
  /** [orbital][basis function], lowest first, every orbital. */
  coefficients: number[][];
  /** Orbital energies, eV. */
  energies: number[];
  occupied: number;
  /** Each atom's core and valence shells, less any the basis replaces with
   *  an effective core potential. */
  shells: MinimalShells[];
}

/** The same from a larger basis, through its natural atomic orbitals. */
export function naturalLewisOrbitals(molecule: Molecule, space: GaussianSpace): LewisResult {
  const { overlap, coefficients, energies, occupied } = space;
  const natural = naturalAtomicOrbitals(space.basis, overlap, closedShellDensity(coefficients.slice(0, occupied)), space.shells);
  if (!natural) return refuse('its natural atomic orbitals could not be built');
  // each MO in the natural set, ⟨NAO|S|MO⟩: the density is then the filled
  // ones' and the Fock matrix Σ ε |MO⟩⟨MO|
  const applied = natural.map((o) => multiplyVector(overlap, o.coefficients));
  const orbitals = coefficients.map((c) => multiplyVector(applied, c));
  const fock = zeros(natural.length);
  orbitals.forEach((c, k) => {
    for (let i = 0; i < c.length; i++) for (let j = 0; j < c.length; j++) fock[i][j] += energies[k] * c[i] * c[j];
  });
  const angular = natural.map((o) => (['s', 'p', 'd', 'f'] as const)[o.l]);
  return readLewisStructure(molecule, {
    orbitals: natural.map((o, i) => ({ atomIndex: o.atomIndex, angular: angular[i], kind: o.kind })),
    density: closedShellDensity(orbitals.slice(0, occupied)),
    fock,
    occupied,
    inBasis: (vector) => overlap.map((_, mu) => natural.reduce((sum, o, i) => sum + vector[i] * o.coefficients[mu], 0)),
    shares: (vector) => {
      const shares = molecule.atoms.map(() => ({ s: 0, p: 0, d: 0 }));
      vector.forEach((x, i) => { const l = angular[i]; if (l !== 'f') shares[natural[i].atomIndex][l] += x * x; });
      return shares;
    },
  });
}

/** 2 Σ c cᵀ over the filled orbitals. */
function closedShellDensity(filled: number[][]): number[][] {
  const n = filled[0].length;
  const density = zeros(n);
  for (const c of filled) {
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) density[i][j] += 2 * c[i] * c[j];
  }
  return density;
}

function readLewisStructure(molecule: Molecule, set: AtomicSet): LewisResult {
  const { atoms } = molecule;
  const { density, fock } = set;
  const n = set.orbitals.length;
  const name = (atom: number) => `${atoms[atom].element}${atom + 1}`;

  // ── the drawn Lewis structure: bonds and orders as drawn, lone pairs from
  //    the electrons left over on each atom. A bond to an alkali metal is no
  //    shared pair: the metal's electron is counted on its partner instead.
  const cations = ionicContacts(molecule);
  const alkali = (atom: number) => isAlkaliMetal(atoms[atom].element);
  const bonds = molecule.bonds.filter((b) => !alkali(b.atom1Index) && !alkali(b.atom2Index));
  const contactsOf = (atom: number) => molecule.bonds.filter((b) => b.atom1Index === atom || b.atom2Index === atom).length;
  for (let a = 0; a < atoms.length; a++) {
    if (alkali(a) && contactsOf(a) > 1) {
      return refuse(`${name(a)} is drawn bonded to ${contactsOf(a)} atoms, and its one electron can go to only one of them`);
    }
  }
  const bondOrderSum = new Array<number>(atoms.length).fill(0);
  for (const bond of bonds) {
    if (bond.order < 1 || bond.order > 3) {
      return refuse('a bond is drawn as aromatic rather than single, double or triple, and a Lewis structure needs a Kekulé one');
    }
    bondOrderSum[bond.atom1Index] += bond.order;
    bondOrderSum[bond.atom2Index] += bond.order;
  }
  const lonePairs: number[] = [];
  for (let a = 0; a < atoms.length; a++) {
    const element = atoms[a].element;
    if (isDBlock(element) || (showsOnlyValenceS(element) && !isAlkaliMetal(element))) {
      return refuse(`${name(a)} is a metal, and a drawn Lewis structure does not describe its bonding`);
    }
    const valence = VALENCE_ELECTRONS[element];
    if (valence === undefined) return refuse(`there is no valence-electron count for ${element}`);
    // an alkali metal gives its electron away; its partner takes it
    const electrons = valence - (atoms[a].charge ?? 0) - (alkali(a) ? contactsOf(a) : 0) + cations[a].length;
    const left = electrons - bondOrderSum[a];
    if (left < 0) {
      return refuse(`${name(a)} is drawn with ${bondOrderSum[a]} bonds and has ${electrons} valence electrons to make `
        + 'them with — a three-centre bond (diborane’s bridges) is beyond a two-centre Lewis structure');
    }
    if (left % 2 !== 0) return refuse(`${name(a)} as drawn has an unpaired electron`);
    lonePairs.push(left / 2);
  }
  const drawnPairs = lonePairs.reduce((s, x) => s + x, 0) + bonds.reduce((s, b) => s + b.order, 0);
  const cores = set.orbitals.flatMap((o, mu) => (o.kind === 'core' ? [mu] : []));
  const valencePairs = set.occupied - cores.length;
  if (drawnPairs !== valencePairs) {
    return refuse(`the drawing accounts for ${2 * drawnPairs} valence electrons and the calculation has ${2 * valencePairs}`);
  }

  // ── 1. each atom's orbitals, less its core
  const onAtom: number[][] = atoms.map(() => []);
  set.orbitals.forEach((o, mu) => { if (o.kind !== 'core') onAtom[o.atomIndex].push(mu); });
  const isCore = set.orbitals.map((o) => o.kind === 'core');
  const valenceDensity = density.map((row, i) => row.map((x, j) => (isCore[i] || isCore[j] ? 0 : x)));

  // ── 2. lone pairs, then project them out of the density
  const lonePairVectors: Array<{ atom: number; vector: number[] }> = [];
  for (let a = 0; a < atoms.length; a++) {
    for (const vector of topEigenvectors(valenceDensity, onAtom[a], lonePairs[a])) lonePairVectors.push({ atom: a, vector });
  }
  const left = projectOut(valenceDensity, lonePairVectors.map((lp) => lp.vector));

  // ── 3. bonds from two-atom blocks; σ is the most s-rich of a multiple bond
  const isS = set.orbitals.map((o) => (o.angular === 's' ? 1 : 0));
  const hybrids: Array<Array<{ bond: number; rank: number; vector: number[] }>> = atoms.map(() => []);
  for (let b = 0; b < bonds.length; b++) {
    const { atom1Index: a1, atom2Index: a2, order } = bonds[b];
    const found = sigmaFirst(topEigenvectors(left, [...onAtom[a1], ...onAtom[a2]], order), isS);
    for (let rank = 0; rank < found.length; rank++) {
      for (const a of [a1, a2]) {
        const part = found[rank].map((x, mu) => (set.orbitals[mu].atomIndex === a ? x : 0));
        const norm = Math.hypot(...part);
        if (norm < 1e-2) return refuse(`the drawn ${name(a1)}–${name(a2)} bond finds almost no density on ${name(a)}`);
        hybrids[a].push({ bond: b, rank, vector: part.map((x) => x / norm) });
      }
    }
  }

  // ── 4. orthogonalize each atom's hybrids, then re-form each bond from its pair
  for (let a = 0; a < atoms.length; a++) {
    if (lonePairs[a] + hybrids[a].length > onAtom[a].length) {
      return refuse(`${name(a)} is drawn with more bonds and lone pairs than it has orbitals — a three-centre bond `
        + '(diborane’s bridges) is beyond a two-centre Lewis structure');
    }
    const orthogonal = symmetricOrthonormalize(hybrids[a].map((h) => h.vector));
    if (!orthogonal) return refuse(`two of ${name(a)}’s bonds point the same way in the density`);
    orthogonal.forEach((vector, k) => { hybrids[a][k].vector = vector; });
  }
  const hybridOf = (a: number, b: number, rank: number) => hybrids[a].find((h) => h.bond === b && h.rank === rank)!.vector;

  interface Built { vector: number[]; character: LocalizedCharacter; atoms: number[]; lewis: boolean; rydberg: boolean }
  const built: Built[] = lonePairVectors.map(({ atom, vector }) => ({
    vector, character: 'lone pair', atoms: [atom], lewis: true, rydberg: false,
  }));
  for (let b = 0; b < bonds.length; b++) {
    const { atom1Index: a1, atom2Index: a2, order } = bonds[b];
    for (let rank = 0; rank < order; rank++) {
      const h1 = hybridOf(a1, b, rank);
      const h2 = hybridOf(a2, b, rank);
      const d11 = quadratic(density, h1, h1);
      const d22 = quadratic(density, h2, h2);
      const d12 = quadratic(density, h1, h2);
      const pair = jacobiSymmetric([[d11, d12], [d12, d22]]);
      const [c1, c2] = [pair.vectors[0][1], pair.vectors[1][1]]; // the larger eigenvalue: the bond
      const pi = rank > 0;
      built.push({
        vector: h1.map((x, mu) => c1 * x + c2 * h2[mu]),
        character: pi ? 'pi' : 'sigma', atoms: [a1, a2], lewis: true, rydberg: false,
      });
      built.push({
        vector: h1.map((x, mu) => c2 * x - c1 * h2[mu]),
        character: pi ? 'pi antibond' : 'sigma antibond', atoms: [a1, a2], lewis: false, rydberg: false,
      });
    }
  }

  // ── 5. each atom's leftover orbitals. As many as its valence shell has room
  //    for are empty valence orbitals, the ones the density has begun to fill
  //    (BF₃'s fluorines give boron's p a quarter of an electron); the rest are
  //    Rydbergs. Each group is then made definite by its Fock block.
  const valenceCount = atoms.map((_, a) => onAtom[a].filter((mu) => set.orbitals[mu].kind === 'valence').length);
  for (let a = 0; a < atoms.length; a++) {
    const taken = [
      ...lonePairVectors.filter((lp) => lp.atom === a).map((lp) => lp.vector),
      ...hybrids[a].map((h) => h.vector),
    ];
    const count = onAtom[a].length - taken.length;
    if (count === 0) continue;
    const spare = topEigenvectors(projectOut(identityOn(n, onAtom[a]), taken), onAtom[a], count);
    const byDensity = diagonalizedIn(spare, density).map((o) => o.vector).reverse(); // the fullest first
    const room = Math.max(0, valenceCount[a] - taken.length);
    const empty = byDensity.slice(0, room);
    const beyond = byDensity.slice(room);
    for (const { vector } of diagonalizedIn(empty, fock)) {
      built.push({ vector, character: 'lone vacancy', atoms: [a], lewis: false, rydberg: false });
    }
    for (const { vector } of diagonalizedIn(beyond, fock)) {
      built.push({ vector, character: 'virtual', atoms: [a], lewis: false, rydberg: true });
    }
  }

  // ── the Fock matrix and the occupancies in the new set
  const energyOf = (u: number[]) => quadratic(fock, u, u);
  const occupancyOf = (u: number[]) => quadratic(density, u, u);
  const listed = built
    .filter((o) => !o.rydberg)
    .map((o) => ({ ...o, energy: energyOf(o.vector), occupancy: occupancyOf(o.vector) }))
    .sort((x, y) => (x.lewis !== y.lewis ? (x.lewis ? -1 : 1) : x.energy - y.energy));
  const couplings = listed.map((u) => listed.map((v) => quadratic(fock, u.vector, v.vector)));
  const donation = listed.map((u, i) => listed.map((v, j) => {
    const [donor, acceptor, coupling] = u.lewis && !v.lewis ? [u, v, couplings[i][j]]
      : !u.lewis && v.lewis ? [v, u, couplings[i][j]] : [null, null, 0];
    if (!donor || !acceptor) return 0;
    const gap = acceptor.energy - donor.energy;
    return gap > 1e-6 ? (donor.occupancy * coupling * coupling) / gap : 0;
  }));
  const lewisElectrons = built.reduce((s, o) => s + (o.lewis ? occupancyOf(o.vector) : 0), 0);

  const orbitals: LocalizedOrbital[] = listed.map((o) => {
    return {
      coefficients: set.inBasis(o.vector),
      energy: o.energy,
      character: o.character,
      occupied: o.lewis,
      populations: set.shares(o.vector).map(({ s, p, d }) => s + p + d),
      atoms: o.atoms,
      occupancy: o.occupancy,
    };
  });
  kindsOfLonePairs(orbitals, listed.map((o) => {
    const { s, p, d } = set.shares(o.vector)[o.atoms[0]];
    return s / (s + p + d);
  }));
  return {
    lewis: {
      orbitals,
      couplings,
      donation,
      lewisShare: (lewisElectrons + cores.reduce((sum, mu) => sum + density[mu][mu], 0)) / (2 * set.occupied),
      rydbergs: built.filter((o) => o.rydberg).length,
    },
  };
}

/** A σ lone pair's s share on its atom, at least; a π one's, at most. On
 *  every atom surveyed (O, S, F, Cl, Br, I; NOTES.md, 2026-12-02) the σ ran
 *  53–95 % s and the π 0–0.5 %, so the gate is wide on both sides. */
const SIGMA_LONE_PAIR_S = 0.25;
const PI_LONE_PAIR_S = 0.05;

/**
 * Name the lone pairs of each atom that has more than one: the s-rich one
 * σ, the pure-p ones π, and a second π (a halogen's) π′, the higher in
 * energy — the two are equivalent by symmetry in CH₃Br, and differ only by
 * a plane in bromoethane, so a prime, not a name. Only when the split is
 * clean: exactly one σ and the rest π. Otherwise they stay plain lone pairs.
 * `sShares` is each orbital's s share on its first atom.
 */
function kindsOfLonePairs(orbitals: LocalizedOrbital[], sShares: number[]): void {
  const byAtom = new Map<number, LocalizedOrbital[]>();
  for (const orbital of orbitals) {
    if (orbital.character !== 'lone pair') continue;
    byAtom.set(orbital.atoms[0], [...(byAtom.get(orbital.atoms[0]) ?? []), orbital]);
  }
  for (const pairs of byAtom.values()) {
    if (pairs.length < 2) continue;
    const sShare = (orbital: LocalizedOrbital) => sShares[orbitals.indexOf(orbital)];
    const sigma = pairs.filter((orbital) => sShare(orbital) >= SIGMA_LONE_PAIR_S);
    const pi = pairs.filter((orbital) => sShare(orbital) <= PI_LONE_PAIR_S).sort((a, b) => a.energy - b.energy);
    if (sigma.length !== 1 || sigma.length + pi.length !== pairs.length) continue;
    sigma[0].lonePairKind = 'σ';
    pi.forEach((orbital, i) => { orbital.lonePairKind = i === 0 ? 'π' : 'π′'; });
  }
}

/** One donation: a filled Lewis orbital into an empty one, E(2) in eV. */
export interface Donation {
  donor: number;
  acceptor: number;
  e2: number;
}

/**
 * Every donation at or above `minimum` (eV), strongest first — NBO's E(2)
 * table, the molecule-wide answer to "which delocalization matters here?".
 * Indices are into `orbitals`. Degenerate partners (benzene's six π → π*)
 * are each listed: they are separate interactions of equal size.
 */
export function rankDonations(orbitals: LocalizedOrbital[], donation: number[][], minimum: number): Donation[] {
  const found: Donation[] = [];
  orbitals.forEach((donor, i) => {
    if (!donor.occupied) return;
    orbitals.forEach((acceptor, j) => {
      if (!acceptor.occupied && donation[i][j] >= minimum) found.push({ donor: i, acceptor: j, e2: donation[i][j] });
    });
  });
  return found.sort((a, b) => b.e2 - a.e2);
}

/** S^1/2 and S^-1/2 of the overlap matrix. */
function squareRoots(S: number[][]): { half: number[][]; inverseHalf: number[][] } {
  const { values, vectors } = jacobiSymmetric(S);
  const n = S.length;
  const build = (f: (x: number) => number) => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => {
    let sum = 0;
    for (let k = 0; k < n; k++) sum += vectors[i][k] * f(values[k]) * vectors[j][k];
    return sum;
  }));
  return { half: build(Math.sqrt), inverseHalf: build((x) => 1 / Math.sqrt(x)) };
}

/** The `count` eigenvectors of M's block on `indices` with the largest
 *  eigenvalues, largest first, as full-length vectors. */
function topEigenvectors(M: number[][], indices: number[], count: number): number[][] {
  if (count === 0) return [];
  const block = indices.map((i) => indices.map((j) => M[i][j]));
  const { vectors } = jacobiSymmetric(block);
  const found: number[][] = [];
  for (let k = indices.length - 1; k >= indices.length - count; k--) {
    const vector = new Array<number>(M.length).fill(0);
    indices.forEach((i, m) => { vector[i] = vectors[m][k]; });
    found.push(vector);
  }
  return found;
}

/** A few orthonormal orbitals recombined to diagonalize M among themselves,
 *  each with its eigenvalue, ascending. */
function diagonalizedIn(orbitals: number[][], M: number[][]): Array<{ value: number; vector: number[] }> {
  if (orbitals.length === 0) return [];
  const { values, vectors } = jacobiSymmetric(orbitals.map((u) => orbitals.map((v) => quadratic(M, u, v))));
  return values.map((value, k) => ({
    value,
    vector: orbitals[0].map((_, mu) => orbitals.reduce((sum, u, m) => sum + vectors[m][k] * u[mu], 0)),
  }));
}

/** A multiple bond's orbitals rotated so the first is the most s-rich, the σ;
 *  the rest, with no s, are the π. A single bond is returned as it is. */
function sigmaFirst(found: number[][], isS: number[]): number[][] {
  if (found.length < 2) return found;
  const sWeight = found.map((u) => found.map((v) => u.reduce((s, x, mu) => s + isS[mu] * x * v[mu], 0)));
  const { vectors } = jacobiSymmetric(sWeight);
  const k = found.length;
  return Array.from({ length: k }, (_, r) => {
    const column = k - 1 - r; // descending s weight
    return found[0].map((_, mu) => found.reduce((s, u, m) => s + vectors[m][column] * u[mu], 0));
  });
}

/** (1 − P) M (1 − P), P the projector on the given orthonormal vectors. */
function projectOut(M: number[][], vectors: number[][]): number[][] {
  if (vectors.length === 0) return M;
  const n = M.length;
  const Q = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) =>
    (i === j ? 1 : 0) - vectors.reduce((s, v) => s + v[i] * v[j], 0)));
  return multiply(Q, multiply(M, Q));
}

/** Symmetric (Löwdin) orthonormalization of a few vectors, or null when two
 *  are nearly the same. */
function symmetricOrthonormalize(vectors: number[][]): number[][] | null {
  if (vectors.length === 0) return [];
  const G = vectors.map((u) => vectors.map((v) => u.reduce((s, x, mu) => s + x * v[mu], 0)));
  const { values, vectors: E } = jacobiSymmetric(G);
  if (values[0] < 1e-6) return null;
  const k = vectors.length;
  const inverseHalf = Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) =>
    values.reduce((s, value, m) => s + E[i][m] * E[j][m] / Math.sqrt(value), 0)));
  return Array.from({ length: k }, (_, j) => vectors[0].map((_, mu) => vectors.reduce((s, v, i) => s + v[mu] * inverseHalf[i][j], 0)));
}

function zeros(n: number): number[][] {
  return Array.from({ length: n }, () => new Array<number>(n).fill(0));
}

/** The identity on the given indices, zero elsewhere. */
function identityOn(n: number, indices: number[]): number[][] {
  const M = zeros(n);
  for (const i of indices) M[i][i] = 1;
  return M;
}
