/**
 * The MO panel, in two views of the same calculation. **Delocalized** lists the
 * canonical orbitals of the method the views share — GFN2-xTB's by default,
 * Hartree–Fock's or ωB97X-D's — or extended Hückel's, which only it has: one
 * row per level, ascending, lowest at the bottom, and clicking a row draws
 * that MO over the molecule. **Localized** lists the Pipek–Mezey orbitals —
 * GFN2-xTB's, Hartree–Fock's or ωB97X-D's when the reader chooses that method
 * (def2-panel.ts runs it), or extended Hückel's when GFN2 has none to give — also ascending
 * by ⟨φ|H|φ⟩. Both are rows of the same kind, because they describe the same
 * electrons.
 *
 * The delocalized rows are RANKED, not placed by energy: true spacing is
 * didactic but squashes a dense virtual block into a single line, and a line is
 * a poor click target. Each row carries its energy and irrep instead, with the
 * members of a degenerate set adjacent.
 *
 * The rows only ever show what the calculation produced, and the note says
 * which calculation that was. An element a calculation cannot treat gets a
 * note instead of a list. GFN2-xTB treats an open shell, one spin channel at a
 * time. Extended Hückel as built here has no spin, so an open shell gets its
 * levels — they are real — with no occupancy and a note saying why: its
 * filling, `closedShellOccupations`, refuses an odd electron count and a
 * degenerate set the count would only partly fill (O₂'s π* pair). The levels
 * are real; the filling would be a lie.
 */
import type { Method, SceneContext } from '../render';
import { activeIsoValue, setActiveIsoValue, ladderOnScreen, methodOnScreen, gfn2PropertiesOnScreen, def2OnScreen, orbitalsRefusal, localizedOnScreen, singlePointPending, type LocalizedList } from '../render';
import type { BasisFunction } from '../chem/extended-huckel/assign-basis';
import { CORE_BELOW_EV, valenceEmpties } from '../chem/canonical-orbitals';
import { canHavePi, piCharacter } from '../chem/sigma-pi';
import { MO_SURFACE_ISOVALUES, MO_SURFACE_PERCENTILES } from '../chem/extended-huckel/mo-surface';
import { shellPopulations } from '../chem/localized-orbitals/mulliken-populations';
import type { Molecule } from '../mol-parser';
import { closedShellOccupations } from '../chem/extended-huckel/solve';
import { CANONICAL_TOLERANCE_EV, DEGENERATE_TOLERANCE_EV } from '../chem/extended-huckel/canonicalize-degenerate';
import { labelIrreps } from '../chem/extended-huckel/irrep-labels';
import { MO_PHASE_PAIRS, MO_SIGNIFICANT } from '../render/mo-lobes';
import type { LocalizedCharacter, LocalizedOrbital } from '../chem/localized-orbitals/order-localized';
import { SP_ONLY_METALS } from '../chem/extended-huckel/parameters';
import { spinName } from '../chem/elements';
import { ENERGY_UNIT, formatEnergy } from './units';
import {
  BY_E2, E2_SHOWN_EV, donationRows, donationsText, orderDonations, type DonationColumn, type DonationOrder,
} from './donation-table';
import { computeFormula } from '../geometry/resolve3d';
import { GFN2_NOTE } from '../geometry/gfn2-refine';
import { DEF2_METHOD, WB97XD_LINK } from '../geometry/def2-single-point';
import { writeNote, writeViewNotes, type ViewNotes } from './info-note';

const PIPEK_MEZEY_LINK = {
  label: 'Pipek & Mezey, J. Chem. Phys. 1989',
  href: 'https://pubs.aip.org/aip/jcp/article-abstract/90/9/4916/791853/A-fast-intrinsic-localization-procedure-applicable',
};

/** The calculation a localized list came from, as the app names it. */
const SOURCE_NAME: Record<LocalizedList['source'], string> = {
  gfn2: 'GFN2-xTB', hf: DEF2_METHOD.hf.name, wb97xd: DEF2_METHOD.wb97xd.name, eh: 'extended Hückel',
};
/** What kind of method it is. */
const SOURCE_KIND: Record<LocalizedList['source'], string> = {
  gfn2: 'semiempirical, self-consistent', hf: 'ab initio', wb97xd: 'density functional theory', eh: 'semiempirical',
};
/** Whether a list is Hartree–Fock's or ωB97X-D's, at def2-SVP. */
const fromDef2 = (list: LocalizedList) => list.source === 'hf' || list.source === 'wb97xd';

/** What the def2-SVP methods' lists are written in, for either list's fine print. */
const NATURAL_ORBITALS = 'def2-SVP has several functions to a shell, so the orbitals are written in NBO’s natural atomic '
  + 'orbitals: one 2s and three 2p to a carbon, as the density fills them.';

/** The Pipek–Mezey list's fine print, naming the calculation it localized. */
function pipekMezeyNotes(list: LocalizedList): ViewNotes {
  const source = fromDef2(list) ? `${SOURCE_NAME[list.source]} orbitals (${SOURCE_KIND[list.source]}), the core left out` : list.source === 'gfn2'
    ? `GFN2-xTB orbitals (semiempirical, self-consistent)${list.spin ? `, the ${list.spin === 'alpha' ? 'α' : 'β'} spin channel: one electron per orbital` : ''}`
    : 'extended-Hückel orbitals (semiempirical): GFN2-xTB had none to give for this structure';
  return {
    reading: [
      'An energy ladder, lowest at the bottom. A localized orbital is not an eigenstate, so its energy is '
        + `${list.source === 'eh' ? '⟨φ|H|φ⟩' : '⟨φ|F|φ⟩'}: the average of the delocalized energies it is built from. The filled ones `
        + 'add up to the delocalized ones, but none is an ionization energy; Koopmans’ theorem speaks of the '
        + 'delocalized orbitals.',
      'With an orbital drawn, a tick marks the ones it mixes with, brighter for stronger; hover one for the '
        + 'coupling ⟨φᵢ|F|φⱼ⟩. These couplings turn the localized orbitals back into the delocalized ones.',
      'There is no “Donations” table here because nothing is left to donate. These orbitals are the filled ones '
        + 'rearranged among themselves, so filled mixes only with filled, and empty with empty: a lone pair’s donation '
        + 'into a σ* is already in the lone pair’s own tail. “Lewis structure” cuts the tails off and lists what '
        + 'they held as donations, E(2).',
    ],
    computed: [
      `Pipek–Mezey localization of the ${source}: the delocalized orbitals rearranged into bonds and lone pairs, `
        + 'filled and empty alike.',
      ...(fromDef2(list) ? [NATURAL_ORBITALS] : []),
      'The empty ones are the σ*, π* and empty p a Lewis structure has room for, built from intrinsic atomic '
        + 'orbitals as avo_ibo builds them, without the polarization d a heavier atom’s basis adds.',
    ],
    link: PIPEK_MEZEY_LINK,
  };
}

const NBO_LINK = {
  label: 'Reed, Curtiss & Weinhold, Chem. Rev. 1988',
  href: 'https://doi.org/10.1021/cr00088a005',
};

/** The Lewis-structure list's fine print: how to read the anchor and E(2),
 *  including what E(2) cannot be trusted for, and how the orbitals were made. */
function lewisNotes(list: LocalizedList): ViewNotes {
  const def2 = fromDef2(list);
  const share = ((list.lewisShare ?? 0) * 100).toFixed(1);
  return {
    reading: [
      'The first orbital you draw is the anchor (outlined). The empty orbitals it donates into show E(2), '
        + 'underlined by their share of the strongest; an empty anchor shows its donors instead.',
      'Draw more beside it and the numbers stay with the anchor; take it away and the next one drawn takes over. '
        + 'A tick marks two orbitals of one section that mix.',
      '“Donations” above lists every donation in the molecule, strongest first; an entry draws its pair, and the '
        + 'list marks that donation alone. Click an orbital in the list for the rest of the anchor’s.',
      'Its column heads sort it. Click an atom in the picture for every donation it takes part in, on the donor, '
        + 'the acceptor or both — down to 0.05 kcal/mol, the weak ones faint, so two conformers compare row for '
        + 'row; shift-click a second atom for the donations involving both. Copy gives the rows shown, with the gap '
        + 'E(j) − E(i), the coupling F(i,j) and the donor’s occupancy q, so each E(2) = q·F²/ΔE can be checked.',
      (def2
        ? 'Compare E(2) values within one method: Hartree–Fock’s and ωB97X-D’s are on the scale NBO reports, and run '
          + 'higher than GFN2-xTB’s, about double for hyperconjugation. The two come out close: ωB97X-D’s smaller gaps '
          + 'come with smaller couplings, and what grows is the charge that moves, in the occupancies. The estimate '
          + 'overstates strong resonance.'
        : 'Compare E(2) values with each other, not with NBO’s: the estimate overstates strong resonance, and '
          + 'GFN2-xTB’s hyperconjugation runs at about half of Hartree–Fock’s. For NBO’s scale, choose HF or ωB97X-D.')
        + ' To see another resonance structure, draw it.',
    ],
    computed: [
      'The Lewis structure you drew, made into orbitals the NBO way from the '
        + `${SOURCE_NAME[list.source]} density (${SOURCE_KIND[list.source]}): each `
        + 'lone pair from its own atom, each bond from its two, each antibond its bond’s out-of-phase partner.',
      ...(def2 ? [NATURAL_ORBITALS] : []),
      `Without their tails they hold ${share}% of the electrons. The rest is delocalization, which E(2) accounts `
        + 'for: the second-order stabilization q·F²/Δε of each donation.'
        + (list.rydbergs > 0
          ? ` ${list.rydbergs} Rydberg-like orbitals, beyond the atoms’ valence shells (${def2 ? 'a second 2p, d' : 'd, and an alkali metal’s p'}), `
            + 'complete the set but are not listed.'
          : ''),
    ],
    link: NBO_LINK,
  };
}

/** The orbitals' phase colours: said in each orbital view's reading fold. */
const PHASES = 'Blue and orange are the orbital’s two phases.';

/** How the σ and π buttons sort a ladder. */
const SIGMA_PI = 'The σ and π buttons narrow the list. In a flat molecule the two are exact: a π changes sign through the plane. '
  + 'In any other, canonical orbitals can be part of each, so the π list says how much: the share of the p orbitals that '
  + 'stand at right angles to their atoms’ bonds.';

