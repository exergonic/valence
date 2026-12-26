import * as THREE from 'three';
import { activeIsoValue, type ChargeSet, type LabelMode, type LocalizedList, type Method, type OrbitalTag, type SceneContext } from './setup';
import { renderAtoms } from './atoms';
import { renderBonds } from './bonds';
import { renderHybridOrbitals } from './hybrid-orbitals';
import { renderLabels, renderChargeLabels, renderHybridizationLabels, renderBondOrderLabels, renderSpinLabels, renderAxialLabels } from './labels';
import { chairPositions } from '../geometry/ring-flip';
import { renderOrbitalLabels } from './orbital-labels';
import { renderPiSystems, tintPiSystemLobes } from './pi-systems';
import { renderDipole } from './dipole';
import { renderEsp } from './esp';
import { renderMoOrbitals, MO_PHASE_PAIRS } from './mo-lobes';
import { espVmax } from '../chem/charge-model/esp';
import { computeMoField, levelForFraction, marchMoField } from '../chem/extended-huckel/mo-surface';
import { renderMoIsosurface } from './mo-isosurface';
import { applyAtomStyle } from './atom-styles';
import { hsvToHex } from './color-schemes';
import { assignOrbitals, isVseprElement } from '../chem/vsepr/assign-orbitals';
import { dipoleAboutCentreOfMass, type DipoleResult } from '../chem/charge-model/dipole';
import {
  gfn2PropertiesAt, gfn2OrbitalSurface, gfn2EspSurface, gfn2ChargeSets,
  type Gfn2EspSurface, type Gfn2ChargeSets, type Gfn2Properties,
} from '../geometry/gfn2-refine';
import { gfn2Ladders, gfn2OrbitalSpace, type Gfn2Ladder } from '../chem/gfn2-xtb/orbital-ladder';
import { syncVibration } from './vibration';
import { solveExtendedHuckel } from '../chem/extended-huckel/solve';
import { extendedHuckelSpace, localizeOrbitals } from '../chem/localized-orbitals/localize-pm';
import { orderLocalizedOrbitals } from '../chem/localized-orbitals/order-localized';
import { fockCouplings } from '../chem/localized-orbitals/fock-couplings';
import { isDBlock, lowestMultiplicity } from '../chem/elements';
import { lewisOrbitals } from '../chem/localized-orbitals/lewis-orbitals';
import { inEngineBasis, type NaturalSpace } from '../chem/localized-orbitals/natural-atomic-orbitals';
import { hfOrbitalSurface } from '../geometry/hf-single-point';
import type { OrbitalSurface, OrbitalSurfaceRequest } from '../geometry/orbital-surface';
import { firstView, framingDistance } from './view-orientation';
import type { Molecule } from '../mol-parser';
import type { BasisFunction } from '../chem/extended-huckel/assign-basis';
import { labelPaletteFor } from './label-colors';
import { renderSymmetryElements, clearSymmetryElements } from './symmetry-elements';
import { renderNmrEnvironments, clearNmrEnvironments } from './nmr-environments';
import { renderStereodescriptors, clearStereodescriptors } from './stereodescriptors';
import { symmetryElements, type SymmetryElements } from '../geometry/symmetry-elements';

// Remove every mesh from a group (recursively into nested groups),
// disposing GPU resources. The molecule, orbital, and label groups are
// rebuilt wholesale whenever a molecule loads or a display setting
// changes.
function clearGroup(g: THREE.Group) {
  while (g.children.length > 0) {
    const child = g.children[0];
    g.remove(child);
    if (child instanceof THREE.Group) {
      clearGroup(child);
    }
    if (child instanceof THREE.Mesh) {
      // the orbital lobes share one geometry per kind (lobes.ts)
      if (!child.geometry.userData.shared) child.geometry.dispose();
      if (Array.isArray(child.material)) {
        child.material.forEach(m => m.dispose());
      } else {
        child.material.dispose();
      }
    }
  }
}

/** True when GFN2 was asked for this molecule's single point and could not
 *  give it (an element outside GFN2's table, no Worker, a failed SCC). */
function gfn2Failed(ctx: SceneContext): boolean {
  const request = ctx.gfn2PropertiesRequest;
  return request !== null && request.molecule === ctx.currentMolecule && request.status === 'failed';
}

/** True while the structure on screen waits on its GFN2 single point — the
 *  orbitals GFN2's ladder and the localized list are built from. */
export function singlePointPending(ctx: SceneContext): boolean {
  return !gfn2PropertiesOnScreen(ctx) && !gfn2Failed(ctx);
}

/** True when the Hartree–Fock single point could not be had for this molecule. */
function hfFailed(ctx: SceneContext): boolean {
  return ctx.hfFailed !== null && ctx.hfFailed.molecule === ctx.currentMolecule;
}

/** The Hartree–Fock single point of the molecule on screen, or null until it
 *  has run (ui/hf-panel.ts runs it). */
function hfOnScreen(ctx: SceneContext): NonNullable<SceneContext['hf']> | null {
  return ctx.hf && ctx.hf.molecule === ctx.currentMolecule ? ctx.hf : null;
}

/**
 * Why the Localized view cannot take Hartree–Fock's orbitals for the molecule
 * on screen, or null when it can. GFN2-xTB's stand in, and the panel says so.
 * Known before a run for an open shell and a transition metal, so none is
 * spent on them.
 */
export function hfOrbitalsRefusal(ctx: SceneContext): string | null {
  const molecule = ctx.currentMolecule;
  if (!molecule) return null;
  if ((molecule.multiplicity ?? lowestMultiplicity(molecule.atoms)) !== 1) {
    return 'this is an open shell, and Hartree–Fock’s orbitals are localized for closed shells only';
  }
  if (molecule.atoms.some((a) => isDBlock(a.element))) {
    return 'Hartree–Fock’s orbitals are localized for main-group molecules only';
  }
  if (hfFailed(ctx)) return `Hartree–Fock could not be run for this molecule (${ctx.hfFailed!.reason})`;
  if (hfOnScreen(ctx) && !hfOnScreen(ctx)!.result.orbitals) return 'the natural atomic orbitals of its density could not be built';
  return null;
}

