/**
 * What Valence knows about the molecule on screen, as SDF data fields — the
 * `> <NAME>` blocks after `M  END` that any SDF reader keeps. The SDF export
 * and the right-click copy both carry them; XYZ stays the structure alone
 * (with its charge and multiplicity on the comment line).
 *
 * Per-atom values follow RDKit's atom-property-list convention: a field named
 * `atom.dprop.<NAME>` (a number per atom) or `atom.prop.<NAME>` (a word per
 * atom), the values space-separated in atom-block order, `n/a` where an atom
 * has none. RDKit puts them straight onto its atoms; other readers keep the
 * text. A per-bond list has no convention, so the Wiberg orders are a plain
 * list in bond-block order, and the field's name says so.
 *
 * Units ride in the names. Formal charges are not repeated here: they live on
 * the `M  CHG` lines, one source of truth (see moleculeToSDF).
 */
import type { OrbitalLadders } from '../chem/canonical-orbitals';
import type { Molecule } from '../mol-parser';
import type { SceneContext } from '../render';
import { def2OnScreen, gfn2LadderOnScreen, gfn2PropertiesOnScreen } from '../render';
import type { Gfn2ChargeSets, Gfn2Properties } from '../geometry/gfn2-refine';
import { gfn2ChargeSets } from '../geometry/gfn2-refine';
import type { AtomOrbitals } from '../chem/vsepr/assign-orbitals';
import type { NormalMode } from '../chem/gfn2-xtb/normal-modes';
import type { Def2SinglePoint } from '../geometry/def2-single-point';
import { thermochemistryOf } from '../render/vibration';

export interface SdfField {
  name: string;
  value: string;
}

/** Everything the fields are built from — gathered by `collectSdfData`. */
export interface SdfDataInput {
  molecule: Molecule;
  /** What the header says about the structure: where it came from, its name,
   *  its PubChem CID, and its warnings (a run that did not converge). */
  header: { name: string | null; source: string | null; cid: string | null; warnings: string | null };
  properties: Gfn2Properties | null;
  ladders: OrbitalLadders | null;
  chargeSets: Gfn2ChargeSets | null;
  atomOrbitals: AtomOrbitals[] | null;
  vibrations: NormalMode[] | null;
  /** The Hartree–Fock and ωB97X-D single points run for this structure. */
  def2?: Def2SinglePoint[];
}

const HARTREE_PER_EV = 1 / 27.211386245988;
const fixed = (digits: number) => (v: number | null | undefined) =>
  (v === null || v === undefined || !Number.isFinite(v) ? 'n/a' : v.toFixed(digits));
const charge = fixed(4);

/** The fields for one molecule, in reading order: what it is, how it was
 *  made, then the molecule's numbers, then the per-atom and per-bond lists. */