const GFN2_ORBITAL_NOTES: ViewNotes = {
  reading: [
    PHASES,
    'Read the order and the gaps, not the absolute energies: GFN2-xTB’s empty orbitals sit low (formaldehyde’s '
      + 'LUMO near −8 eV). Where it and extended Hückel disagree on the order, trust GFN2-xTB’s.',
    SIGMA_PI,
    'The Localized view localizes these orbitals.',
  ],
  computed: [
    'GFN2-xTB (semiempirical): one self-consistent single point at this geometry. Each electron feels the others’ '
      + 'charge, which extended Hückel’s fixed parameters leave out. One parameter set covers every element through '
      + 'radon.',
  ],
  link: GFN2_NOTE.link,
};

/** What the two def2-SVP ladders share. */
const DEF2_LADDER = 'def2-SVP has more functions than the atoms have valence orbitals, so most of the empty levels are '
  + 'not the σ* and π* of the textbook; “more above” holds those past the valence shells’ room. The core is folded below. '
  + 'The numbers count every orbital, as other programs do.';

const LADDER_NOTES: Record<Method, ViewNotes> = {
  gfn2: GFN2_ORBITAL_NOTES,
  hf: {
    reading: [
      PHASES,
      'Take a filled orbital’s energy with its sign changed and you have an estimate of what it costs to remove an '
        + 'electron from it (Koopmans’ theorem). The empty ones are another matter: an electron put there would feel '
        + 'all the others, so they sit high, most of them above zero, and the HOMO–LUMO gap is far too wide to be '
        + 'read as an excitation.',
      DEF2_LADDER,
      SIGMA_PI,
    ],
    computed: [
      'Hartree–Fock/def2-SVP (ab initio): one self-consistent single point at this geometry. Each electron feels the '
        + 'average of the others, exactly for exchange and with no correlation.',
    ],
  },
  wb97xd: {
    reading: [
      PHASES,
      'These are the orbitals of a density functional: they give the electron density, and the HOMO’s energy with its '
        + 'sign changed estimates the ionization energy. Exact exchange at long range keeps the empty ones high, '
        + 'though lower than Hartree–Fock’s, so the HOMO–LUMO gap is still much wider than an excitation.',
      DEF2_LADDER,
      SIGMA_PI,
    ],
    computed: [
      'ωB97X-D/def2-SVP (density functional theory): one self-consistent single point at this geometry. Its exchange '
        + 'is part Hartree–Fock’s, all of it at long range, and it has the electron correlation Hartree–Fock leaves out.',
    ],
    link: WB97XD_LINK,
  },
};

const EH_ORBITAL_NOTES: ViewNotes = {
  reading: [
    PHASES,
    'The textbook orbital picture: fixed atomic parameters, no self-consistency. Where it and GFN2-xTB disagree on '
      + 'the order, trust GFN2-xTB’s.',
    SIGMA_PI,
  ],
  computed: [
    'Extended Hückel (semiempirical): Alvarez’s parameters, ICON8’s for Si–Cl (s, p and d), Wolfsberg–Helmholz '
      + 'K = 1.75, no self-consistency.',
  ],
};

/** What the lists can be narrowed to. A localized orbital is one kind or
 *  another; a canonical one is σ or π, or part of each (chem/sigma-pi.ts), and
 *  has no lone pairs. */
type OrbitalType = 'all' | 'sigma' | 'pi' | 'lone-pair';

/** The π list takes an orbital with this share of π, its percentage beside it,
 *  and the σ list one that is mostly σ: an orbital between is in both. */
const PI_FROM = 0.2;
const SIGMA_BELOW = 0.5;

const TYPE_OF: Partial<Record<LocalizedCharacter, OrbitalType>> = {
  sigma: 'sigma', 'sigma antibond': 'sigma', antibond: 'sigma',
  pi: 'pi', 'pi antibond': 'pi',
  'lone pair': 'lone-pair', 'lone pair s': 'lone-pair',
};

/** One delocalized ladder, from whichever calculation the method row picks:
 *  the rows, the readout and the composition line read only this. */
interface Ladder {
  /** What the list was framed on — a new one re-centres on the frontier. */
  identity: unknown;
  energies: number[];
  occupations: number[] | null;
  labels: (string | null)[];
  /** How much of a π each orbital is (chem/sigma-pi.ts); null where none is. */
  piCharacter: () => { exact: boolean; shares: number[] } | null;
  /** What an orbital is made of, in a line. */
  composition: (index: number) => string;
  /** How many of the empty levels to list before the reader asks for more. */
  emptiesShown: number;
  /** Says in the note what is particular to this ladder (an open shell, a
   *  metal without d), when nothing more pressing is said. */
  notes: () => void;
  /** How to read the ladder and how it was computed, for the folds. */
  folds: ViewNotes;
}

/** How each localized-orbital class reads in the list — avo_ibo's own tokens,
 *  so our rows can be read beside an ibos.txt. */
const CHARACTER_LABEL: Record<LocalizedCharacter, string> = {
  'lone pair': 'LP',
  'lone pair s': 'LP-s',
  sigma: 'σ',
  pi: 'π',
  delta: 'δ',
  'three-centre': '2e3c',
  delocalized: 'Deloc',
  'sigma antibond': 'σ*',
  'pi antibond': 'π*',
  'delta antibond': 'δ*',
  antibond: 'anti*',
  virtual: 'virt',
  // NBO's lone vacancy: LV since NBO 6 (NBO 3.1 and 5 printed LP*, which reads
  // as a lone-pair antibond to anyone who has not met it — asked 2026-10-21)
  'lone vacancy': 'LV',
};
/** How many coefficients the composition line lists. */
const TOP_CONTRIBUTORS = 6;

/** The weakest ⟨φᵢ|F|φⱼ⟩ the localized list ticks, eV (2.3 kcal/mol). The
 *  couplings that matter run 0.5–4.6 eV (water's two O–H bonds 0.68,
 *  formaldehyde's n with a C–H bond 1.51, PCl₅'s lone pair with its own
 *  P–Cl bond 4.57); under a tenth of an eV is a ripple. */
const COUPLING_SHOWN_EV = 0.1;

/** What the anchor gives (a filled orbital) or takes (an empty one), for the
 *  readout: its partners above the threshold, strongest first, the first four
 *  named, and their total. Empty for a list without donations (Pipek–Mezey). */
function donationSummary(shown: LocalizedList, anchor: number, name: (index: number) => string): string {
  if (!shown.donation) return '';
  const verb = shown.orbitals![anchor].occupied ? 'donates into' : 'receives from';
  const partners = shown.donation[anchor]
    .map((e2, index) => ({ index, e2 }))
    .filter((partner) => partner.e2 >= E2_SHOWN_EV)
    .sort((a, b) => b.e2 - a.e2);
  if (partners.length === 0) return ` · ${verb} nothing above 0.5 ${ENERGY_UNIT}`;
  const total = partners.reduce((sum, partner) => sum + partner.e2, 0);
  const named = partners.slice(0, 4).map((partner) => `${name(partner.index)} ${formatEnergy(partner.e2)}`).join(', ');
  return ` · ${verb} ${named}${partners.length > 4 ? `, +${partners.length - 4} more` : ''}`
    + ` (total ${formatEnergy(total)} ${ENERGY_UNIT})`;
}

/** What two drawn orbitals have between them, for the readout. Two of one
 *  section mix by ⟨φᵢ|F|φⱼ⟩. A filled and an empty one: in the Lewis list,
 *  the donation's E(2); in Pipek–Mezey's, nothing, and the readout says why
 *  rather than printing a zero (fock-couplings.ts). */
function pairReadout(shown: LocalizedList, i: number, j: number): string {
  const orbitals = shown.orbitals!;
  if (orbitals[i].occupied !== orbitals[j].occupied) {
    return shown.donation
      ? ` · E(2) ${formatEnergy(shown.donation[i][j])} ${ENERGY_UNIT}`
      : ' · a filled and an empty orbital: no coupling';
  }
  return shown.couplings ? ` · coupling ${formatEnergy(Math.abs(shown.couplings[i][j]))} ${ENERGY_UNIT}` : '';
}

/** A section header of either list. It names the unit once, above the energy
 *  column, so the rows can carry bare numbers — a unit on every row left no
 *  room for the coupling. */
function sectionHeader(label: string, detail = ''): string {
  return `<div class="orb-group"><span><b>${label}</b>${detail ? ` ${detail}` : ''}</span>`
    + `<span class="orb-unit">${ENERGY_UNIT}</span></div>`;
}

/**
 * Split an ascending run of orbitals into degenerate sets: each set is the
 * orbitals within DEGENERATE_TOLERANCE_EV of its first. Both lists group by
 * this — the Delocalized ladder's symmetry-degenerate MOs and the localized
 * list's equivalent bonds and lone pairs — and draw a set's rail from it. The
 * tolerance (5 meV) is avo_ibo's 2×10⁻⁴ Ha, so the two programs agree on what
 * counts as one set.
 */
function degenerateRuns<T>(ascending: T[], energy: (item: T) => number): T[][] {
  const runs: T[][] = [];
  for (const item of ascending) {
    const last = runs[runs.length - 1];
    if (last && Math.abs(energy(last[0]) - energy(item)) < DEGENERATE_TOLERANCE_EV) last.push(item);
    else runs.push([item]);
  }
  return runs;
}

/** What the rest of the UI may ask of the MO panel (the model views, which
 *  own the inspector it sits in). */
export interface MoPanel {
  /** Whether an orbital view is the one on screen. Off stage the list is not
   *  drawn — a ladder of 30 levels per molecule is work nobody would see. */
  setOnStage(onStage: boolean): void;
  setView(view: 'delocalized' | 'localized'): void;
  clearSelections(): void;
  selectHomo(): void;
  /** Draw what the reader last picked in the view on stage, if it is still
   *  there; otherwise its HOMO. */
  selectRemembered(): void;
  /** An atom clicked in the picture (with shift, `addTo`): narrows the
   *  Donations table. False when no table is on screen to narrow. */
  chooseAtom(atom: number, addTo: boolean): boolean;
}