/** The calculation the charges, the ESP surface and the dipole on screen come
 *  from: the one chosen, or GFN2-xTB's where Hartree–Fock could not be run. */
function methodOnScreen(ctx: SceneContext): Method {
  return ctx.display.method === 'hf' && hfFailed(ctx) ? 'gfn2' : ctx.display.method;
}

/** The chosen charges of the density on screen: null while its run, or the
 *  division of it, is still on, and when it has none (chargesRefusal). */
function displayedCharges(ctx: SceneContext): number[] | null {
  const set = ctx.display.chargeSet;
  if (methodOnScreen(ctx) === 'hf') return hfOnScreen(ctx)?.result[set] ?? null;
  const properties = gfn2PropertiesOnScreen(ctx);
  return (properties && gfn2ChargeSetsOnScreen(ctx, properties)?.[set]) ?? null;
}

const CHARGE_SET_NAME: Record<ChargeSet, string> = { chelpg: 'CHELPG', cm5: 'CM5' };

/** Why the labels have no charges to print, or null when they have, or will.
 *  Nothing stands in: a number from another model would answer another
 *  question. */
function chargesRefusal(ctx: SceneContext): string | null {
  const set = ctx.display.chargeSet;
  if (methodOnScreen(ctx) === 'hf') {
    const run = hfOnScreen(ctx);
    return run && !run.result[set]
      ? `No ${CHARGE_SET_NAME[set]} charges here: they compare each atom with its free atom, and Hartree–Fock could not give `
        + 'one for every element.'
      : null;
  }
  if (gfn2Failed(ctx)) {
    return `No charges, ESP or dipole: GFN2-xTB could not treat this molecule (${ctx.gfn2PropertiesRequest?.reason ?? 'the engine failed'}).`;
  }
  const missing = ctx.gfn2ChargeSets ? ctx.gfn2ChargeSets.sets[set] === null : ctx.gfn2ChargeSetsRequest?.failed;
  return missing ? `No ${CHARGE_SET_NAME[set]} charges here: GFN2-xTB could not build them for this molecule.` : null;
}

/** What each charge set and each method is, for the Charge Model view's "How
 *  it was computed" fold: a paragraph or two each. */
const CHARGE_SET_ABOUT: Record<ChargeSet, string[]> = {
  chelpg: [
    'CHELPG: the point charges that best reproduce the density’s potential on a regular grid of points around the '
      + 'molecule, the closest any point charges come to the surface and the dipole. The grid and the fit are the '
      + 'same for every method, so two methods’ charges differ by their densities alone.',
    'An atom buried among its neighbours (a CH₂ carbon) is barely seen from outside, so its charge is poorly '
      + 'determined and swings with the conformation.',
  ],
  cm5: [
    'CM5: Hirshfeld charges (the density at each point shared among the atoms as their free atoms, by the same '
      + 'method, would claim it) plus a correction for each bond, fitted to reproduce dipole moments. Real-space, and '
      + 'steady from one conformation to the next.',
  ],
};
const METHOD_ABOUT: Record<Method, string> = {
  gfn2: 'The density is GFN2-xTB’s, a semiempirical method’s, at the geometry on screen.',
  hf: 'The density is Hartree–Fock/def2-SVP’s, at the geometry on screen, which stays GFN2-xTB’s (or PubChem’s). '
    + 'Hartree–Fock leaves out electron correlation, and so over-polarises: dipoles come out too large, by a similar '
    + 'margin from one molecule to the next, so their order holds.',
};

/** Keep the Charge Model's controls honest: they show the method on screen
 *  and the charges chosen, and the note says why there are none. */
export function syncChargeControls(ctx: SceneContext) {
  const method = methodOnScreen(ctx);
  const set = ctx.display.chargeSet;
  for (const button of document.querySelectorAll<HTMLButtonElement>('#charge-method-row [data-method]')) {
    button.classList.toggle('active', button.dataset.method === method);
  }
  for (const button of document.querySelectorAll<HTMLButtonElement>('#charge-set-row [data-charge-set]')) {
    button.classList.toggle('active', button.dataset.chargeSet === set);
  }
  const note = document.getElementById('charge-note');
  if (note) {
    const noSurface = method === 'hf' ? hfOnScreen(ctx)?.esp === null : ctx.gfn2EspRequest?.failed;
    note.textContent = !ctx.currentMolecule ? ''
      : [chargesRefusal(ctx), noSurface ? 'The ESP surface could not be built for this molecule.' : null].filter(Boolean).join(' ');
    note.classList.toggle('hidden', note.textContent === '');
  }
  const about = document.querySelector('#charge-computed .view-notes-body');
  if (about) about.replaceChildren(...[...CHARGE_SET_ABOUT[set], METHOD_ABOUT[method]].map((text) => {
    const p = document.createElement('p');
    p.textContent = text;
    return p;
  }));
}

/**
 * Ask the engine for its single point at the molecule on screen, once per
 * molecule, in the background: the display draws as soon as it arrives. Every
 * structure gets one, a GFN2-optimised one included — its charges came with
 * the run, but the bond orders, the spin and the orbitals did not, and one SCC
 * costs milliseconds at these sizes.
 *
 * One at a time: a request waits for the one before it, and when its turn
 * comes for a structure no longer on screen it is skipped. A bond turned by
 * hand puts a new structure on screen at every step of the slider, and only
 * the step it rests on needs the engine.
 */
let lastPropertiesRun: Promise<void> = Promise.resolve();

