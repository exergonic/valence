/**
 * A calculation's canonical orbitals as the Delocalized view lists them: one
 * ladder for a closed shell, an α and a β one for an open shell. GFN2-xTB's is
 * built in gfn2-xtb/orbital-ladder.ts; here, Hartree–Fock's and ωB97X-D's.
 *
 * Theirs come in def2-SVP, with several functions to a shell, a core, and the
 * molecule's own axes. They are turned to the principal axes, the frame of the
 * other methods' orbitals, so that "pz" and the symmetry labels mean one thing
 * in all of them, and degenerate partners are taken as the same textbook
 * mixtures. What an orbital is made of is said in natural atomic orbitals, one
 * 2s and three 2p to a carbon, where the density has them.
 */
import type { Molecule } from '../mol-parser';
import { isDBlock, isLanthanide, period } from './elements';
import { alignToPrincipalAxes } from './extended-huckel/align-principal-axes';
import type { BasisFunction, DFunction } from './extended-huckel/assign-basis';
import { canonicalizeDegenerateSets } from './extended-huckel/canonicalize-degenerate';
import { labelIrreps, mendDegenerateSets } from './extended-huckel/irrep-labels';
import { replacedShells, type NaturalBasis, type ShellFunction } from './localized-orbitals/natural-atomic-orbitals';
import { turnedShell } from './real-harmonics';

/** One spin channel's orbitals, lowest first. */
export interface OrbitalLadder {
  basis: BasisFunction[];
  overlap: number[][];
  /** eV */
  energies: number[];
  /** [orbital][basis function], symmetry-adapted within each degenerate set. */
  coefficients: number[][];
  /** 0–2 for a closed shell, 0–1 for one spin channel of an open shell. */
  occupations: number[];
  /** How much of each orbital is on each atom, [orbital][atom]. */
  atomShares: number[][];
  labels: (string | null)[];
  /** Which channel, for an open shell. */
  spin: 'alpha' | 'beta' | null;
  /** An orbital in the functions the engine draws it from. */
  drawn(index: number): number[];
  /** An orbital in the functions to describe it by; a null overlap is an
   *  orthonormal set. */
  described(index: number): { basis: BasisFunction[]; overlap: number[][] | null; coefficients: number[] };
}

export interface OrbitalLadders { alpha: OrbitalLadder; beta: OrbitalLadder | null }

/** One spin's orbitals as the engine gives them, every one, lowest first. */
export interface SpinOrbitals {
  energies: number[];
  /** [orbital][basis function] */
  coefficients: number[][];
  occupied: number;
}

/** A Hartree–Fock or ωB97X-D run's orbitals, in its def2-SVP functions. An
 *  open shell's α is the spin with more electrons. */
export interface CanonicalOrbitals {
  basis: ShellFunction[];
  overlap: number[][];
  alpha: SpinOrbitals;
  beta: SpinOrbitals | null;
}

/** An orbital this far down is an atom's core (eV): below neon's 2s, above a
 *  second-row atom's 2p. The list folds these. */
export const CORE_BELOW_EV = -55;

/**
 * How many empty levels the atoms' valence shells have room for: the σ* and π*
 * a chemist looks for, and the ones a minimal basis would give. def2-SVP has
 * several times as many, which the list folds. One at the least, the LUMO.
 */
export function valenceEmpties(molecule: Molecule, energies: number[], occupied: number): number {
  const room = molecule.atoms.reduce((sum, { element }) =>
    sum + (period(element) === 1 ? 1 : isDBlock(element) || isLanthanide(element) ? 9 : 4), 0);
  const filled = energies.slice(0, occupied).filter((e) => e >= CORE_BELOW_EV).length;
  return Math.max(1, room - filled);
}

const AXES: [number, number, number][] = [[0, 1, 0], [0, 0, 1], [1, 0, 0]];
const P_NAME = ['y', 'z', 'x'];
const D_NAME: DFunction[] = ['xy', 'yz', 'z2', 'xz', 'x2-y2'];