export function setupMoPanel(ctx: SceneContext): MoPanel {
  const panel = document.getElementById('mo-panel')!;
  const list = document.getElementById('mo-list')!;
  const readout = document.getElementById('mo-readout')!;
  const composition = document.getElementById('mo-composition')!;
  const note = document.getElementById('mo-note')!;
  const e2Panel = document.getElementById('mo-e2');
  // Closed until asked for: at first sight the view is the Lewis structure's
  // orbitals, and the anchor's own donations already show E(2) beside them.
  // The open/closed state outlives the redraws that rebuild the table, and
  // so does its scroll: an entry clicked far down the list stays in sight
  // (reported 2026-12-02: it jumped back to the top on every click).
  let e2Open = false;
  let e2Scroll: { table: LocalizedList; top: number } | null = null;
  // The donation a table entry drew, while it is still what is drawn. The
  // list then marks that donation alone, not the rest of its donor's: drawn
  // as the anchor, the donor brought its other donations and its couplings
  // along, and they read as the pair's own (reported 2026-12-02 on
  // cyclohexanethiol: the S lone pair's σ* and that σ*'s own donors looked
  // like the thiol's). A change made in the list hands the cues back to the
  // anchor.
  let tablePair: [number, number] | null = null;
  // The table's order, and the atoms it is narrowed to: a click on an atom
  // in the picture, a shift-click for a second (2026-12-02). The atoms are
  // kept by number for the drawing, so a chair flipped or a bond turned
  // keeps the same atoms' donations in view, to compare.
  let e2Order: DonationOrder = BY_E2;
  let e2Atoms: { drawing: string; atoms: number[] } | null = null;
  const clear = document.getElementById('ctrl-mo-clear') as HTMLButtonElement | null;
  // The note under the list says what is particular to what is on screen now
  // (still computing, a refusal, an open shell, a degenerate set); how to
  // read the list and how it was made wait in the two folds beneath it.
  const readingFold = document.getElementById('mo-reading') as HTMLDetailsElement;
  const computedFold = document.getElementById('mo-computed') as HTMLDetailsElement;
  const showFolds = (notes: ViewNotes | null) => writeViewNotes(readingFold, computedFold, notes);

  // The reader's last pick in each orbital view, kept while they look at
  // another view: finding a donor and its acceptor again is tedious. It is
  // kept by what the orbitals are, not where they sit, because a new
  // structure of the same drawing (a bond turned, a chair flipped, a run
  // optimised further) builds a new list, in which a localized orbital's
  // place can change but its name, "C1-Br2 σ*", does not. A ladder level
  // keeps its distance from the HOMO, which means the same in every method's
  // ladder where its number does not (Hartree–Fock's counts the core). A new
  // drawing starts again from the HOMO.
  let rememberedLocalized: {
    drawing: string; method: LocalizedList['method']; spin: LocalizedList['spin']; names: string[];
  } | null = null;
  let rememberedLevel: {
    drawing: string; spin: 'alpha' | 'beta'; fromHomo: number;
  } | null = null;

  /** The levels of the ladder the view shows, and how they are filled (null
   *  where the filling is not settled); null without a ladder. */
  function levelsOnScreen(): { energies: number[]; occupations: number[] | null } | null {
    if (ctx.display.ladderFrom === 'method') return ladderOnScreen(ctx);
    return ctx.ehResult && { energies: ctx.ehResult.energies, occupations: ehOccupations() };
  }
  /** The highest filled level of that ladder, or null. */
  function homoIndex(): number | null {
    const filled = levelsOnScreen()?.occupations?.filter((o) => o > 0).length ?? 0;
    return filled > 0 ? filled - 1 : null;
  }
  /** Whether the ladder waits on its calculation: running, or on the button. */
  function ladderPending(): boolean {
    if (ctx.display.ladderFrom === 'eh') return false;
    const method = methodOnScreen(ctx);
    return method === 'gfn2' ? singlePointPending(ctx) : def2OnScreen(ctx, method) === null;
  }

  /** Note what the reader has drawn in the view on stage; called wherever
   *  they change it, and only there. */
  const rememberPick = () => {
    const molecule = ctx.currentMolecule;
    if (!molecule) return;
    if (ctx.display.orbitalView === 'localized') {
      const shown = localizedOnScreen(ctx);
      if (!shown || shown === 'pending' || !shown.orbitals) return;
      const names = orbitalNames(molecule, shown.orbitals);
      rememberedLocalized = {
        drawing: drawingOf(molecule), method: shown.method, spin: shown.spin,
        names: ctx.display.localizedSelection.map((i) => names[i]),
      };
    } else {
      const index = ctx.display.moIndex;
      const homo = homoIndex();
      rememberedLevel = index === null || homo === null ? null
        : { drawing: drawingOf(molecule), spin: ctx.display.moSpin, fromHomo: index - homo };
    }
  };

  /** Put the remembered pick back. True when it is drawn — or when it waits
   *  on the single point, whose arrival (onGfn2Orbitals) comes back here. */
  const restorePick = (): boolean => {
    const molecule = ctx.currentMolecule;
    if (!molecule) return false;
    const drawing = drawingOf(molecule);
    if (ctx.display.orbitalView === 'localized') {
      const memory = rememberedLocalized;
      if (!memory || memory.drawing !== drawing || memory.names.length === 0) return false;
      const shown = localizedOnScreen(ctx);
      if (shown === 'pending') return true;
      if (!shown?.orbitals || shown.method !== memory.method || shown.spin !== memory.spin) return false;
      const names = orbitalNames(molecule, shown.orbitals);
      const picks = memory.names.map((name) => names.indexOf(name)).filter((i) => i >= 0);
      if (picks.length === 0) return false;
      ctx.display.localizedSelection = picks;
      return true;
    }
    const memory = rememberedLevel;
    if (!memory || memory.drawing !== drawing) return false;
    if (memory.spin !== ctx.display.moSpin) return false;
    if (ladderPending()) return true;
    const homo = homoIndex();
    if (homo === null || !levelsOnScreen()?.energies[homo + memory.fromHomo]) return false;
    ctx.display.moIndex = homo + memory.fromHomo;
    return true;
  };

  const select = (index: number | null) => {
    ctx.display.moIndex = ctx.display.moIndex === index ? null : index;
    rememberPick();
    draw();
    ctx.rerender();
  };

  /** Picking a localized orbital adds it to the picture, or removes it if it
   *  was already there: several at once is the hyperconjugation view (a filled
   *  orbital and the empty one it reaches into). */
  const toggleLocalized = (index: number) => {
    const selected = ctx.display.localizedSelection;
    ctx.display.localizedSelection = selected.includes(index)
      ? selected.filter((i) => i !== index)
      : [...selected, index];
    tablePair = null;
    rememberPick();
    draw();
    ctx.rerender();
  };

  /** A degenerate set's rail: draw every member, or, when all are already
   *  drawn, take them all away. Members already up keep their colours. */
  const toggleLocalizedSet = (members: number[]) => {
    const selected = ctx.display.localizedSelection;
    ctx.display.localizedSelection = members.every((i) => selected.includes(i))
      ? selected.filter((i) => !members.includes(i))
      : [...selected, ...members.filter((i) => !selected.includes(i))];
    tablePair = null;
    rememberPick();
    draw();
    ctx.rerender();
  };

  const setView = (view: 'delocalized' | 'localized') => {
    if (ctx.display.orbitalView === view) return;
    ctx.display.orbitalView = view;
    // one picture at a time: the other view's selection stops drawing
    if (view === 'localized') ctx.display.moIndex = null;
    else ctx.display.localizedSelection = [];
    syncIsovalue();
    draw();
    ctx.rerender();
  };

  clear?.addEventListener('click', () => {
    if (ctx.display.orbitalView === 'localized') {
      ctx.display.localizedSelection = [];
      rememberPick();
      draw();
      ctx.rerender();
    } else {
      select(null);
    }
  });

  const opacity = document.getElementById('ctrl-mo-opacity') as HTMLInputElement | null;
  if (opacity) {
    opacity.value = String(ctx.display.moOpacity);
    opacity.addEventListener('input', () => {
      ctx.display.moOpacity = parseFloat(opacity.value);
      ctx.rerender();
    });
  }

  const isoMode = document.getElementById('ctrl-mo-isomode') as HTMLSelectElement | null;
  const isovalue = document.getElementById('ctrl-mo-isovalue') as HTMLSelectElement | null;
  // Each view keeps its own level in each mode, and switching tabs or modes
  // shows the value that belongs to what is now on stage. The option list is
  // rebuilt from the constants when the mode changes, so the labels and the
  // state cannot drift; the selection is then matched by VALUE, not by string,
  // because a constant written 0.1 stringifies to "0.1" while a label may
  // read "0.10".
  const valueList = () =>
    (ctx.display.isoMode === 'percentile' ? MO_SURFACE_PERCENTILES : MO_SURFACE_ISOVALUES).map(String);
  const syncIsovalue = () => {
    if (isoMode) isoMode.value = ctx.display.isoMode;
    if (!isovalue) return;
    const list = valueList();
    if (Array.from(isovalue.options).map((o) => o.value).join(',') !== list.join(',')) {
      isovalue.innerHTML = list.map((v) => `<option value="${v}">${v}</option>`).join('');
    }
    const level = activeIsoValue(ctx.display);
    const option = Array.from(isovalue.options).find((o) => parseFloat(o.value) === level);
    if (option) isovalue.value = option.value;
  };
  if (isoMode) {
    syncIsovalue();
    isoMode.addEventListener('change', () => {
      ctx.display.isoMode = isoMode.value === 'absolute' ? 'absolute' : 'percentile';
      // a percentile and an amplitude are different quantities; this shows the
      // value this mode already holds for this view rather than carrying one
      // across, which would mean something else on arrival
      syncIsovalue();
      ctx.rerender();
    });
  }
  if (isovalue) {
    syncIsovalue();
    isovalue.addEventListener('change', () => {
      setActiveIsoValue(ctx.display, parseFloat(isovalue.value));
      // nothing to clear: the field is level-independent, and the mesh cache is
      // keyed by the level, so the new one simply misses (see rebuildDisplay)
      ctx.rerender();
    });
  }

  const smooth = document.getElementById('ctrl-smooth-mo') as HTMLInputElement | null;
  if (smooth) {
    smooth.checked = ctx.display.smoothMo;
    smooth.addEventListener('change', () => {
      ctx.display.smoothMo = smooth.checked;
      ctx.rerender();
    });
  }
  const spinRow = document.getElementById('mo-spin-row');
  const spinButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('#mo-spin-row [data-mo-spin]'));
  // How the Localized view localizes. A new list is new orbitals, so the
  // selection goes; its top filled orbital is drawn, which in the Lewis list
  // shows at once what it donates into.
  const localizeRow = document.getElementById('mo-localize-row');
  const localizeButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('#mo-localize-row [data-localize]'));
  for (const button of localizeButtons) {
    button.addEventListener('click', () => {
      const method = button.dataset.localize === 'lewis' ? 'lewis' : 'pipek-mezey';
      if (ctx.display.localizeMethod === method) return;
      ctx.display.localizeMethod = method;
      panelApi.selectHomo();
    });
  }
  // Whose orbitals the lists show: the one method the Charge Model view reads
  // too, and for the ladder extended Hückel's besides. The reader's pick is
  // kept, a localized orbital by its name and a level by its distance from the
  // HOMO: the methods are for comparing. The run a method needs is
  // def2-panel.ts's, which listens to the same buttons.
  const sourceButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('#mo-source-row [data-method]'));
  const huckelButton = document.querySelector<HTMLButtonElement>('#mo-source-row [data-ladder="eh"]')!;
  const inLadder = () => ctx.display.orbitalView === 'delocalized';
  for (const button of sourceButtons) {
    button.addEventListener('click', () => {
      const method = button.dataset.method as Method;
      if (ctx.display.method === method && !(inLadder() && ctx.display.ladderFrom === 'eh')) return;
      ctx.display.method = method;
      if (inLadder()) ctx.display.ladderFrom = 'method';
      tablePair = null;
      panelApi.selectRemembered();
    });
  }
  huckelButton.addEventListener('click', () => {
    if (ctx.display.ladderFrom === 'eh') return;
    ctx.display.ladderFrom = 'eh';
    panelApi.selectRemembered();
  });
  // Which kind of orbital each list shows, kept from molecule to molecule. A
  // kind the molecule has none of is not on offer, and the list shows all.
  const typeRow = document.getElementById('mo-type-row');
  const typeButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('#mo-type-row [data-type]'));
  const typeChosen: Record<'delocalized' | 'localized', OrbitalType> = { delocalized: 'all', localized: 'all' };
  /** The kind on show, of those the list on screen has. */
  const syncTypeRow = (view: 'delocalized' | 'localized', has: (type: OrbitalType) => boolean): OrbitalType => {
    const shown = has(typeChosen[view]) ? typeChosen[view] : 'all';
    typeRow?.classList.remove('hidden');
    for (const b of typeButtons) {
      const type = b.dataset.type as OrbitalType;
      b.classList.toggle('active', type === shown);
      b.classList.toggle('hidden', type === 'lone-pair' && view === 'delocalized');
      b.disabled = !has(type);
    }
    return shown;
  };
  for (const button of typeButtons) {
    button.addEventListener('click', () => {
      typeChosen[ctx.display.orbitalView] = button.dataset.type as OrbitalType;
      framed = null; // a shorter list, opened on its frontier
      draw();
    });
  }
  for (const button of spinButtons) {
    button.addEventListener('click', () => {
      const spin = button.dataset.moSpin === 'beta' ? 'beta' : 'alpha';
      if (ctx.display.moSpin === spin) return;
      ctx.display.moSpin = spin;
      ctx.display.moIndex = null;
      ctx.display.localizedSelection = [];
      rememberPick();
      draw();
      ctx.rerender();
    });
  }
  function syncMethodRows(view: 'delocalized' | 'localized'): void {
    const huckel = view === 'delocalized' && ctx.display.ladderFrom === 'eh';
    localizeRow?.classList.toggle('hidden', view !== 'localized');
    huckelButton.classList.toggle('hidden', view !== 'delocalized');
    huckelButton.classList.toggle('active', huckel);
    // the calculation ON SCREEN: GFN2-xTB's list stands in where the chosen method has none
    const shownFrom = view === 'delocalized' ? methodOnScreen(ctx) : orbitalsRefusal(ctx) === null ? ctx.display.method : 'gfn2';
    for (const b of sourceButtons) b.classList.toggle('active', !huckel && b.dataset.method === shownFrom);
    // the method ON SCREEN: Pipek–Mezey's list stands in when the drawing has no Lewis orbitals
    const shownMethod = ctx.localized?.method ?? ctx.display.localizeMethod;
    for (const b of localizeButtons) b.classList.toggle('active', b.dataset.localize === shownMethod);
    // the spin row serves whichever list has two spins: a method's ladder of an
    // open shell, and the localized list when it is GFN2's
    const openShell = view === 'delocalized' ? !huckel && !!ladderOnScreen(ctx)?.spin
      : ctx.localized?.source === 'gfn2' && !!ctx.gfn2Ladders?.ladders?.beta;
    spinRow?.classList.toggle('hidden', !openShell);
    for (const b of spinButtons) b.classList.toggle('active', b.dataset.moSpin === ctx.display.moSpin);
  }

  const setOnStage = (onStage: boolean) => {
    panel.classList.toggle('off-stage', !onStage);
    draw();
  };

  // The list has to follow the molecule: redraw when a new scene is built (a
  // new molecule means new orbitals).
  ctx.onSceneBuilt = () => draw();

  // The irrep labels cost a symmetry detection (~10 ms), so they are computed
  // once per solved molecule rather than per redraw.
  let labelled: { result: unknown; labels: (string | null)[] } | null = null;
  function irreps(): (string | null)[] {
    const result = ctx.ehResult;
    if (!result || !ctx.currentMolecule) return [];
    if (!labelled || labelled.result !== result) {
      labelled = {
        result,
        labels: labelIrreps(ctx.currentMolecule, result.basis, result.coefficients, result.energies, result.overlap),
      };
    }
    return labelled.labels;
  }

  /**
   * The localized list: one row per orbital, ordered as an energy ladder —
   * lowest at the bottom of the panel, rising as you read up, which is how the
   * Delocalized ladder and other programs draw an orbital list. The order is
   * ⟨φ|H|φ⟩ within each section (see orderLocalizedOrbitals), and the row
   * prints that number as the Delocalized ladder prints an MO's energy.
   */
  function drawLocalized(): void {
    const shown = localizedOnScreen(ctx);
    const molecule = ctx.currentMolecule;
    const refused = orbitalsRefusal(ctx);
    if (shown === 'pending') {
      // a def2-SVP run says how it is going above, under its switch
      note.textContent = ctx.display.method !== 'gfn2' && !refused ? '' : 'Computing the GFN2-xTB orbitals to localize…';
      return;
    }
    const orbitals = shown?.orbitals;
    if (!shown || !orbitals || !molecule) {
      note.textContent = !molecule
        ? 'Load a molecule to see its orbitals.'
        : !shown
          ? 'No localized orbitals: GFN2-xTB could not treat this molecule, and an element here is outside the '
            + 'extended-Hückel parameter table.'
          : shown.source === 'gfn2'
            ? 'No localized orbitals: GFN2-xTB leaves a level at the frontier partly filled — a degenerate set the '
              + 'electrons cannot fill evenly — so which orbitals are occupied is not settled.'
              + (shown.spin ? ' Try the other spin channel.' : '')
            : 'No localized orbitals: the shell is not closed — an odd electron count, a degenerate set the '
              + 'count would only partly fill, or a molecule known to be open-shell.';
      return;
    }
    const basis = shown.basis;
    const type = syncTypeRow('localized', (t) => t === 'all' || orbitals.some((o) => TYPE_OF[o.character] === t));

    const selection = ctx.display.localizedSelection;
    const occupiedCount = orbitals.filter((o) => o.occupied).length;
    // Two cues for the ANCHOR — the first orbital drawn — each an invitation
    // to draw the row beside it. A TICK marks the orbitals of its own section
    // it mixes with, ⟨φᵢ|F|φⱼ⟩ above the cut, as bright as the coupling
    // against the strongest; its number is the tooltip's. In the
    // Lewis-structure list, the orbitals of the OTHER section it donates into
    // (or receives from) carry their E(2) as a number and an underline as
    // long as its share of the strongest — the donation is the headline, the
    // mixing the background.
    // The cues stay with the anchor while partners are drawn beside it. They
    // followed the latest pick at first, and drawing C2–C3 π* to see where
    // C1–C6 π's electrons go swapped the numbers for the π*'s own donors: a
    // chase from orbital to orbital (reported 2026-10-19). Taking the anchor
    // away hands it to the next orbital drawn, so following a thread is still
    // one deliberate click.
    const pick = selection.length > 0 ? selection[0] : null;
    const pairOnly = tablePair !== null && selection.length === 2
      && selection[0] === tablePair[0] && selection[1] === tablePair[1];
    const couplingTo = pick !== null && shown.couplings && !pairOnly ? shown.couplings[pick] : null;
    const coupled = (index: number) => couplingTo !== null && index !== pick
      && orbitals[index].occupied === orbitals[pick!].occupied
      && Math.abs(couplingTo[index]) >= COUPLING_SHOWN_EV;
    const strongest = couplingTo
      ? Math.max(0, ...orbitals.map((_, i) => (coupled(i) ? Math.abs(couplingTo[i]) : 0)))
      : 0;
    const donationTo = pick !== null && shown.donation ? shown.donation[pick] : null;
    const donates = (index: number) => donationTo !== null && donationTo[index] >= E2_SHOWN_EV
      && (!pairOnly || index === selection[1]);
    const strongestDonation = donationTo
      ? Math.max(0, ...orbitals.map((_, i) => (donates(i) ? donationTo[i] : 0)))
      : 0;
    const row = (index: number) => {
      const orbital = orbitals[index];
      const slot = selection.indexOf(index);
      const mixes = coupled(index);
      const gives = donates(index);
      const anchor = slot === 0;
      const classes = ['orb-item', slot >= 0 ? 'selected' : '', anchor ? 'anchor' : '', mixes ? 'coupled' : '', gives ? 'donates' : '']
        .filter(Boolean).join(' ');
      const coupling = mixes ? Math.abs(couplingTo![index]) : 0;
      const e2 = gives ? donationTo![index] : 0;
      // the arrow runs from the filled orbital to the empty one, whichever was picked
      const [donor, acceptor] = gives && !orbital.occupied ? [pick!, index] : [index, pick!];
      const cue = mixes
        ? ` style="--coupling:${(0.35 + 0.65 * coupling / strongest).toFixed(2)}"`
          + ` title="Mixes with ${localizedType(molecule, orbitals[pick!])} by ${formatEnergy(coupling)} ${ENERGY_UNIT}`
          + ' (⟨φᵢ|F|φⱼ⟩) — click to draw it too"'
        : gives
          ? ` style="--donation:${(e2 / strongestDonation).toFixed(2)}"`
            + ` title="${localizedType(molecule, orbitals[donor])} → ${localizedType(molecule, orbitals[acceptor])}: `
            + `E(2) ${formatEnergy(e2)} ${ENERGY_UNIT} — click to draw it too"`
          : anchor
            ? ' title="The anchor: the list’s numbers, underlines and ticks are its interactions. Click it to take it '
              + 'away, and the next orbital drawn takes over."'
            : '';
      // the dot carries the phase colour the orbital is drawn in, so the list
      // and the picture say the same thing when two orbitals are up at once
      const dot = slot >= 0
        ? `<span class="orb-dot" style="background:#${MO_PHASE_PAIRS[slot % MO_PHASE_PAIRS.length][0].toString(16).padStart(6, '0')}"></span>`
        : '<span class="orb-dot"></span>';
      // one Type column, as avo_ibo's table has — the class IS the type's tail —
      // then the E(2) to the pick, then the energy, in the column the
      // Delocalized ladder prints an MO's in; the section header names the unit
      return `<button class="${classes}" data-index="${index}"${cue}>`
        + dot
        + `<span class="orb-type">${orbitalNameHtml(localizedType(molecule, orbital))}</span>`
        + (gives ? `<span class="orb-e2">${formatEnergy(e2)}</span>` : '')
        + `<span class="orb-energy">${formatEnergy(orbital.energy)}</span>`
        + '</button>';
    };
    // Degenerate sets within each section — the two O–H bonds of water, the
    // four C–H of methane. A set never spans the occupied/empty split.
    const indices = orbitals.map((_, i) => i);
    const energyOf = (i: number) => orbitals[i].energy;
    // an orbital that is drawn stays listed, whatever its kind
    const isType = (i: number) => type === 'all' || TYPE_OF[orbitals[i].character] === type;
    const listed = indices.filter((i) => isType(i) || selection.includes(i));
    const runs = [
      ...degenerateRuns(listed.filter((i) => orbitals[i].occupied), energyOf),
      ...degenerateRuns(listed.filter((i) => !orbitals[i].occupied), energyOf),
    ];
    const count = (occupied: boolean) => {
      const all = occupied ? occupiedCount : orbitals.length - occupiedCount;
      return type === 'all' ? `${all}` : `${listed.filter((i) => isType(i) && orbitals[i].occupied === occupied).length} of ${all}`;
    };
    let section: 'occupied' | 'empty' | null = null;
    // bottom-up: the array ascends, the panel descends, so the highest-lying
    // orbital (the empties) sits at the top and the deepest at the bottom. The
    // rows are walked by INDEX, reversed — `data-index` must stay the array
    // index, which is what the selection and the click handler speak.
    list.innerHTML = [...runs].reverse().map((run) => {
      let html = '';
      const tag = orbitals[run[0]].occupied ? 'occupied' : 'empty';
      if (tag !== section) {
        section = tag;
        const spin = shown.spin ? ` (${shown.spin === 'alpha' ? 'α' : 'β'})` : '';
        const lewis = shown.method === 'lewis';
        html += tag === 'occupied'
          ? sectionHeader(`Filled${spin}`, `${lewis ? '(Lewis) ' : ''}· ${count(true)}`)
          : sectionHeader(`Empty${spin}`, `${lewis ? '(non-Lewis)' : 'valence-virtual'} · ${count(false)}`);
      }
      const rows = [...run].reverse().map(row).join('');
      if (run.length === 1) return html + rows;
      // the rail draws the whole set at once: the equivalent bonds of a
      // molecule are read together, and one click beats n
      const drawn = run.every((i) => selection.includes(i));
      return html + `<div class="orb-set${drawn ? ' drawn' : ''}">`
        + `<button class="orb-rail" data-members="${run.join(',')}" `
        + `title="${run.length} orbitals at one energy — click to ${drawn ? 'hide' : 'draw'} them together" `
        + `aria-label="${drawn ? 'Hide' : 'Draw'} the ${run.length} orbitals at this energy together"></button>`
        + rows + '</div>';
    }).join('');
    list.querySelectorAll<HTMLButtonElement>('button.orb-item').forEach((node) => {
      node.addEventListener('click', () => toggleLocalized(Number(node.dataset.index)));
    });
    list.querySelectorAll<HTMLButtonElement>('button.orb-rail').forEach((node) => {
      node.addEventListener('click', () => toggleLocalizedSet(node.dataset.members!.split(',').map(Number)));
    });
    if (shown.donation && !shown.refusal) drawDonationTable(shown, molecule);

    if (selection.length > 0) {
      const name = (index: number) => localizedType(molecule, orbitals[index]);
      const describe = (index: number) => {
        const orbital = orbitals[index];
        return `${name(index)} · ${formatEnergy(orbital.energy)} ${ENERGY_UNIT}`
          + (orbital.occupancy === undefined ? '' : ` · ${Math.max(0, orbital.occupancy).toFixed(2)} e⁻`)
          + (orbital.occupied ? '' : ' (empty)');
      };
      const [first, second] = selection;
      if (selection.length === 1) {
        // the anchor alone: what it gives or takes, strongest first
        readout.textContent = describe(first) + donationSummary(shown, first, name) + ' — click it again to hide';
      } else if (selection.length === 2 && shown.donation && orbitals[first].occupied !== orbitals[second].occupied) {
        // a donor and an acceptor: the donation, as an arrow, whichever was drawn first
        const [donor, acceptor] = orbitals[first].occupied ? [first, second] : [second, first];
        readout.textContent = `${name(donor)} → ${name(acceptor)} · E(2) ${formatEnergy(shown.donation[donor][acceptor])} `
          + `${ENERGY_UNIT} — click either again to drop it`;
      } else {
        readout.textContent = selection.map(describe).join('  +  ')
          + (selection.length === 2 ? pairReadout(shown, first, second) : '')
          + (selection.length > 2 ? ' — click any again to drop it' : ' — click either again to drop it');
      }
      // the composition line describes the LAST orbital picked: two orbitals
      // have no joint composition, and the latest pick is the one being read
      const latest = orbitals[selection[selection.length - 1]];
      if (latest) {
        composition.textContent = `${localizedType(molecule, latest)}: `
          + compositionText(basis, latest.coefficients);
      }
    } else {
      readout.textContent = `${orbitals.length} localized orbitals · click one to draw it, another to compare`;
    }
    // a refusal is particular to this drawing, so it stays in sight
    const standIn = refused ? `These are ${SOURCE_NAME[shown.source]}’s orbitals: ${refused}. ` : '';
    if (standIn) note.textContent = standIn;
    if (shown.refusal) {
      writeNote(note, { text: `${standIn}No Lewis-structure orbitals: ${shown.refusal}. These are Pipek–Mezey’s localized `
        + 'orbitals instead.', link: NBO_LINK });
    }
    showFolds(shown.method === 'lewis' ? lewisNotes(shown) : pipekMezeyNotes(shown));
  }

  /**
   * The E(2) table above the Lewis-structure list: every donation in the
   * molecule, strongest first. It is the other way in to the list — start
   * from what matters rather than exploring orbital by orbital. An entry
   * draws its donor (the anchor) and its acceptor together; the entry that
   * is exactly what is drawn is marked, and clicking it again clears it.
   * Its columns sort, an atom clicked in the picture narrows it to that
   * atom's donations, and Copy puts what is shown on the clipboard
   * (donation-table.ts).
   */
  function drawDonationTable(shown: LocalizedList, molecule: Molecule): void {
    if (!e2Panel) return;
    const orbitals = shown.orbitals!;
    const atoms = e2Atoms?.drawing === drawingOf(molecule) ? e2Atoms.atoms : [];
    const name = (index: number) => localizedType(molecule, orbitals[index]);
    const rows = orderDonations(donationRows(orbitals, shown.donation!, atoms), e2Order, name);
    if (rows.length === 0 && atoms.length === 0) return;
    const [anchor, partner, extra] = ctx.display.localizedSelection;
    const atomName = (atom: number) => `${molecule.atoms[atom].element}${atom + 1}`;
    const focus = atoms.length > 0
      ? `<button class="e2-focus" title="Show every donation again">Involving ${atoms.map(atomName).join(' and ')} ×</button>`
      : '<span class="e2-hint">Click an atom for its donations; shift-click a second for both</span>';
    const heading = (column: DonationColumn, label: string) => {
      const on = e2Order.column === column;
      return `<button class="e2-sort${on ? ' on' : ''}" data-column="${column}" title="Sort by ${label}">`
        + `${label}${on ? (e2Order.descending ? ' ▾' : ' ▴') : ''}</button>`;
    };
    e2Panel.innerHTML = `<details class="e2-table"${e2Open ? ' open' : ''}>`
      + `<summary title="Every donation from a filled orbital into an empty one, strongest first; an entry draws the pair">`
      + `<span><b>Donations, E(2)</b> · ${rows.length}</span><span class="orb-unit">${ENERGY_UNIT}</span></summary>`
      + `<div class="e2-tools">${focus}<button class="e2-copy" title="Copy these rows, with the gap E(j) − E(i), `
      + `the coupling F(i,j) and the donor's occupancy, as tab-separated text for a spreadsheet">Copy</button></div>`
      + `<div class="e2-head">${heading('donor', 'Donor')}${heading('acceptor', 'Acceptor')}${heading('e2', 'E(2)')}</div>`
      + '<div class="e2-list">'
      + rows.map(({ donor, acceptor, e2 }) => {
        const drawn = anchor === donor && partner === acceptor && extra === undefined;
        // under NBO's threshold, shown only for chosen atoms: there, but faint
        const faint = e2 < E2_SHOWN_EV;
        return `<button class="e2-entry${drawn ? ' drawn' : ''}${faint ? ' faint' : ''}" data-donor="${donor}" `
          + `data-acceptor="${acceptor}" title="${drawn ? 'Clear the picture' : `Draw ${name(donor)} and ${name(acceptor)} together`}`
          + `${faint ? ' (under NBO’s 0.5 kcal/mol threshold)' : ''}">`
          + `<span class="e2-donor">${orbitalNameHtml(name(donor))}</span>`
          + `<span class="e2-acceptor">→ ${orbitalNameHtml(name(acceptor))}</span>`
          + `<span class="e2-value">${formatEnergy(e2)}</span></button>`;
      }).join('')
      + '</div></details>';
    e2Panel.classList.remove('hidden');
    const entries = e2Panel.querySelector<HTMLElement>('.e2-list')!;
    if (e2Scroll?.table === shown) entries.scrollTop = e2Scroll.top;
    else e2Scroll = { table: shown, top: 0 };
    const details = e2Panel.querySelector('details')!;
    details.addEventListener('toggle', () => { e2Open = details.open; });
    e2Panel.querySelectorAll<HTMLButtonElement>('button.e2-entry').forEach((node) => {
      node.addEventListener('click', () => {
        const pair: [number, number] = [Number(node.dataset.donor), Number(node.dataset.acceptor)];
        const drawn = node.classList.contains('drawn');
        ctx.display.localizedSelection = drawn ? [] : pair;
        tablePair = drawn ? null : pair;
        rememberPick();
        draw();
        ctx.rerender();
      });
    });
    e2Panel.querySelectorAll<HTMLButtonElement>('button.e2-sort').forEach((node) => {
      node.addEventListener('click', () => {
        const column = node.dataset.column as DonationColumn;
        // a new column starts the way it reads best: names A to Z, E(2) strongest first
        e2Order = column === e2Order.column
          ? { column, descending: !e2Order.descending }
          : { column, descending: column === 'e2' };
        e2Scroll = null;
        draw();
      });
    });
    e2Panel.querySelector('button.e2-focus')?.addEventListener('click', () => {
      e2Atoms = null;
      e2Scroll = null;
      draw();
    });
    const copy = e2Panel.querySelector<HTMLButtonElement>('button.e2-copy')!;
    copy.addEventListener('click', async () => {
      const energy = shown.source === 'gfn2' ? gfn2PropertiesOnScreen(ctx)?.energy
        : shown.source === 'eh' ? undefined : def2OnScreen(ctx, shown.source)?.result.energy;
      const text = donationsText(rows, orbitals, shown.couplings!, orbitalNames(molecule, orbitals), [
        `Valence · second-order donations, E(2) = q(i)·F(i,j)² / (E(j) − E(i)), between the Lewis-structure orbitals `
          + `of ${SOURCE_NAME[shown.source]}`,
        `${computeFormula(molecule.atoms.map((a) => a.element)).formula}`
          + (energy === undefined ? '' : ` · ${SOURCE_NAME[shown.source]} energy ${energy.toFixed(6)} Eh`),
        atoms.length > 0
          ? `Donations involving ${atoms.map(atomName).join(' and ')}, down to 0.05 kcal/mol`
          : 'Every donation of 0.5 kcal/mol or more (NBO’s print threshold)',
      ]);
      try {
        await navigator.clipboard.writeText(text);
        copy.textContent = `Copied ${rows.length}`;
      } catch (err) {
        // a refused clipboard (permission, a window without focus) said out loud
        console.error('Copying the donations failed:', err);
        copy.textContent = 'Copy failed';
      }
      window.setTimeout(() => { copy.textContent = 'Copy'; }, 1500);
    });
  }

  /** A click on an atom in the picture, under the Lewis-structure list:
   *  narrow the table to that atom's donations, or, with shift, to those
   *  involving it as well as the atoms already chosen. The same click again
   *  takes it away. False when there is no table to narrow. */
  const chooseAtom = (atom: number, addTo: boolean): boolean => {
    const molecule = ctx.currentMolecule;
    if (!molecule || panel.classList.contains('off-stage') || ctx.display.orbitalView !== 'localized') return false;
    const shown = localizedOnScreen(ctx);
    if (!shown || shown === 'pending' || !shown.donation || shown.refusal) return false;
    const drawing = drawingOf(molecule);
    const atoms = e2Atoms?.drawing === drawing ? e2Atoms.atoms : [];
    const next = addTo
      ? (atoms.includes(atom) ? atoms.filter((a) => a !== atom) : [...atoms, atom])
      : (atoms.length === 1 && atoms[0] === atom ? [] : [atom]);
    e2Atoms = next.length > 0 ? { drawing, atoms: next } : null;
    e2Open = true;
    e2Scroll = null;
    draw();
    return true;
  };

  /** The folds of the ladder the reader has opened. */
  const unfolded = new Set<string>();
  // The ladder the list was last framed on. Every click redraws the list, and
  // centring the selected row each time scrolled the levels under the pointer
  // (reported 2026-10-06: "I thought the MOs were rearranging on me"). So the
  // frontier is brought into view once, when a ladder first appears; after
  // that the list keeps the reader's scroll.
  let framed: { result: unknown; view: string } | null = null;
  // The localized list it was last drawn from, the same way.
  let localizedFramed: LocalizedList | null = null;

  function draw(): void {
    const view = ctx.display.orbitalView;
    const engines = view === 'delocalized' && ctx.display.ladderFrom === 'method';
    // Both scrolls are read before anything is emptied: reading one forces a
    // layout, and an emptied list laid out loses its own (reported
    // 2026-12-02: the Lewis list jumped to the top on every click).
    const scrolled = list.scrollTop;
    const entries = e2Panel?.querySelector('.e2-list');
    if (entries && e2Scroll) e2Scroll.top = entries.scrollTop;
    list.innerHTML = '';
    typeRow?.classList.add('hidden'); // until there is a list to narrow
    if (e2Panel) {
      e2Panel.innerHTML = '';
      e2Panel.classList.add('hidden');
    }
    note.textContent = '';
    showFolds(null);
    readout.textContent = '';
    composition.textContent = '';
    syncMethodRows(view);
    // The picture controls only mean something with an orbital selected — say
    // so rather than letting a drag do nothing.
    const hasSelection = view === 'localized'
      ? ctx.display.localizedSelection.length > 0
      : ctx.display.moIndex !== null;
    for (const control of [smooth, opacity, isovalue]) if (control) control.disabled = !hasSelection;
    // every method's but extended Hückel's are drawn as surfaces only: the
    // atomic-orbital picture draws that model's Slater lobes, which no other
    // basis here is. The localized list is one of theirs unless GFN2 failed; until it is known, so is
    // the switch.
    if (smooth && (engines || (view === 'localized' && ctx.localized?.source !== 'eh'))) {
      smooth.disabled = true;
      smooth.checked = true;
    } else if (smooth) {
      smooth.checked = ctx.display.smoothMo;
    }
    // the ladder is not on screen, so its scroll is gone: frame it afresh when it is back
    if (panel.classList.contains('off-stage')) {
      framed = null;
      return;
    }
    if (view === 'localized') {
      framed = null;
      drawLocalized();
      // a redraw of the same list keeps the reader's place in it
      const shown = localizedOnScreen(ctx);
      const drawnFrom = shown && shown !== 'pending' ? shown : null;
      if (drawnFrom && drawnFrom === localizedFramed) list.scrollTop = scrolled;
      localizedFramed = drawnFrom;
      syncMethodRows(view); // again: the spin row needs the list, just built
      return;
    }

    const selected = ctx.display.moIndex;
    const ladder = ctx.display.ladderFrom === 'method' ? methodLadder() : ehLadder();
    if (!ladder) return; // the builder has said why in the note
    showFolds(ladder.folds);
    const { occupations } = ladder;
    const levels = ladder.energies.map((energy, index) => ({
      index,
      energy,
      occupied: occupations ? occupations[index] > 0 : false,
      homo: false,
      lumo: false,
    }));
    if (occupations) {
      const filled = occupations.filter((o) => o > 0).length;
      if (filled > 0) levels[filled - 1].homo = true;
      if (filled < levels.length) levels[filled].lumo = true;
    }

    // One button per level, styled exactly like the localized list — same row,
    // same dot, same selected state — because two views of the same orbitals
    // should not need two visual languages. Rows are RANKED rather than placed
    // by energy: the true spacing is didactic but squashes a dense virtual
    // block into one line, and a line is a poor click target. The energy moves
    // onto the row, where it reads as well as it did on an axis. Ascending,
    // lowest at the bottom, matching the localized ladder — which means the DOM
    // runs the other way round, since a column starts at the top.
    // Grouped by DEGENERATE_TOLERANCE_EV, wider than the solver's exactness cut
    // on purpose: two levels a few meV apart read as one set. The
    // canonicalization note below is gated on the solver's own tolerance, so a
    // near-miss is not described as a symmetry degeneracy.
    const molecule = ctx.currentMolecule!;
    const type = syncTypeRow('delocalized', (t) => t === 'all'
      || (t !== 'lone-pair' && ctx.atomOrbitals !== null && canHavePi(molecule, ctx.atomOrbitals)));
    const character = type === 'all' ? null : ladder.piCharacter();
    const share = (index: number) => character?.shares[index] ?? 0;
    // an orbital that is drawn stays listed, whatever its kind
    const isType = (index: number) => !character || (type === 'pi' ? share(index) >= PI_FROM : share(index) < SIGMA_BELOW);
    const listed = levels.filter(({ index }) => isType(index) || index === selected);
    const groups = degenerateRuns(listed, (level) => level.energy);
    const labels = ladder.labels;
    const rows: string[] = [];
    const emptyCount = occupations ? levels.filter((l) => !l.occupied).length : 0;
    let section: boolean | null = null;
    let coreSaid = false;
    // Most levels of a large basis are not the ones a chemist looks for: the
    // cores below, and the empty ones above what the valence shells have room
    // for, each fold into one line until asked for, or drawn.
    const filled = levels.length - emptyCount;
    const highFrom = degenerateRuns(levels, (level) => level.energy)
      .find((group) => group[0].index >= filled + ladder.emptiesShown)?.[0].index ?? levels.length;
    const coreTo = levels.filter((l) => l.energy < CORE_BELOW_EV).length;
    const isHigh = (index: number) => occupations !== null && index >= highFrom;
    const isCore = (index: number) => occupations !== null && index < coreTo;
    const drawnIn = (fold: (index: number) => boolean) => ctx.display.moIndex !== null && fold(ctx.display.moIndex);
    const highOpen = unfolded.has('high') || drawnIn(isHigh);
    const coreOpen = unfolded.has('core') || drawnIn(isCore);
    const foldRow = (which: 'high' | 'core', text: string, open: boolean) =>
      `<button class="orb-fold" data-fold="${which}" aria-expanded="${open}">${open ? '▾' : '▸'} ${text}</button>`;
    // without a known filling there are no sections, but the unit still needs a header
    const count = (all: number, within: typeof levels) => `· ${type === 'all' ? all : `${within.filter((l) => isType(l.index)).length} of ${all}`}`;
    if (!occupations) rows.push(sectionHeader('Levels', count(levels.length, listed)));
    for (const group of [...groups].reverse()) {
      // The occupied/empty split, as the localized list has it. Only when the
      // filling is known: an open shell (or a partly-filled degenerate set)
      // has levels but no determined occupancy, and a header would invent one.
      if (occupations) {
        const occupied = group[0].occupied;
        if (occupied !== section) {
          section = occupied;
          rows.push(occupied ? sectionHeader('Filled', count(filled, listed.filter((l) => l.occupied)))
            : sectionHeader('Empty', count(emptyCount, listed.filter((l) => !l.occupied))));
          const above = listed.filter((l) => isHigh(l.index)).length;
          if (!occupied && above > 0) rows.push(foldRow('high', `${above} more above`, highOpen));
        }
      }
      if (isCore(group[0].index) && !coreSaid) {
        rows.push(foldRow('core', `the core · ${listed.filter((l) => isCore(l.index)).length}`, coreOpen));
        coreSaid = true;
      }
      if ((isHigh(group[0].index) && !highOpen) || (isCore(group[0].index) && !coreOpen)) continue;
      // the frontier can sit inside a degenerate set, so the tag belongs to the
      // group rather than to whichever member happens to be listed first.
      // Degenerate partners simply share an energy; a ×n marker beside the
      // number read as a multiplier on the orbital and was dropped.
      const tag = group.some((l) => l.homo) ? 'HOMO' : group.some((l) => l.lumo) ? 'LUMO' : '';
      const members = group.map((level) => {
        const drawn = ctx.display.moIndex === level.index;
        const phase = drawn
          ? ` style="background:#${MO_PHASE_PAIRS[0][0].toString(16).padStart(6, '0')}"`
          : '';
        const irrep = labels[level.index];
        return `<button class="orb-item${drawn ? ' selected' : ''}" data-index="${level.index}">`
          + `<span class="orb-dot"${phase}></span>`
          + `<span class="orb-type">MO ${level.index + 1}`
          + (irrep ? ` · ${irrep}` : '')
          + '</span>'
          + (tag ? `<span class="orb-tag">${tag}</span>` : '')
          + (type === 'pi' && character && !character.exact
            ? `<span class="orb-share" title="How much of this orbital is the π-type p orbitals’">${Math.round(100 * share(level.index))}% π</span>` : '')
          + `<span class="orb-energy">${formatEnergy(level.energy)}</span>`
          + '</button>';
      }).join('');
      // A degenerate set carries the same rail as the localized list's. It
      // only marks the set here: this view draws one MO at a time.
      rows.push(group.length === 1 ? members
        : `<div class="orb-set"><span class="orb-rail" title="A degenerate set: ${group.length} orbitals at one energy"></span>${members}</div>`);
    }
    list.innerHTML = rows.join('');
    list.querySelectorAll<HTMLButtonElement>('button.orb-item').forEach((node) => {
      node.addEventListener('click', () => select(Number(node.dataset.index)));
    });
    list.querySelectorAll<HTMLButtonElement>('button.orb-fold').forEach((node) => {
      node.addEventListener('click', () => {
        const which = node.dataset.fold!;
        if (!unfolded.delete(which)) unfolded.add(which);
        // what opens above the reader pushes the levels down: keep them in place
        const below = list.scrollHeight - list.scrollTop;
        draw();
        if (which === 'high') list.scrollTop = list.scrollHeight - below;
      });
    });
    // A new ladder opens on the frontier — the level a chemist starts at, or
    // the one already drawn; a redraw of the same ladder stays where it was.
    if (framed?.result === ladder.identity && framed?.view === view) {
      list.scrollTop = scrolled;
    } else {
      framed = { result: ladder.identity, view };
      const focus = list.querySelector('button.orb-item.selected')
        ?? Array.from(list.querySelectorAll('button.orb-item')).find((b) => b.querySelector('.orb-tag'))
        ?? list.querySelectorAll('.orb-group')[1];
      focus?.scrollIntoView({ block: 'center' });
    }

    // readout + composition of the selected orbital
    if (selected !== null && ladder.energies[selected] !== undefined) {
      const energy = ladder.energies[selected];
      const occupancy = occupations ? occupations[selected] : null;
      const partners = ladder.energies
        .map((e, i) => ({ e, i }))
        .filter(({ e, i }) => i !== selected && Math.abs(e - energy) < DEGENERATE_TOLERANCE_EV)
        .map(({ i }) => i + 1);
      const irrep = labels[selected];
      readout.textContent = `MO ${selected + 1} · ${formatEnergy(energy)} ${ENERGY_UNIT}`
        + (irrep ? ` · ${irrep}` : '')
        + (occupancy === null ? '' : occupancy > 0 ? ' · occupied' : ' · empty')
        + (partners.length > 0 ? ` · degenerate with MO ${partners.join(', ')}` : '')
        + ' — click it again to hide';
      composition.textContent = ladder.composition(selected)
        // A linear molecule's two non-zero moments of inertia are equal, so
        // the axes perpendicular to the molecular axis are degenerate and the
        // frame's choice between them is arbitrary. That makes the px/py/pz
        // names a statement about the frame rather than about the molecule —
        // most visible on a σ orbital, which is the p *along* the axis
        // whichever name it landed on (N₂'s σ HOMO reads "2py"). Said here,
        // beside the labels, rather than "fixed" in the calculation: they are
        // correct for the frame, and a linear molecule has no chemistry for
        // the frame to align to. Deliberately not solved by re-aligning the
        // oracle fixtures — see NOTES.md.
        + (isLinear(ctx.currentMolecule)
          ? ' (linear molecule: the perpendicular p axes are degenerate, so these px/py/pz names are the calculation frame\'s choice)'
          : '');
      const exactPartners = partners.filter((mo) => Math.abs(ladder.energies[mo - 1] - energy) < CANONICAL_TOLERANCE_EV);
      if (exactPartners.length > 0) {
        // Worth saying out loud: a degenerate set is *a* subspace, and any
        // orthogonal combination inside it is the same physics. Each set is
        // canonicalized against x², y², z², which is what makes it the
        // combination a textbook draws (and another program's, too) — but
        // which member carries the nodes follows the frame's own axes. Only an
        // exact set was rotated. A level merely within the drawing tolerance
        // was not, and saying so would be a false label.
        note.textContent = `Degenerate set of ${exactPartners.length + 1}: canonicalized against x², y², z², so these are the symmetry-adapted orbitals a textbook draws — which member carries the nodal plane follows the molecule's own frame.`;
        return;
      }
    } else {
      readout.textContent = `${ladder.energies.length} MOs · click a level to draw it`;
    }
    ladder.notes();
  }

  /** How much of a π each orbital of a ladder is, worked out once for it. */
  const piKnown = new WeakMap<object, ReturnType<typeof piCharacter>>();
  function piOf(ladder: { basis: BasisFunction[]; overlap: number[][]; coefficients: number[][] }): ReturnType<typeof piCharacter> | null {
    if (!ctx.currentMolecule || !ctx.atomOrbitals) return null;
    const character = piKnown.get(ladder) ?? piCharacter(ctx.currentMolecule, ctx.atomOrbitals, ladder);
    piKnown.set(ladder, character);
    return character;
  }

  /** Extended Hückel's ladder, or null (with the reason in the note). */
  function ehLadder(): Ladder | null {
    const result = ctx.ehResult;
    if (!result) {
      note.textContent = ctx.currentMolecule
        ? 'No orbitals: an element here is outside the extended-Hückel parameter table.'
        : 'Load a molecule to see its orbitals.';
      return null;
    }
    const occupations = ehOccupations();
    return {
      identity: result,
      energies: result.energies,
      occupations,
      labels: irreps(),
      piCharacter: () => piOf(result),
      composition: (index) => compositionText(result.basis, result.coefficients[index]),
      emptiesShown: result.energies.length,
      notes: () => {
        const spOnly = spOnlyMetals(ctx.currentMolecule);
        if (spOnly.length > 0) {
          // said out loud rather than silently: these metals carry no d here
          note.textContent = `${spOnly.join(', ')} run on s and p only — the parameter table has no 3d for `
            + `${spOnly.length === 1 ? 'it' : 'them'}, and a d¹⁰ shell is core-like. Their d orbitals are absent, not hidden.`;
          return;
        }
        if (occupations === null) {
          const multiplicity = ctx.currentMolecule?.multiplicity ?? 1;
          note.textContent = multiplicity > 1
            ? `Open shell (a ${spinName(multiplicity)}): extended `
              + 'Hückel as built here is closed-shell and has no spin, so no occupancy arrows. '
              + 'The other methods treat the spin, and the Localized view localizes GFN2-xTB’s orbitals.'
            : `Open shell (${result.electronCount} electrons): extended Hückel as built here has no spin, so occupancies `
              + 'are not shown. The other methods treat the spin.';
        }
      },
      folds: EH_ORBITAL_NOTES,
    };
  }

  /** Extended Hückel's closed-shell filling, or null for an open shell. */
  function ehOccupations(): number[] | null {
    const result = ctx.ehResult;
    if (!result) return null;
    return closedShellOccupations(
      result.electronCount, result.energies.length, result.energies, ctx.currentMolecule?.multiplicity ?? 1,
    );
  }

  /** The shared method's ladder in the channel the spin row picks, or null
   *  while its calculation runs or when it failed. GFN2-xTB's says so in the
   *  note; Hartree–Fock's and ωB97X-D's in the line above, with the button
   *  (def2-panel.ts). */
  function methodLadder(): Ladder | null {
    const method = methodOnScreen(ctx);
    const ladder = ladderOnScreen(ctx);
    if (!ladder) {
      if (method !== 'gfn2' && ctx.currentMolecule) return null;
      const request = ctx.gfn2PropertiesRequest;
      note.textContent = !ctx.currentMolecule
        ? 'Load a molecule to see its orbitals.'
        : request?.molecule === ctx.currentMolecule && request.status === 'failed'
          ? `No GFN2-xTB orbitals: ${request.reason ?? 'the engine could not treat this molecule'}.`
          : 'Computing the GFN2-xTB orbitals…';
      return null;
    }
    return {
      identity: ladder,
      energies: ladder.energies,
      occupations: ladder.occupations,
      labels: ladder.labels,
      piCharacter: () => piOf(ladder),
      composition: (index) => {
        const { basis, overlap, coefficients } = ladder.described(index);
        // def2-SVP's own functions, where there are no natural orbitals to
        // describe it by: several to a shell, their signs the basis's choice
        return method !== 'gfn2' && overlap
          ? shareText(shellPopulations(coefficients, overlap, basis, ctx.currentMolecule!.atoms.length), ctx.currentMolecule!)
          : compositionText(basis, coefficients);
      },
      emptiesShown: method === 'gfn2' ? ladder.energies.length
        : valenceEmpties(ctx.currentMolecule!, ladder.energies, ladder.occupations.filter((o) => o > 0).length),
      notes: () => {
        if (ladder.spin) {
          note.textContent = `Open shell: the ${ladder.spin === 'alpha' ? 'α (spin-up)' : 'β (spin-down)'} orbitals, `
            + 'each holding at most one electron. The two channels differ by the unpaired electrons; switch with the '
            + 'row above.';
        }
      },
      folds: LADDER_NOTES[method],
    };
  }
  draw();

  const panelApi: MoPanel = {
    setOnStage,
    setView,
    chooseAtom,
    /** Stop drawing any MO or localized orbital — the VSEPR lobes and the
     *  plain molecule are then what is on stage. */
    clearSelections: () => {
      ctx.display.moIndex = null;
      ctx.display.localizedSelection = [];
      draw();
      ctx.rerender();
    },
    /** Draw the highest occupied orbital of the current view — the frontier
     *  orbital a chemist starts at. In the localized list that is the top row
     *  of the Occupied section (highest ⟨φ|H|φ⟩); on the ladder, a degenerate
     *  HOMO is a set, and its top row — the lowest-numbered partner — is
     *  drawn. Nothing for an open shell, which has no settled HOMO. */
    selectHomo: () => {
      ctx.display.moIndex = null;
      ctx.display.localizedSelection = [];
      if (ctx.display.orbitalView === 'localized') {
        // the occupied section comes first in the array, ascending in ⟨φ|H|φ⟩,
        // so its last member is the top row of the Occupied list
        const shown = localizedOnScreen(ctx);
        const orbitals = (shown !== 'pending' && shown?.orbitals) || [];
        let homo = -1;
        for (let i = 0; i < orbitals.length; i++) if (orbitals[i].occupied) homo = i;
        if (homo >= 0) ctx.display.localizedSelection = [homo];
      } else {
        const energies = levelsOnScreen()?.energies ?? [];
        const homo = homoIndex() ?? -1;
        // the first member of the HOMO's group, grouped as the ladder groups
        // its rows: a level joins a group within tolerance of its first member
        let first = 0;
        for (let i = 1; i <= homo; i++) {
          if (Math.abs(energies[first] - energies[i]) >= DEGENERATE_TOLERANCE_EV) first = i;
        }
        if (homo >= 0) ctx.display.moIndex = first;
      }
      draw();
      ctx.rerender();
    },
    selectRemembered: () => {
      ctx.display.moIndex = null;
      ctx.display.localizedSelection = [];
      if (!restorePick()) {
        panelApi.selectHomo();
        return;
      }
      draw();
      ctx.rerender();
    },
  };

  // The single point landed: its orbitals fill the GFN2 ladder and the
  // localized list, which were waiting on it. Under an orbital view with
  // nothing drawn yet — the reader's pick or the HOMO could not be found in
  // a list not yet there — draw it now.
  const orbitalsLanded = (waited: boolean) => {
    const onStage = !panel.classList.contains('off-stage');
    const nothingDrawn = ctx.display.moIndex === null && ctx.display.localizedSelection.length === 0;
    if (onStage && nothingDrawn && waited) panelApi.selectRemembered();
    else draw();
  };
  const waiting = () => ctx.display.orbitalView === 'localized' || ctx.display.ladderFrom === 'method';
  ctx.onGfn2Orbitals = () => orbitalsLanded(waiting());
  ctx.onDef2Orbitals = () => orbitalsLanded(waiting());

  return panelApi;
}