function requestGfn2Properties(ctx: SceneContext): void {
  const molecule = ctx.currentMolecule;
  if (!molecule || ctx.gfn2Properties?.molecule === molecule) return;
  if (ctx.gfn2PropertiesRequest?.molecule === molecule) return;
  const request: NonNullable<SceneContext['gfn2PropertiesRequest']> = { molecule, status: 'pending' };
  ctx.gfn2PropertiesRequest = request;
  const settle = (properties: Gfn2Properties | null, reason?: string) => {
    if (ctx.currentMolecule !== molecule) return; // the molecule changed meanwhile
    if (properties && properties.charges.length === molecule.atoms.length) {
      ctx.gfn2Properties = { molecule, properties };
      ctx.gfn2PropertiesRequest = null;
    } else {
      ctx.gfn2PropertiesRequest = { molecule, status: 'failed', reason: reason ?? 'the engine returned nothing' };
    }
    ctx.rerender();
    // the orbital panel waited on this, either for the orbitals or for word
    // that extended Hückel's must stand in
    ctx.onGfn2Orbitals();
  };
  request.done = lastPropertiesRun.then(() => {
    if (ctx.currentMolecule !== molecule) return undefined; // passed by before its turn
    return gfn2PropertiesAt(molecule).then(
      (properties) => settle(properties),
      (error) => settle(null, (error as Error)?.message),
    );
  });
  lastPropertiesRun = request.done;
}

/** GFN2's single point for the molecule on screen, or null while it runs (or
 *  when it failed) — asking for it if nobody has yet. */
export function gfn2PropertiesOnScreen(ctx: SceneContext): Gfn2Properties | null {
  if (ctx.gfn2Properties && ctx.gfn2Properties.molecule === ctx.currentMolecule) return ctx.gfn2Properties.properties;
  if (!gfn2Failed(ctx)) requestGfn2Properties(ctx);
  return null;
}

/** GFN2's orbital ladder in the spin channel the panel shows, or null while
 *  the single point runs (or when the engine build cannot describe its basis). */
export function gfn2LadderOnScreen(ctx: SceneContext): Gfn2Ladder | null {
  const properties = gfn2PropertiesOnScreen(ctx);
  if (!properties || !ctx.currentMolecule) return null;
  if (ctx.gfn2Ladders?.properties !== properties) {
    ctx.gfn2Ladders = { properties, ladders: gfn2Ladders(ctx.currentMolecule, properties) };
  }
  const ladders = ctx.gfn2Ladders.ladders;
  if (!ladders) return null;
  return ctx.display.moSpin === 'beta' && ladders.beta ? ladders.beta : ladders.alpha;
}

/**
 * The Localized view's orbitals: GFN2-xTB's once the single point is in — each
 * spin channel of an open shell localized on its own — and extended Hückel's
 * only when GFN2 has none to give (the engine failed, or a build without the
 * orbital bindings); Hartree–Fock's when they are chosen, unless it has none
 * (hfOrbitalsRefusal). 'pending' while the single point runs, or waits for
 * the reader's go-ahead. Localized on first ask and kept until the orbitals change: Pipek–Mezey costs up to a second
 * (PCl₅) on the main thread, and no other view reads it.
 */
export function localizedOnScreen(ctx: SceneContext): LocalizedList | 'pending' | null {
  const molecule = ctx.currentMolecule;
  if (!molecule) return null;
  const wantsHf = ctx.display.localizedFrom === 'hf' && hfOrbitalsRefusal(ctx) === null;
  const hf = wantsHf ? hfOnScreen(ctx)?.result.orbitals ?? null : null;
  if (wantsHf ? !hf : singlePointPending(ctx)) return 'pending';
  const ladder = !hf && gfn2PropertiesOnScreen(ctx) ? gfn2LadderOnScreen(ctx) : null;
  const from = hf ?? ladder ?? ctx.ehResult;
  if (!from) return null;
  // Every list built for this molecule is kept, not just the one on screen:
  // an open shell's two spin channels are two lists, and keeping one meant
  // that going back from β to α localized α all over again (0.9 s for the
  // triplet NiCl₄²⁻).
  const build = (method: LocalizedList['method']): LocalizedList => {
    const kept = ctx.localizedLists.find((list) => list.from === from && list.method === method);
    if (kept) return kept;
    const base = {
      source: hf ? 'hf' as const : ladder ? 'gfn2' as const : 'eh' as const, method, spin: ladder?.spin ?? null, basis: from.basis, from,
    };
    let list: LocalizedList;
    if (method === 'lewis') {
      list = { ...base, ...lewisList(molecule, hf, ladder) };
    } else {
      const space = hf ?? (ladder ? gfn2OrbitalSpace(ladder) : extendedHuckelSpace(molecule, ctx.ehResult!));
      const sets = space && localizeOrbitals(space, molecule.atoms.map((atom) => atom.element));
      const orbitals = space && sets ? orderLocalizedOrbitals(molecule, space, sets) : null;
      list = {
        ...base,
        orbitals,
        couplings: space && orbitals ? fockCouplings(space.hamiltonian, orbitals) : null,
        donation: null,
        lewisShare: null,
        rydbergs: 0,
        refusal: null,
      };
    }
    ctx.localizedLists.push(list);
    return list;
  };
  const chosen = build(ctx.display.localizeMethod);
  // The Lewis structure is the default, and a drawing it cannot describe
  // (diborane's bridges, a metal, an open shell) still gets localized
  // orbitals: Pipek–Mezey's, carrying the reason the Lewis ones are not there.
  if (chosen.method === 'lewis' && chosen.refusal) {
    return (ctx.localized = { ...build('pipek-mezey'), refusal: chosen.refusal });
  }
  return (ctx.localized = chosen);
}

/** The drawn Lewis structure's orbitals and their E(2), or the reason there
 *  are none. They need a self-consistent Fock matrix, Hartree–Fock's or
 *  GFN2's, and a closed shell: a Lewis structure pairs every electron. */