export function def2Ladders(molecule: Molecule, orbitals: CanonicalOrbitals, natural: NaturalBasis | null): OrbitalLadders {
  const { axes, atoms } = alignToPrincipalAxes(molecule);
  const n = orbitals.basis.length;

  // Each shell's functions along the principal axes, and the turn that takes
  // the engine's into them. Shells are numbered as programs do: a carbon's
  // three s are 1s 2s 3s, its two p 2p 3p.
  const basis: BasisFunction[] = [];
  const turns: { start: number; turn: number[][] }[] = [];
  const turnOf = [0, 1, 2, 3].map((l) => turnedShell(l, axes));
  const shellsSoFar = new Map<string, number>();
  for (let start = 0; start < n;) {
    const { atomIndex, l } = orbitals.basis[start];
    const element = molecule.atoms[atomIndex].element;
    const before = shellsSoFar.get(`${atomIndex} ${l}`) ?? 0;
    shellsSoFar.set(`${atomIndex} ${l}`, before + 1);
    const number = l + 1 + (replacedShells(element)[l] ?? 0) + before;
    for (let m = 0; m <= 2 * l; m++) {
      const suffix = l === 1 ? P_NAME[m] : l === 2 ? D_NAME[m] : '';
      basis.push({
        atomIndex,
        angular: (['s', 'p', 'd', 'f'] as const)[l],
        axis: l === 1 ? AXES[m] : [0, 0, 0],
        ...(l === 2 ? { d: D_NAME[m] } : {}),
        ...(l === 3 ? { f: m } : {}),
        n: number,
        zeta: 0,
        hii: 0,
        label: `${element}(${atomIndex + 1}) ${number}${'spdf'[l]}${suffix}`,
      });
    }
    turns.push({ start, turn: turnOf[l] });
    start += 2 * l + 1;
  }
  /** A vector over the basis, into the principal axes or back. */
  const turned = (v: number[], back = false): number[] => {
    const out = new Array<number>(n).fill(0);
    for (const { start, turn } of turns) {
      for (let i = 0; i < turn.length; i++) {
        for (let j = 0; j < turn.length; j++) out[start + i] += (back ? turn[j][i] : turn[i][j]) * v[start + j];
      }
    }
    return out;
  };
  // T S Tᵀ: the rows, then the columns
  const rows = orbitals.overlap.map((row) => turned(row));
  const overlap = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let j = 0; j < n; j++) turned(rows.map((row) => row[j])).forEach((s, i) => { overlap[i][j] = s; });

  // ⟨natural orbital|S, for the coefficients of an orbital in them
  const naturalRows = natural && natural.natural.map((c) => orbitals.overlap.map((row) => row.reduce((sum, s, k) => sum + s * c[k], 0)));

  const build = (channel: SpinOrbitals, spin: OrbitalLadder['spin']): OrbitalLadder => {
    const inFrame = channel.coefficients.map((c) => turned(c));
    const { order, energies } = mendDegenerateSets(molecule, basis, inFrame, channel.energies, overlap, channel.occupied);
    const coefficients = canonicalizeDegenerateSets(basis, order.map((mo) => inFrame[mo]), energies, atoms);
    const drawn = (index: number) => turned(coefficients[index], true);
    return {
      basis,
      overlap,
      energies,
      coefficients,
      occupations: energies.map((_, k) => (k < channel.occupied ? (spin ? 1 : 2) : 0)),
      // where to look for it when it is drawn: Mulliken's shares go negative in
      // a basis with diffuse functions, the squares do not
      atomShares: coefficients.map((c) => {
        const share = new Array<number>(molecule.atoms.length).fill(0);
        const total = c.reduce((sum, x) => sum + x * x, 0);
        c.forEach((x, mu) => { share[basis[mu].atomIndex] += (x * x) / total; });
        return share;
      }),
      labels: labelIrreps(molecule, basis, coefficients, energies, overlap),
      spin,
      drawn,
      described: (index) => {
        if (!natural || !naturalRows) return { basis, overlap, coefficients: coefficients[index] };
        const c = drawn(index);
        return { basis: natural.basis, overlap: null, coefficients: naturalRows.map((row) => row.reduce((sum, s, k) => sum + s * c[k], 0)) };
      },
    };
  };
  return {
    alpha: build(orbitals.alpha, orbitals.beta ? 'alpha' : null),
    beta: orbitals.beta && build(orbitals.beta, 'beta'),
  };
}