/** The elements in this molecule the table carries s+p only for (Zn, Cd). */
function spOnlyMetals(molecule: Molecule | null | undefined): string[] {
  if (!molecule) return [];
  const found = new Set<string>();
  for (const atom of molecule.atoms) {
    const element = atom.element.toUpperCase();
    if (SP_ONLY_METALS.has(element)) found.add(atom.element);
  }
  return [...found];
}

/** Is every atom on one line? The frame cannot tell a linear molecule's two
 *  perpendicular axes apart, which is what the note above is about. */
function isLinear(molecule: Molecule | null | undefined): boolean {
  if (!molecule || molecule.atoms.length < 2) return false;
  if (molecule.atoms.length === 2) return true;
  const [first] = molecule.atoms;
  let farthest = molecule.atoms[1];
  for (const atom of molecule.atoms) {
    const d = Math.hypot(atom.x - first.x, atom.y - first.y, atom.z - first.z);
    const f = Math.hypot(farthest.x - first.x, farthest.y - first.y, farthest.z - first.z);
    if (d > f) farthest = atom;
  }
  const axis = [farthest.x - first.x, farthest.y - first.y, farthest.z - first.z];
  const length = Math.hypot(...axis);
  if (length < 1e-9) return false;
  return molecule.atoms.every((atom) => {
    const v = [atom.x - first.x, atom.y - first.y, atom.z - first.z];
    const along = (v[0] * axis[0] + v[1] * axis[1] + v[2] * axis[2]) / length;
    return Math.hypot(
      v[0] - (along * axis[0]) / length,
      v[1] - (along * axis[1]) / length,
      v[2] - (along * axis[2]) / length,
    ) < 1e-3;
  });
}