function lewisList(molecule: Molecule, hf: NaturalSpace | null, ladder: Gfn2Ladder | null) {
  const none = (refusal: string) => ({
    orbitals: null, couplings: null, donation: null, lewisShare: null, rydbergs: 0, refusal,
  });
  if (!hf && !ladder) return none('they are built from GFN2-xTB’s density and Fock matrix, and GFN2-xTB had none for this structure');
  if (ladder?.spin) return none('this is an open shell, and a Lewis structure pairs every electron');
  const space = hf ?? gfn2OrbitalSpace(ladder!);
  if (!space) return none('GFN2-xTB leaves a level at the frontier partly filled, so which orbitals are occupied is not settled');
  const result = lewisOrbitals(molecule, space);
  if ('refusal' in result) return none(result.refusal);
  const { orbitals, couplings, donation, lewisShare, rydbergs } = result.lewis;
  return { orbitals, couplings, donation, lewisShare, rydbergs, refusal: null };
}

/** An orbital's field is sampled around the atoms holding more than this
 *  share of it (Mulliken): enough to box the surface at any level offered,
 *  without sampling empty space around atoms it barely touches. */
const SURFACE_ATOM_SHARE = 0.02;

const atomsHolding = (shares: number[]) => shares.flatMap((share, atom) => (share > SURFACE_ATOM_SHARE ? [atom] : []));

/** One orbital for an engine to draw: any coefficient vector in its basis — a
 *  canonical MO or a localized one — under a name the worker caches its field
 *  by. */
interface EnginePick {
  orbital: string;
  coefficients: number[];
  /** The atoms it has a share on: the box its field is built in. */
  atoms: number[];
  phase: [number, number];
  tag: OrbitalTag;
}

/** The hover tooltip's tag for a localized orbital. */
function localizedTag(list: LocalizedList, index: number): OrbitalTag {
  return { kind: 'localized', list, index, overlap: list.from.overlap };
}

/** The hover tooltip's tag for a canonical MO: its number, energy and irrep,
 *  and HOMO or LUMO for a closed shell, `homo` being the HOMO's index. */
function canonicalTag(
  from: { basis: BasisFunction[]; overlap: number[][]; energies: number[]; coefficients: number[][] },
  index: number,
  label: string | null,
  homo: number | null,
): OrbitalTag {
  return {
    kind: 'canonical',
    number: index + 1,
    energy: from.energies[index],
    label,
    frontier: homo === null ? null : index === homo ? 'HOMO' : index === homo + 1 ? 'LUMO' : null,
    coefficients: from.coefficients[index],
    basis: from.basis,
    overlap: from.overlap,
  };
}

/** An engine's latest run, and how its worker is asked for a surface. */
interface OrbitalEngine {
  name: 'gfn2' | 'hf';
  key: number;
  surface(request: OrbitalSurfaceRequest): Promise<OrbitalSurface | null>;
}

/**
 * Draw GFN2's or Hartree–Fock's orbitals. Their surfaces are built in the
 * worker — the field and its gradient need the engine's own basis — so the first draw asks for each
 * and the picture fills in when it lands; after that it is cached by orbital
 * and level like extended Hückel's.
 */
function drawEngineOrbitals(ctx: SceneContext, engine: OrbitalEngine, picks: EnginePick[]): void {
  const value = activeIsoValue(ctx.display);
  const mode = ctx.display.isoMode;
  for (const pick of picks) {
    const key = `${engine.name}:${engine.key}:${pick.orbital}@${mode === 'percentile' ? 'p' : 'a'}${value}`;
    const surface = ctx.moSurfaces.get(key);
    if (surface) {
      renderMoIsosurface(ctx.moGroup, surface, ctx.display.orbitalPreset, ctx.display.moOpacity, pick.phase, pick.tag);
      continue;
    }
    if (ctx.surfaceRequests.has(key)) continue;
    ctx.surfaceRequests.add(key);
    const molecule = ctx.currentMolecule;
    engine.surface({ key: engine.key, orbital: pick.orbital, coefficients: pick.coefficients, atoms: pick.atoms, mode, value })
      .then((result) => {
        ctx.surfaceRequests.delete(key);
        if (result && ctx.currentMolecule === molecule) {
          ctx.moSurfaces.set(key, result);
          ctx.rerender();
        }
      })
      .catch(() => ctx.surfaceRequests.delete(key));
  }
}

/** The selected orbitals of GFN2, from the ladder or the localized list, or of
 *  Hartree–Fock's localized list. True when one is selected (drawn or on its
 *  way), so the hybrid lobes step aside. */
function drawSelectedEngineOrbitals(ctx: SceneContext, localized: LocalizedList | null): boolean {
  const hf = localized?.source === 'hf' ? hfOnScreen(ctx)!.result : null;
  const key = hf ? hf.key : gfn2PropertiesOnScreen(ctx)?.key;
  if (key === undefined) return false;
  const picks: EnginePick[] = [];
  if (localized) {
    ctx.display.localizedSelection.forEach((index, slot) => {
      const orbital = localized.orbitals?.[index];
      if (!orbital) return;
      picks.push({
        orbital: `${localized.method}:${localized.spin ?? 'alpha'}:${index}`,
        coefficients: hf ? inEngineBasis(hf.orbitals!, orbital.coefficients) : orbital.coefficients,
        atoms: atomsHolding(orbital.populations),
        phase: MO_PHASE_PAIRS[slot % MO_PHASE_PAIRS.length],
        tag: localizedTag(localized, index),
      });
    });
  } else {
    const index = ctx.display.moIndex;
    const ladder = gfn2LadderOnScreen(ctx);
    if (index !== null && ladder?.coefficients[index]) {
      // a closed shell's HOMO is its last filled level; an open shell has none settled
      let homo: number | null = null;
      if (!ladder.spin) ladder.occupations.forEach((n, k) => { if (n > 0) homo = k; });
      picks.push({
        orbital: `${ladder.spin ?? 'alpha'}:${index}`,
        coefficients: ladder.coefficients[index],
        atoms: atomsHolding(ladder.atomShares[index]),
        phase: MO_PHASE_PAIRS[0],
        tag: canonicalTag(ladder, index, ladder.labels[index], homo),
      });
    }
  }
  drawEngineOrbitals(ctx, hf ? { name: 'hf', key, surface: hfOrbitalSurface } : { name: 'gfn2', key, surface: gfn2OrbitalSurface }, picks);
  return picks.length > 0;
}