export function sdfDataFields(input: SdfDataInput): SdfField[] {
  const { molecule, header, properties, ladders, chargeSets } = input;
  const fields: SdfField[] = [];
  const add = (name: string, value: string | null | undefined) => {
    if (value !== null && value !== undefined && value !== '') fields.push({ name, value });
  };
  const perAtom = (values: Array<number | null> | null, format: (v: number | null) => string) =>
    (values && values.length === molecule.atoms.length ? values.map(format).join(' ') : null);

  add('VALENCE_NAME', header.name);
  add('VALENCE_STRUCTURE_SOURCE', header.source);
  add('PUBCHEM_COMPOUND_CID', header.cid);
  add('VALENCE_WARNINGS', header.warnings);
  add('TOTAL_CHARGE', String(molecule.atoms.reduce((sum, a) => sum + (a.charge ?? 0), 0)));

  if (properties) {
    add('GFN2_METHOD', 'GFN2-xTB single point at this geometry (semiempirical; OCC, in the browser)');
    add('GFN2_SPIN_MULTIPLICITY', String(properties.multiplicity));
    add('GFN2_TOTAL_ENERGY_HARTREE', fixed(8)(properties.energy));
    if (properties.dipole) {
      const [x, y, z] = properties.dipole;
      add('GFN2_DIPOLE_DEBYE', `${[x, y, z].map(fixed(4)).join(' ')}  |μ| ${fixed(4)(Math.hypot(x, y, z))}`);
    }
  }
  /** The frontier per spin: a closed shell has one ladder, an open shell two. */
  const frontier = (method: string, spins: { energies: number[]; homo: number; lumo: number }[]) => {
    spins.forEach(({ energies, homo, lumo }, k) => {
      const prefix = spins.length === 1 ? `${method}_` : `${method}_${k === 0 ? 'ALPHA' : 'BETA'}_`;
      if (homo >= 0) add(`${prefix}HOMO_EV`, fixed(4)(energies[homo]));
      if (lumo >= 0) add(`${prefix}LUMO_EV`, fixed(4)(energies[lumo]));
      if (homo >= 0 && lumo > homo) {
        const gap = energies[lumo] - energies[homo];
        add(`${prefix}HOMO_LUMO_GAP_EV`, fixed(4)(gap));
        add(`${prefix}HOMO_LUMO_GAP_HARTREE`, fixed(6)(gap * HARTREE_PER_EV));
      }
    });
  };
  for (const run of input.def2 ?? []) {
    const [x, y, z] = run.dipole;
    if (run.method === 'hf') {
      add('HF_METHOD', `Hartree-Fock/def2-SVP single point at this geometry (${run.restricted ? 'RHF' : 'UHF'}; OCC, in the browser)`);
      add('HF_TOTAL_ENERGY_HARTREE', fixed(8)(run.energy));
    } else {
      add('WB97XD_METHOD', `wB97X-D/def2-SVP single point at this geometry (${run.restricted ? 'RKS' : 'UKS'}; OCC, in the browser)`);
      add('WB97XD_TOTAL_ENERGY_HARTREE', fixed(8)(run.energy));
    }
    add(`${run.method.toUpperCase()}_DIPOLE_DEBYE`, `${[x, y, z].map(fixed(4)).join(' ')}  |μ| ${fixed(4)(Math.hypot(x, y, z))}`);
    const { alpha, beta } = run.canonical;
    frontier(run.method.toUpperCase(), (beta ? [alpha, beta] : [alpha])
      .map(({ energies, occupied }) => ({ energies, homo: occupied - 1, lumo: occupied < energies.length ? occupied : -1 })));
  }
  if (ladders) {
    const spins = ladders.beta ? [ladders.alpha, ladders.beta] : [ladders.alpha];
    frontier('GFN2', spins.map(({ energies, occupations }) => {
      const capacity = ladders.beta ? 1 : 2;
      return { energies, homo: occupations.reduce((last, o, i) => (o > 0 ? i : last), -1), lumo: occupations.findIndex((o) => o < capacity) };
    }));
  }
  if (input.vibrations && input.vibrations.length > 0) {
    add('GFN2_HARMONIC_FREQUENCIES_PER_CM', input.vibrations.map((mode) => fixed(1)(mode.frequency)).join(' '));
  }
  const thermo = thermochemistryOf(molecule, input.vibrations, properties);
  if (thermo) {
    add('GFN2_THERMO_CONDITIONS', `${thermo.temperature} K, 1 atm; ideal gas, rigid rotor, harmonic oscillator, soft modes' entropy and heat capacity by Grimme's quasi-RRHO (50 cm-1, as xtb); symmetry number ${thermo.symmetryNumber}`);
    add('GFN2_ZERO_POINT_ENERGY_HARTREE', fixed(8)(thermo.zeroPoint));
    add('GFN2_INTERNAL_ENERGY_HARTREE', fixed(8)(thermo.internalEnergy));
    add('GFN2_ENTHALPY_HARTREE', fixed(8)(thermo.enthalpy));
    add('GFN2_ENTROPY_HARTREE_PER_K', thermo.entropy.toExponential(8));
    add('GFN2_HEAT_CAPACITY_CP_HARTREE_PER_K', thermo.heatCapacity.toExponential(8));
    add('GFN2_FREE_ENERGY_HARTREE', fixed(8)(thermo.freeEnergy));
    for (const run of input.def2 ?? []) {
      const prefix = run.method.toUpperCase();
      const better = thermochemistryOf(molecule, input.vibrations, properties, run.energy)!;
      add(`${prefix}_THERMO_METHOD`, `${prefix} single-point energy at the GFN2-xTB minimum plus the GFN2-xTB thermal correction, conditions as above`);
      add(`${prefix}_ENTHALPY_HARTREE`, fixed(8)(better.enthalpy));
      add(`${prefix}_FREE_ENERGY_HARTREE`, fixed(8)(better.freeEnergy));
    }
  }

  if (chargeSets) {
    add('atom.dprop.GFN2_CHELPG_CHARGE', perAtom(chargeSets.chelpg, charge));
    add('atom.dprop.GFN2_CM5_CHARGE', perAtom(chargeSets.cm5, charge));
  }
  for (const run of input.def2 ?? []) {
    add(`atom.dprop.${run.method.toUpperCase()}_CHELPG_CHARGE`, perAtom(run.chelpg, charge));
    add(`atom.dprop.${run.method.toUpperCase()}_CM5_CHARGE`, perAtom(run.cm5, charge));
  }
  if (properties?.spin) add('atom.dprop.GFN2_SPIN_POPULATION', perAtom(properties.spin, charge));
  if (input.atomOrbitals) {
    // the VSEPR picture's own words, in ASCII: sp3, not sp³; a metal it does
    // not describe has none
    const ascii = (label: string) => label.replace('²', '2').replace('³', '3');
    add('atom.prop.VSEPR_HYBRIDIZATION', input.atomOrbitals.map((o) => (o.described ? ascii(o.hybridization) : 'n/a')).join(' '));
    add('atom.iprop.VSEPR_LONE_PAIRS', input.atomOrbitals.map((o) => (o.described ? String(o.lonePairs) : 'n/a')).join(' '));
  }
  if (properties && properties.bondOrders.length === molecule.bonds.length) {
    add('GFN2_WIBERG_BOND_ORDERS_IN_BOND_BLOCK_ORDER', properties.bondOrders.map(fixed(3)).join(' '));
  }
  return fields;
}