/** "C2 2pz −0.46 · C3 2pz −0.46 · …" — the biggest contributors to an orbital,
 *  which is what a chemist compares against another program's output. */
function compositionText(basis: Array<{ label: string }>, coefficients: number[]): string {
  if (!coefficients) return '';
  const largest = Math.max(...coefficients.map(Math.abs));
  const ranked = coefficients
    .map((c, i) => ({ c, label: basis[i].label }))
    // the same threshold the lobes are drawn with: the line describes the
    // picture, so a numerically-tiny coefficient is not listed as a
    // "contribution" (a π MO has 24 of those, all rounding noise)
    .filter((e) => largest > 0 && Math.abs(e.c) / largest >= MO_SIGNIFICANT)
    .sort((a, b) => Math.abs(b.c) - Math.abs(a.c));
  const shown = ranked.slice(0, TOP_CONTRIBUTORS).map((e) => {
    // "C( 2) 2pz" -> "C2 2pz"
    const short = e.label.replace(/\(\s*(\d+)\)/, '$1').replace(/\s+/g, ' ');
    return `${short} ${e.c >= 0 ? '+' : '−'}${Math.abs(e.c).toFixed(2)}`;
  });
  return shown.join('  ·  ') + (ranked.length > shown.length ? `  ·  +${ranked.length - shown.length} more` : '');
}