/** Spin density is only on offer for an open-shell structure; the option says
 *  why when it is not. Bond orders wait on the single point, silently. */
function syncLabelModeControl(properties: Gfn2Properties | null) {
  const option = document.querySelector<HTMLOptionElement>('#ctrl-label-mode option[value="spin"]');
  if (!option || !properties) return;
  option.disabled = properties.spin === null;
  option.textContent = properties.spin === null ? 'Spin density (closed shell: none)' : 'Spin density';
}

/** Axial and equatorial are on offer only with a six-membered ring in a chair
 *  on screen: the Structure view's checkbox is not there without one. */
function syncAxialLabelControl(anyChair: boolean) {
  document.getElementById('axial-labels')?.classList.toggle('hidden', !anyChair);
}

/** The labels to draw: the reader's choice under Settings, or the view's. */
export function labelModeOnScreen(ctx: SceneContext): LabelMode {
  return ctx.display.labelChoice === 'view' ? ctx.display.labelMode : ctx.display.labelChoice;
}

/**
 * GFN2's ESP surface for the single point on screen, or null while the worker
 * builds it (or when it could not) — asking for it if nobody has yet.
 */
function gfn2EspOnScreen(ctx: SceneContext, properties: Gfn2Properties): SceneContext['gfn2Esp'] {
  if (ctx.gfn2Esp?.key === properties.key) return ctx.gfn2Esp;
  if (ctx.gfn2EspRequest?.key === properties.key) return null;
  ctx.gfn2EspRequest = { key: properties.key, failed: false };
  const molecule = ctx.currentMolecule;
  const settle = (surface: Gfn2EspSurface | null) => {
    if (ctx.currentMolecule !== molecule || ctx.gfn2EspRequest?.key !== properties.key) return;
    if (surface) {
      const potentials = surface.potentials;
      ctx.gfn2Esp = {
        key: properties.key,
        exact: { ...surface, vmax: espVmax(Array.from(potentials)) },
      };
    } else {
      ctx.gfn2EspRequest = { key: properties.key, failed: true };
    }
    ctx.rerender();
  };
  gfn2EspSurface(properties.key).then(settle, () => settle(null));
  return null;
}

/**
 * GFN2's CHELPG and CM5 charges for the single point on screen, or null while
 * the worker builds them (or when it could not) — asking for them if nobody
 * has yet.
 */
function gfn2ChargeSetsOnScreen(ctx: SceneContext, properties: Gfn2Properties): Gfn2ChargeSets | null {
  if (ctx.gfn2ChargeSets?.key === properties.key) return ctx.gfn2ChargeSets.sets;
  if (ctx.gfn2ChargeSetsRequest?.key === properties.key) return null;
  ctx.gfn2ChargeSetsRequest = { key: properties.key, failed: false };
  const molecule = ctx.currentMolecule;
  const settle = (sets: Gfn2ChargeSets | null) => {
    if (ctx.currentMolecule !== molecule || ctx.gfn2ChargeSetsRequest?.key !== properties.key) return;
    if (sets) ctx.gfn2ChargeSets = { key: properties.key, sets };
    else ctx.gfn2ChargeSetsRequest = { key: properties.key, failed: true };
    ctx.rerender();
  };
  gfn2ChargeSets(properties.key).then(settle, () => settle(null));
  return null;
}

/** The header's dipole readout — which method it came from is in the hover. */
function showDipoleReadout(ctx: SceneContext, dipole: DipoleResult | null, method: Method, pending: boolean) {
  const element = document.getElementById('mol-dipole');
  if (!element) return;
  element.classList.toggle('unsupported', !dipole && !pending);
  if (dipole) {
    element.textContent = `Dipole: ${dipole.debye.toFixed(2)} D`;
    element.title = (method === 'hf'
      ? 'The Hartree–Fock/def2-SVP dipole, from its electron density — the same whichever charges the labels print. '
        + 'Hartree–Fock over-polarises: water reads 2.12 D against experiment’s 1.85 D. '
      : 'The full GFN2-xTB dipole, from its electron density — the same whichever charges the labels print. '
        + 'Semiempirical: water reads 2.28 D against experiment’s 1.85 D. ')
      + 'The arrow points from the positive end (δ+) toward the negative end (δ−) — the chemistry convention; the '
      + 'physics convention draws it the other way.';
  } else if (pending) {
    element.textContent = 'Dipole: …';
    element.title = method === 'hf'
      ? 'Waiting on the Hartree–Fock single point (the Charge Model view says how it is going).'
      : 'Computing the GFN2-xTB density (the first molecule loads the engine).';
  } else {
    element.textContent = ctx.currentMolecule ? 'Dipole: n/a' : '';
    element.title = '';
  }
}

/** The symmetry elements of the structure on screen, found on first ask. */
export function symmetryOnScreen(ctx: SceneContext): SymmetryElements {
  const molecule = ctx.currentMolecule!;
  if (ctx.symmetry?.molecule !== molecule) ctx.symmetry = { molecule, elements: symmetryElements(molecule) };
  return ctx.symmetry.elements;
}

// Rebuild all molecule meshes from ctx.currentMolecule without touching the
// camera. Used for display settings (atom size, orbital style, colors).
export function rebuildDisplay(ctx: SceneContext) {
  redrawScene(ctx);
  // last: the groups are new, so a playing vibration takes up the new meshes
  syncVibration(ctx, gfn2PropertiesOnScreen(ctx));
  // every rebuild ends here — the async ones (a GFN2 result, a surface from
  // the worker) included — so this is where the new picture is asked for
  ctx.requestRender();
}