/**
 * Gather the fields' inputs for the molecule on screen. Waits for what is
 * still on its way — GFN2's single point, its charge sets — so an export a
 * moment after a build carries the same data as one a minute later.
 */
export async function collectSdfData(ctx: SceneContext): Promise<SdfDataInput | null> {
  const molecule = ctx.currentMolecule;
  if (!molecule) return null;
  if (!gfn2PropertiesOnScreen(ctx)) await ctx.gfn2PropertiesRequest?.done;
  if (ctx.currentMolecule !== molecule) return null;
  const properties = gfn2PropertiesOnScreen(ctx);
  gfn2LadderOnScreen(ctx); // builds both channels' ladders
  let chargeSets: Gfn2ChargeSets | null = null;
  if (properties) {
    chargeSets = ctx.gfn2ChargeSets?.key === properties.key
      ? ctx.gfn2ChargeSets.sets
      : await gfn2ChargeSets(properties.key).catch(() => null);
  }
  const text = (id: string) => document.getElementById(id)?.textContent?.trim() || null;
  const link = document.getElementById('mol-link') as HTMLAnchorElement | null;
  const cid = link && link.style.display !== 'none' ? link.href.match(/compound\/(\d+)/)?.[1] ?? null : null;
  const warnings = document.getElementById('mol-warnings');
  return {
    molecule,
    header: {
      // the header's own text — it already says what every path (a build, an
      // example, a refinement, a loaded view) made of this structure
      name: text('mol-name')?.replace(/^·\s*/, '') ?? null,
      source: text('mol-source'),
      cid,
      warnings: warnings && !warnings.classList.contains('hidden') ? text('mol-warnings') : null,
    },
    properties,
    ladders: properties ? ctx.gfn2Ladders?.ladders ?? null : null,
    chargeSets,
    atomOrbitals: ctx.atomOrbitals,
    vibrations: ctx.vibrations?.molecule === molecule ? ctx.vibrations.modes : null,
    def2: (['hf', 'wb97xd'] as const).flatMap((method) => def2OnScreen(ctx, method)?.result ?? []),
  };
}