/** "Ni1 d 62% · Cl2 p 9% · …": the same, as each shell's Mulliken share. */
function shareText(shells: ReturnType<typeof shellPopulations>, molecule: Molecule): string {
  const parts = shells.flatMap((shares, atom) => (['s', 'p', 'd'] as const)
    .map((l) => ({ share: shares[l], label: `${molecule.atoms[atom].element}${atom + 1} ${l}` })))
    .filter(({ share }) => share >= 0.02)
    .sort((a, b) => b.share - a.share);
  return parts.slice(0, TOP_CONTRIBUTORS).map(({ share, label }) => `${label} ${Math.round(share * 100)}%`).join('  ·  ')
    + (parts.length > TOP_CONTRIBUTORS ? `  ·  +${parts.length - TOP_CONTRIBUTORS} more` : '');
}

/**
 * The orbital's Type string, composed the way avo_ibo's table composes it:
 * a lone pair is `O1(LP)`, a two-centre bond `C1-H7 σ` (atoms in index order),
 * a three-centre one `B1-B6-H5 2e3c` (element then index), and a delocalized
 * orbital is just `Deloc` — their table gives it no composition prefix. A
 * virtual that still lives on one atom reads `Cl4(virt)`.
 */
/** Each orbital of a localized list by its name, a repeated name numbered
 *  in list order ("O2(LP)", "O2(LP) 2") — how a pick is found again in a new
 *  list of the same drawing. */