function redrawScene(ctx: SceneContext) {
  syncChargeControls(ctx);
  if (!ctx.currentMolecule) return;
  // Atom lighting first — the atoms below build their materials from it.
  // Every rebuild path (dropdown, loaded view, share link) comes through here.
  applyAtomStyle(ctx, ctx.display.atomStyle);
  clearGroup(ctx.moleculeGroup);
  clearGroup(ctx.orbitalGroup);
  clearGroup(ctx.labelGroup);
  clearGroup(ctx.orbitalLabelGroup);
  clearGroup(ctx.piSystemGroup);
  clearGroup(ctx.dipoleGroup);
  clearGroup(ctx.espGroup);
  clearGroup(ctx.moGroup);

  const { atoms, bonds } = ctx.currentMolecule;
  const c = ctx.display.colors;
  const scheme = {
    scheme: c.scheme,
    sigma: hsvToHex(c.sigma[0], c.sigma[1], c.sigma[2]),
    pi: hsvToHex(c.pi[0], c.pi[1], c.pi[2]),
    lonePair: hsvToHex(c.lonePair[0], c.lonePair[1], c.lonePair[2]),
  };
  renderAtoms(ctx.moleculeGroup, atoms, ctx.display, ctx.renderer);
  // In space-filling mode, hide bonds
  if (ctx.display.representation !== 'space-filling') {
    // a contact GFN2 formed is drawn as a dashed line, never made a bond
    const contacts = (ctx.currentMolecule.formedContacts ?? []).map(([a, b]) =>
      ({ atom1Index: a, atom2Index: b, order: 1, stretched: true as const }));
    renderBonds(ctx.moleculeGroup, atoms, [...bonds, ...contacts], ctx.display, ctx.renderer);
  }
  // The valence model draws no lobes on or toward a metal centre, so a view
  // that leaves the atoms to the lobes (VSEPR) would show a complex as bare
  // labels: the atoms stay.
  ctx.moleculeGroup.visible = ctx.display.showAtoms || atoms.some((a) => !isVseprElement(a.element));
  renderHybridOrbitals(ctx.orbitalGroup, ctx.currentMolecule, ctx.display.orbitalPreset, scheme, ctx.atomOrbitals);

  // Pedagogical view presets
  const preset = ctx.display.viewPreset;
  if (preset !== 'all') {
    filterOrbitalsByPreset(ctx.orbitalGroup, preset);
  }

  // Labels — the view's, or the reader's one choice under Settings.
  // The atom-centered modes (element symbols, hybridizations, charges) are
  // mutually exclusive and share labelGroup; orbital σ/π/lp labels live in
  // orbitalLabelGroup (plain colored text whose colors must track the
  // background: pale tints on the dark presets, darkened hues on white/gray).
  const labelMode = labelModeOnScreen(ctx);
  const labelPalette = labelPaletteFor(ctx.display.bgColor);
  const method = methodOnScreen(ctx);
  const charges = displayedCharges(ctx);
  // GFN2's single point at this geometry: bond orders, spin (null while it runs)
  const properties = gfn2PropertiesOnScreen(ctx);
  syncLabelModeControl(properties);
  // every group on a six-membered ring in a chair, axial or equatorial
  const chairs = chairPositions(ctx.currentMolecule);
  syncAxialLabelControl(chairs.length > 0);
  if (ctx.display.axialLabels && ctx.display.modelView === 'structure' && chairs.length > 0) {
    renderAxialLabels(ctx.labelGroup, ctx.currentMolecule, chairs);
    ctx.labelGroup.visible = true;
    ctx.orbitalLabelGroup.visible = false;
  } else if (labelMode === 'atom' || labelMode === 'atom-id') {
    // Element symbol labels (C, N, O...), or numbered as the orbital lists name them (C1, H7)
    renderLabels(ctx.labelGroup, ctx.currentMolecule, labelMode === 'atom-id');
    ctx.labelGroup.visible = true;
    ctx.orbitalLabelGroup.visible = false;
  } else if (labelMode === 'orbital' && ctx.atomOrbitals) {
    // σ/π/lp orbital labels
    renderOrbitalLabels(ctx.orbitalLabelGroup, ctx.currentMolecule, ctx.atomOrbitals, labelPalette);
    ctx.orbitalLabelGroup.visible = true;
    ctx.labelGroup.visible = false;
    document.getElementById('orbital-legend')!.classList.remove('hidden');
  } else if (labelMode === 'hybrid' && ctx.atomOrbitals) {
    // Hybridization labels (sp², sp³) — shadowed on the atom like the
    // element symbols.
    renderHybridizationLabels(ctx.labelGroup, ctx.currentMolecule, ctx.atomOrbitals);
    ctx.labelGroup.visible = true;
    ctx.orbitalLabelGroup.visible = false;
  } else if (labelMode === 'charge' && charges) {
    // Partial charges — the chosen set (GFN2-xTB's CHELPG by default).
    renderChargeLabels(ctx.labelGroup, ctx.currentMolecule, charges);
    ctx.labelGroup.visible = true;
    ctx.orbitalLabelGroup.visible = false;
  } else if (labelMode === 'bond-order' && properties) {
    renderBondOrderLabels(ctx.labelGroup, ctx.currentMolecule, properties.bondOrders);
    ctx.labelGroup.visible = true;
    ctx.orbitalLabelGroup.visible = false;
  } else if (labelMode === 'spin' && properties?.spin) {
    renderSpinLabels(ctx.labelGroup, ctx.currentMolecule, properties.spin);
    ctx.labelGroup.visible = true;
    ctx.orbitalLabelGroup.visible = false;
  } else {
    // Off
    ctx.labelGroup.visible = false;
    ctx.orbitalLabelGroup.visible = false;
  }
  if (!ctx.orbitalLabelGroup.visible) {
    document.getElementById('orbital-legend')!.classList.add('hidden');
  }

  // π system highlighting: a cloud either side of each system's σ framework,
  // its member p lobes tinted to match (pi-systems.ts) — in the VSEPR view only,
  // whose p orbitals they are made of; the box stays ticked for the next visit
  if (ctx.display.highlightPiSystems && ctx.display.modelView === 'vsepr' && ctx.atomOrbitals && ctx.display.representation !== 'space-filling') {
    const systems = renderPiSystems(ctx.piSystemGroup, ctx.currentMolecule, ctx.atomOrbitals, ctx.display.orbitalPreset);
    tintPiSystemLobes(ctx.orbitalGroup, systems);
    ctx.piSystemGroup.visible = true;
  } else {
    ctx.piSystemGroup.visible = false;
  }

  // The dipole arrow: the full density's, whichever engine's — nothing until
  // its run lands. Visibility belongs to the #ctrl-show-dipole checkbox, so a
  // rebuild never flips the user's choice.
  const hf = method === 'hf' ? hfOnScreen(ctx) : null;
  const dipole = method === 'hf' ? hf?.result.dipole : properties?.dipole;
  ctx.dipole = dipole ? dipoleAboutCentreOfMass(ctx.currentMolecule, dipole) : null;
  if (ctx.dipole) {
    renderDipole(ctx.dipoleGroup, ctx.dipole);
  }
  showDipoleReadout(ctx, ctx.dipole, method, method === 'hf' ? !hf : singlePointPending(ctx));

  // The symmetry elements, found once per structure. Every element is built;
  // the kinds picked in the Structure view's list are visible in every view —
  // an MO's nodal planes are so often the molecule's mirrors — and a hover
  // over the list shows another.
  clearSymmetryElements(ctx.symmetryGroup);
  renderSymmetryElements(ctx.symmetryGroup, ctx.currentMolecule, symmetryOnScreen(ctx), ctx.display.symmetrySelection);
  ctx.symmetryGroup.visible = true;

  // The ¹H and ¹³C environments: every one built, the picked ones visible,
  // once OpenChemLib has read this structure (the Structure panel asks it).
  clearNmrEnvironments(ctx.nmrGroup);
  const nmr = ctx.nmr?.molecule === ctx.currentMolecule ? ctx.nmr.environments : null;
  if (ctx.display.showNmr && nmr) renderNmrEnvironments(ctx.nmrGroup, ctx.currentMolecule, nmr, ctx.display);
  ctx.nmrGroup.visible = ctx.display.showNmr;

  // R/S and E/Z, the same way: every mark built, the picked ones visible
  clearStereodescriptors(ctx.stereoGroup);
  const stereo = ctx.stereo?.molecule === ctx.currentMolecule ? ctx.stereo.descriptors : null;
  if (ctx.display.showStereo && stereo) renderStereodescriptors(ctx.stereoGroup, ctx.currentMolecule, stereo, ctx.display);
  ctx.stereoGroup.visible = ctx.display.showStereo;

  // The ESP: the 0.001 au surface of the chosen method's density, coloured by
  // that density's exact potential, both built in its worker. Nothing is drawn
  // while it is being built, or when it could not be.
  const esp = !ctx.display.showEsp ? null
    : method === 'hf' ? hf?.esp ?? null
    : properties ? gfn2EspOnScreen(ctx, properties)?.exact ?? null : null;
  if (esp) renderEsp(ctx.espGroup, esp, ctx.display.espOpacity);
  ctx.espGroup.visible = esp !== null;

  // The selected orbitals — a canonical MO, or localized ones. One picture at
  // a time: orbitals and the VSEPR hybrid lobes answer the same question
  // differently, so an orbital takes the stage while it is selected. The
  // localized view draws SEVERAL at once (a filled orbital and the empty one
  // it reaches into is the hyperconjugation picture), so each takes its own
  // phase colours, in the order it was picked. The localized list is asked
  // for only with one of its orbitals selected — it is not built for a view
  // nobody is looking at.
  const localizedShown = ctx.display.orbitalView === 'localized' && ctx.display.localizedSelection.length > 0
    ? localizedOnScreen(ctx) : null;
  const localized = localizedShown === 'pending' ? null : localizedShown;
  if ((ctx.display.orbitalView === 'delocalized' && ctx.display.moMethod === 'gfn2')
    || localized?.source === 'gfn2' || localized?.source === 'hf') {
    const selected = drawSelectedEngineOrbitals(ctx, localized);
    ctx.moGroup.visible = selected;
    ctx.orbitalGroup.visible = selected ? false : ctx.display.showOrbitals;
    return;
  }

  // extended Hückel's: computed on the main thread, cached by field and level
  const picks: Array<{ key: string; coefficients: number[]; phase: [number, number]; tag: OrbitalTag }> = [];
  if (ctx.display.orbitalView === 'localized' && localized?.orbitals) {
    ctx.display.localizedSelection.forEach((index, slot) => {
      const orbital = localized.orbitals![index];
      if (!orbital) return;
      picks.push({
        key: `${localized.method}:${index}`,
        coefficients: orbital.coefficients,
        phase: MO_PHASE_PAIRS[slot % MO_PHASE_PAIRS.length],
        tag: localizedTag(localized, index),
      });
    });
  } else if (ctx.display.moIndex !== null && ctx.ehResult) {
    const index = ctx.display.moIndex;
    if (ctx.ehResult.coefficients[index]) {
      // extended Hückel fills its levels in pairs from the bottom
      const electrons = ctx.ehResult.electronCount;
      const homo = electrons % 2 === 0 && electrons > 0 ? electrons / 2 - 1 : null;
      picks.push({
        key: `mo:${index}`,
        coefficients: ctx.ehResult.coefficients[index],
        phase: MO_PHASE_PAIRS[0],
        tag: canonicalTag(ctx.ehResult, index, null, homo),
      });
    }
  }

  if (picks.length > 0 && ctx.ehResult) {
    if (ctx.display.smoothMo) {
      // One continuous surface of constant amplitude — the picture other
      // programs draw. Two caches, because the work has two halves that depend
      // on different things (measured 2026-09-30): the FIELD is the expensive
      // half and does not care what level it will be drawn at, the MESH is
      // cheaper but keyed by the level. So a level change re-marches a field
      // already in hand, and a rebuild that changes no level costs nothing.
      const value = activeIsoValue(ctx.display);
      const byPercentile = ctx.display.isoMode === 'percentile';
      for (const pick of picks) {
        let grid = ctx.moFields.get(pick.key);
        if (!grid) {
          grid = computeMoField(ctx.currentMolecule, ctx.ehResult.basis, pick.coefficients) ?? undefined;
          if (!grid) continue;
          // A field is a few megabytes; keep a handful of orbitals warm and
          // no more, rather than growing with every level ever clicked.
          if (ctx.moFields.size >= 12) ctx.moFields.clear();
          ctx.moFields.set(pick.key, grid);
        }
        const level = byPercentile ? levelForFraction(grid, value) : value;
        const meshKey = `${pick.key}@${byPercentile ? 'p' : 'a'}${value}`;
        let surface = ctx.moSurfaces.get(meshKey);
        if (!surface) {
          surface = marchMoField(grid, level);
          ctx.moSurfaces.set(meshKey, surface);
        }
        renderMoIsosurface(ctx.moGroup, surface, ctx.display.orbitalPreset, ctx.display.moOpacity, pick.phase, pick.tag);
      }
    } else {
      // the atomic orbitals themselves: which AO, which phase, how much
      for (const pick of picks) {
        const drawn = ctx.moGroup.children.length;
        renderMoOrbitals(ctx.moGroup, ctx.currentMolecule, ctx.ehResult.basis, [pick.coefficients], 0, ctx.ehResult.frame, ctx.display.orbitalPreset, ctx.display.moOpacity, pick.phase);
        for (const lobe of ctx.moGroup.children.slice(drawn)) lobe.userData = { ...lobe.userData, orbital: pick.tag };
      }
    }
    ctx.moGroup.visible = true;
    ctx.orbitalGroup.visible = false;
  } else {
    ctx.moGroup.visible = false;
    ctx.orbitalGroup.visible = ctx.display.showOrbitals;
  }
}