function orbitalNames(molecule: Molecule, orbitals: LocalizedOrbital[]): string[] {
  const seen = new Map<string, number>();
  return orbitals.map((orbital) => {
    const name = localizedType(molecule, orbital);
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    return count === 1 ? name : `${name} ${count}`;
  });
}

/** The molecule as drawn: its atoms and bonds, not where they sit. A bond
 *  turned or a chair flipped is the same drawing, and so is the same
 *  molecule sketched again; another molecule is not. */
function drawingOf(molecule: Molecule): string {
  const bonds = molecule.bonds.map((b) => Math.min(b.atom1Index, b.atom2Index) + '-' + Math.max(b.atom1Index, b.atom2Index));
  return molecule.atoms.map((a) => a.element).join(',') + '|' + bonds.sort().join(',');
}

/** An orbital's name for HTML: a lone pair's kind as a subscript,
 *  S1(LP<sub>π</sub>). The plain name serves text: a tooltip's title, the
 *  readout, the copy. */
export function orbitalNameHtml(name: string): string {
  return name.replace(/\(LP([σπ]′?)\)/, '(LP<sub>$1</sub>)');
}

export function localizedType(molecule: Molecule, orbital: LocalizedOrbital): string {
  const name = (atom: number) => `${molecule.atoms[atom].element}${atom + 1}`;
  const joined = (atoms: number[]) => atoms.map(name).join('-');
  const kind = CHARACTER_LABEL[orbital.character];

  if (orbital.character === 'lone pair' || orbital.character === 'lone pair s' || orbital.character === 'virtual'
    || orbital.character === 'lone vacancy') {
    // a lone pair of an atom with several says which kind it is: S1(LPσ), S1(LPπ)
    return `${joined(orbital.atoms.slice(0, 1))}(${kind}${orbital.lonePairKind ?? ''})`;
  }
  if (orbital.character === 'delocalized') return kind;
  if (orbital.character === 'three-centre') {
    const sorted = [...orbital.atoms].sort((a, b) => {
      const ea = molecule.atoms[a].element;
      const eb = molecule.atoms[b].element;
      return ea === eb ? a - b : ea.localeCompare(eb);
    });
    return `${joined(sorted)} ${kind}`;
  }
  // A σ-type orbital names every centre it has: the valence virtuals of a
  // hypervalent molecule are multi-centre — PCl₅'s axial σ* is Cl–P–Cl, SF₆'s
  // a₁g σ* is on all seven atoms — and a two-atom label hid the rest. The
  // strongest atom sits in the middle; past three, the others are counted.
  // A π keeps its bond pair: a ring π's tails are the conjugation the reader
  // already sees, and the Kekulé pair is the name they know it by.
  const sigmaType = orbital.character === 'sigma' || orbital.character === 'sigma antibond' || orbital.character === 'antibond';
  if (sigmaType && orbital.atoms.length === 3) {
    const [centre, ...ends] = orbital.atoms;
    const [left, right] = ends.sort((a, b) => a - b);
    return `${name(left)}-${name(centre)}-${name(right)} ${kind}`;
  }
  if (sigmaType && orbital.atoms.length > 3) {
    const [centre, ...others] = orbital.atoms;
    const elements = new Set(others.map((atom) => molecule.atoms[atom].element));
    const counted = elements.size === 1 ? `${others.length} ${[...elements][0]}` : `${others.length} atoms`;
    return `${name(centre)} + ${counted} ${kind}`;
  }
  // a two-centre bond (or antibond), its atoms in index order
  const pair = orbital.atoms.slice(0, 2).sort((a, b) => a - b);
  return `${joined(pair)} ${kind}`;
}