// Show only orbitals matching the active preset.
// sigma-only → hide π and lone pair lobes
// pi-only → hide σ bonds and lone pairs
// lone-pairs-only → hide σ bonds and π orbitals; a radical's odd electron in
// a hybrid, nonbonding too, stays
function filterOrbitalsByPreset(group: THREE.Group, preset: string) {
  for (const child of group.children) {
    const lt = (child as any).userData?.lobeType;
    if (!lt) continue;

    if (preset === 'sigma-only') {
      child.visible = (lt === 'sigma');
    } else if (preset === 'pi-only') {
      child.visible = (lt === 'pi');
    } else if (preset === 'lone-pairs-only') {
      child.visible = (lt === 'lone_pair' || lt === 'odd_electron');
    }
  }
}

// Full build: rebuildDisplay plus frame the camera on the new molecule —
// unless `keepCamera`: a bond turned by hand is the same molecule seen from
// where the user was looking, and re-framing at every step would swing it away.
export function buildScene(ctx: SceneContext, keepCamera = false) {
  // Cache the per-molecule orbital assignment here so renderHybridOrbitals can
  // read it instead of recomputing on every display-setting change.
  ctx.atomOrbitals = ctx.currentMolecule ? assignOrbitals(ctx.currentMolecule) : null;
  if (ctx.gfn2PropertiesRequest && ctx.gfn2PropertiesRequest.molecule !== ctx.currentMolecule) ctx.gfn2PropertiesRequest = null;
  if (ctx.gfn2Properties && ctx.gfn2Properties.molecule !== ctx.currentMolecule) ctx.gfn2Properties = null;
  ctx.gfn2Ladders = null;
  ctx.surfaceRequests.clear();
  ctx.gfn2Esp = null;
  ctx.gfn2EspRequest = null;
  ctx.gfn2ChargeSets = null;
  ctx.gfn2ChargeSetsRequest = null;
  if (ctx.hf && ctx.hf.molecule !== ctx.currentMolecule) ctx.hf = null;
  if (ctx.hfFailed && ctx.hfFailed.molecule !== ctx.currentMolecule) ctx.hfFailed = null;
  ctx.moSurfaces.clear();
  ctx.moFields.clear();
  // Extended Hückel is geometry-dependent (unlike the BCI charges), so it is
  // computed once here and cached; null when an element is outside the
  // parameter table. A new molecule also clears any selected MO.
  ctx.ehResult = ctx.currentMolecule ? solveExtendedHuckel(ctx.currentMolecule) : null;
  // the localized list is built when the Localized view first asks for it
  ctx.localized = null;
  ctx.localizedLists = [];
  ctx.display.moIndex = null;
  ctx.display.localizedSelection = [];
  rebuildDisplay(ctx);
  if (!keepCamera) frameCamera(ctx);
  ctx.onSceneBuilt();
}

/** Point the camera at the molecule from in front, far enough back to see all
 *  of it — on a new molecule, and when the view is reset. */
export function frameCamera(ctx: SceneContext) {
  // lying as its sketch does (view-orientation.ts) — not in whatever frame
  // the structure arrived
  const frame = firstView(ctx.currentMolecule ?? { atoms: [], bonds: [] });
  const center = new THREE.Vector3(...frame.centre);

  const box = new THREE.Box3().setFromObject(ctx.moleculeGroup);
  // a lone atom has no extent of its own: its orbital lobes are the picture,
  // and framed on the atom alone, Li's 2s filled the screen past its edges
  if (ctx.currentMolecule?.atoms.length === 1) box.expandByObject(ctx.orbitalGroup);
  const size = box.getSize(new THREE.Vector3()).length();
  const dist = framingDistance(size, ctx.camera.fov, ctx.camera.aspect);
  ctx.camera.position.copy(center).addScaledVector(new THREE.Vector3(...frame.toward), dist);
  // the trackball tilts the camera's up as it rotates: set it, or the last
  // molecule's tilt carries over to the next
  ctx.camera.up.set(...frame.up);
  ctx.camera.lookAt(center);
  ctx.controls.target.set(center.x, center.y, center.z);
  ctx.controls.update();
}
