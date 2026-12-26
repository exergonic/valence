import type { OrbitalLadders } from '../chem/canonical-orbitals';
import * as THREE from 'three';
import { TrackballControls } from 'three/examples/jsm/controls/TrackballControls.js';
import type { Molecule } from '../mol-parser';
import type { AtomOrbitals } from '../chem/vsepr/assign-orbitals';
import type { DipoleResult } from '../chem/charge-model/dipole';
import type { Gfn2Properties, Gfn2ChargeSets } from '../geometry/gfn2-refine';
import type { Def2Method, Def2SinglePoint } from '../geometry/def2-single-point';
import type { SymmetryElements } from '../geometry/symmetry-elements';
import type { NmrEnvironments } from '../chem/nmr-environments';
import type { Stereodescriptors } from '../chem/stereodescriptors';
import type { NormalMode } from '../chem/gfn2-xtb/normal-modes';
import type { Thermochemistry } from '../chem/gfn2-xtb/thermochemistry';
import type { EspSurfaceData } from '../chem/charge-model/esp';
import {
  LOCALIZED_ISOVALUE, LOCALIZED_PERCENTILE, MO_SURFACE_ISOVALUE, MO_SURFACE_PERCENTILE,
  type MoFieldData, type MoSurfaceData,
} from '../chem/extended-huckel/mo-surface';
import type { ExtendedHuckelResult } from '../chem/extended-huckel/solve';
import type { LocalizedOrbital } from '../chem/localized-orbitals/order-localized';
import type { BasisFunction } from '../chem/extended-huckel/assign-basis';
import { updateLabels } from './labels';
import { createAxisLegend } from './axis-legend';
import { ATOM_LAYER, type AtomStyle } from './atom-styles';

export type ColorScheme = 'element' | 'monochrome' | 'pedagogical' | 'complementary' | 'cool' | 'warm' | 'highcontrast' | 'custom';

/**
 * Which calculation the views read: GFN2-xTB's background single point, or
 * Hartree–Fock's or ωB97X-D's, both at def2-SVP and run when chosen
 * (ui/def2-panel.ts). One choice for the Charge Model and the Localized view
 * (decided with the user 2026-12-26), so the charges, the ESP surface, the
 * dipole and the localized orbitals on screen are one calculation's.
 */
export type Method = 'gfn2' | Def2Method;

/**
 * How that density is divided into the atoms' charges the labels print
 * (decided with the user 2026-12-26): CHELPG, the point charges that best
 * reproduce its potential — the default, as the closest to the ESP surface —
 * or CM5, real-space shares with a correction for each bond. The surface and
 * the dipole are the density's own under either.
 */
export type ChargeSet = 'chelpg' | 'cm5';

export interface ColorSettings {
  scheme: ColorScheme;
  sigma: [number, number, number];  // HSV
  pi: [number, number, number];
  lonePair: [number, number, number];
}

export type LabelMode = 'atom' | 'atom-id' | 'orbital' | 'hybrid' | 'charge' | 'bond-order' | 'spin' | 'off';

/** The model views (ui/model-views.ts), one on screen at a time. */
export type ModelView = 'structure' | 'vsepr' | 'charge' | 'localized' | 'delocalized' | 'thermo';

export interface DisplaySettings {
  atomScale: number;
  bondScale: number;
  /** The labels the view on screen asks for (model-views.ts) */
  labelMode: LabelMode;
  /** The reader's own, under Settings: they hold in every view, until given
   *  back to the views */
  labelChoice: 'view' | LabelMode;
  /** The Structure view's checkbox: every group on a ring in a chair marked
   *  ax or eq, in place of the labels, while that view is shown */
  axialLabels: boolean;
  orbitalPreset: 'glass' | 'glossy' | 'matte' | 'metallic';
  atomStyle: AtomStyle;
  bgColor: string;
  colors: ColorSettings;
  viewPreset: 'all' | 'sigma-only' | 'pi-only' | 'lone-pairs-only';
  /** How the molecule is drawn: balls on thin bonds, sticks coloured by
   *  their atoms (rounded joints, no balls), or van der Waals spheres. */
  representation: 'ball-and-stick' | 'stick' | 'space-filling';
  highlightPiSystems: boolean;
  /** Which MO of the Delocalized ladder on screen is drawn over the molecule (null = none) — what clicking a
   *  level does. */
  moIndex: number | null;
  /** The MO panel's view: the energy ladder, or the localized orbitals
   *  (Pipek–Mezey). Only one of the two selections draws at a time. */
  orbitalView: 'delocalized' | 'localized';
  /** Whether the Delocalized view shows the orbitals of `method`, as the other
   *  views do, or extended Hückel's (the textbook picture), which only it
   *  has. */
  ladderFrom: 'method' | 'eh';
  /** How the Localized view localizes: the Lewis structure as drawn, made
   *  into orbitals the NBO way, with the donor–acceptor energies E(2) between
   *  them (lewis-orbitals.ts) — the default, decided with the user 2026-10-19
   *  — or Pipek–Mezey (the orbitals find their own bonds and lone pairs,
   *  tails and all), which also stands in when the drawing has no Lewis
   *  orbitals. */
  localizeMethod: 'pipek-mezey' | 'lewis';
  /** For an open shell's orbitals — the ladder or GFN2's localized list —
   *  which spin channel is listed. */
  moSpin: 'alpha' | 'beta';
  /** Which vibration is animated (an index into ctx.vibrations), or null. */
  vibrationIndex: number | null;
  /** Which localized orbitals are drawn over the molecule, in the order they
   *  were picked (empty = none). More than one is the hyperconjugation
   *  picture: a filled orbital and the empty one it reaches into, each with
   *  its own phase colours. */
  localizedSelection: number[];
  /** The atoms and bonds drawn — the view's choice, not a control: VSEPR
   *  leaves them out, since its lobes trace the skeleton. A molecule with an
   *  element outside the valence model shows them in any view (rebuild.ts). */
  showAtoms: boolean;
  /** The view on screen: the π clouds are the VSEPR view's alone, the axial
   *  and equatorial marks the Structure view's */
  modelView: ModelView;
  /** VSEPR/hybrid orbitals visible (the VSEPR view's checkbox). The MO
   *  picture takes precedence: an MO and the hybrid lobes are two different
   *  answers to the same question, so they never draw together. */
  showOrbitals: boolean;
  /** The ESP surface, on the chosen method's density. */
  showEsp: boolean;
  /** Whose density the Charge Model view shows, and how the labels divide it
   *  into charges (see Method and ChargeSet). */
  method: Method;
  chargeSet: ChargeSet;
  /** ESP surface translucency — 0.05..0.95 (1 − opacity reads as see-through). */
  espOpacity: number;
  /** Draw a selected MO as one continuous isosurface (default) rather than as
   *  the individual atomic orbitals it is built from. */
  smoothMo: boolean;
  /** Opacity of the MO picture (both views) — 0.15..0.9. */
  moOpacity: number;
  /** The kinds of symmetry element drawn, by label ('σd', 'C₂′'), in the
   *  order they were picked: none until the reader picks one, as the
   *  localized orbitals. A hover shows a kind without picking it. */
  symmetrySelection: string[];
  /** Which nucleus the Structure view's NMR list shows. */
  nmrNucleus: 'H' | 'C';
  /** The ¹H and ¹³C environments drawn, by OpenChemLib's id — the same in
   *  every conformer, so a pick outlasts a turned bond. None until picked. */
  nmrSelection: string[];
  /** Whether the view on screen draws them: the Structure view only, since
   *  a playing vibration would carry the atoms out of their halos. */
  showNmr: boolean;
  /** The stereocentres and stereogenic bonds marked, by their keys (the same
   *  in every conformer). None until picked. */
  stereoSelection: string[];
  /** Whether the view on screen draws their marks: the Structure view only,
   *  as the NMR halos. */
  showStereo: boolean;
  /** Which quantity the level control sets: the fraction of the orbital's own
   *  weight the surface encloses (the default — the only setting that means
   *  the same thing on every orbital and element), or an absolute amplitude in
   *  true Slater units, which is how another program's picture is reproduced. */
  isoMode: 'percentile' | 'absolute';
  /** Absolute level for the molecular view (bohr^-3/2). */
  moIsovalue: number;
  /** Absolute level for the localized view. */
  localizedIsovalue: number;
  /** Percentile level for the molecular view, 0..1. */
  moPercentile: number;
  /** Percentile level for the localized view. */
  localizedPercentile: number;
}

/**
 * The level the control shows for the view on stage. Both modes keep their own
 * value per view; switching modes does not carry a number across, because a
 * percentile and an amplitude are different quantities and a carried number
 * would mean something else on arrival.
 */
export function activeIsoValue(display: DisplaySettings): number {
  const localized = display.orbitalView === 'localized';
  if (display.isoMode === 'percentile') {
    return localized ? display.localizedPercentile : display.moPercentile;
  }
  return localized ? display.localizedIsovalue : display.moIsovalue;
}

/** Write a new level for the view on stage, into the active mode's field. */
export function setActiveIsoValue(display: DisplaySettings, value: number): void {
  const localized = display.orbitalView === 'localized';
  if (display.isoMode === 'percentile') {
    if (localized) display.localizedPercentile = value;
    else display.moPercentile = value;
  } else if (localized) {
    display.localizedIsovalue = value;
  } else {
    display.moIsovalue = value;
  }
}

/**
 * The localized orbitals the Localized view lists, and where they came from:
 * GFN2-xTB's (one spin channel of an open shell), Hartree–Fock's or ωB97X-D's
 * when that method is chosen, or extended Hückel's when GFN2 has none to give.
 */
export interface LocalizedList {
  source: Method | 'eh';
  /** Pipek–Mezey's orbitals, or the drawn Lewis structure's (NBO-style). */
  method: 'pipek-mezey' | 'lewis';
  spin: 'alpha' | 'beta' | null;
  basis: BasisFunction[];
  /** Classified and ordered; null when the filling is not settled — no list
   *  rather than a wrong one (the panel says why). */
  orbitals: LocalizedOrbital[] | null;
  /** ⟨φᵢ|F|φⱼ⟩ in eV between the orbitals above, in their order (fock-couplings.ts);
   *  null with them. */
  couplings: number[][] | null;
  /** The Lewis structure's E(2) in eV, filled orbital ↔ empty one, both ways
   *  round; null for Pipek–Mezey, whose filled and empty orbitals do not mix. */
  donation: number[][] | null;
  /** The share of the electrons the Lewis orbitals hold, 0–1; null for Pipek–Mezey. */
  lewisShare: number | null;
  /** How many Rydberg orbitals (d; an alkali metal's p; in a larger basis, a
   *  second 2p) the Lewis set holds and does not list. */
  rydbergs: number;
  /** Why the drawn structure could not be made into Lewis orbitals, or null.
   *  On a Pipek–Mezey list: it is standing in for the Lewis one, and why. */
  refusal: string | null;
  /** What it was localized from — a GFN2 ladder, Hartree–Fock's orbitals or
   *  the EH result. */
  from: { overlap: number[][] | null };
}

/** What an orbital surface on screen is, for the hover tooltip (ui/tooltip.ts):
 *  a localized orbital by its place in its list, or a canonical MO with what
 *  the ladder says of it. Set on the meshes when they are drawn. */
export type OrbitalTag =
  | { kind: 'localized'; list: LocalizedList; index: number; overlap: number[][] | null }
  | {
    kind: 'canonical';
    /** 1-based, as the ladder numbers it */
    number: number;
    energy: number;
    label: string | null;
    frontier: 'HOMO' | 'LUMO' | null;
    coefficients: number[];
    basis: BasisFunction[];
    overlap: number[][] | null;
  };

/** Whose electronic energy the thermochemistry stands on; `pending` while that
 *  method's run is on, or waits for the reader's go-ahead, and GFN2-xTB's is
 *  there in its place. */
export interface EnergySource { method: Method; pending: boolean }

export interface SceneContext {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  controls: TrackballControls;
  moleculeGroup: THREE.Group;
  orbitalGroup: THREE.Group;
  labelGroup: THREE.Group;
  orbitalLabelGroup: THREE.Group;
  piSystemGroup: THREE.Group;
  dipoleGroup: THREE.Group;
  espGroup: THREE.Group;
  /** The selected orbitals' surfaces or lobes (see display.moIndex and
   *  display.localizedSelection). */
  moGroup: THREE.Group;
  /** The symmetry elements' discs, axes and centre (render/symmetry-elements.ts). */
  symmetryGroup: THREE.Group;
  /** The elements of the structure on screen, found once when first shown
   *  and paired with their molecule, like the GFN2 bundles. */
  symmetry: { molecule: Molecule; elements: SymmetryElements } | null;
  /** The halos of the NMR environments (render/nmr-environments.ts). */
  nmrGroup: THREE.Group;
  /** The ¹H and ¹³C environments of the structure on screen, paired with it;
   *  null inside when OpenChemLib could not read it. Filled by the Structure
   *  panel once OpenChemLib has loaded (ui/nmr-panel.ts). */
  nmr: { molecule: Molecule; environments: NmrEnvironments | null } | null;
  /** The rings and labels of the stereodescriptors (render/stereodescriptors.ts). */
  stereoGroup: THREE.Group;
  /** R/S and E/Z of the structure on screen, paired with it; filled by the
   *  Structure panel once OpenChemLib has read it (ui/stereo-panel.ts). */
  stereo: { molecule: Molecule; descriptors: Stereodescriptors | null } | null;
  atomRig: { key: THREE.DirectionalLight; fill: THREE.DirectionalLight; rim: THREE.DirectionalLight };
  display: DisplaySettings;
  currentMolecule?: Molecule;
  atomOrbitals: AtomOrbitals[] | null;
  /** The dipole of the density on display. */
  dipole: DipoleResult | null;
  /** What GFN2's single point at the displayed geometry knows — charges,
   *  Wiberg bond orders, spin, the full dipole, the orbitals. Paired with its
   *  molecule: buildScene drops the bundle when it does not describe the one
   *  on screen, so a stale one is never read. */
  gfn2Properties: { molecule: Molecule; properties: Gfn2Properties } | null;
  /** That single point, asked for the molecule on screen once: pending while
   *  it runs, failed (with why) when the engine could not treat it — the
   *  Charge Model view then says there are none. */
  gfn2PropertiesRequest: {
    molecule: Molecule; status: 'pending' | 'failed'; reason?: string;
    /** Settles when the run does, either way — for whoever must wait on it (the SDF export). */
    done?: Promise<void>;
  } | null;
  /** Hartree–Fock's and ωB97X-D's orbital ladders, each built once from its
   *  run. */
  def2Ladders: Partial<Record<Def2Method, { result: Def2SinglePoint; ladders: OrbitalLadders }>>;
  /** GFN2's orbital ladders, built once from `gfn2Properties` (irrep labels
   *  cost a symmetry detection). */
  gfn2Ladders: { properties: Gfn2Properties; ladders: OrbitalLadders | null } | null;
  /** Orbital surfaces asked of an engine's worker and not yet back, by mesh key. */
  surfaceRequests: Set<string>;
  /** GFN2's ESP for the single point `key` names: the exact potential on its
   *  density surface. */
  gfn2Esp: { key: number; exact: EspSurfaceData } | null;
  /** That surface, asked of the worker: the key it was asked for, and whether
   *  it failed. */
  gfn2EspRequest: { key: number; failed: boolean } | null;
  /** GFN2's CHELPG and CM5 charges for the single point `key` names, built in
   *  the worker when they are first shown. */
  gfn2ChargeSets: { key: number; sets: Gfn2ChargeSets } | null;
  /** Those charges, asked of the worker, and whether that failed. */
  gfn2ChargeSetsRequest: { key: number; failed: boolean } | null;
  /** The Hartree–Fock and ωB97X-D single points of the structure on screen,
   *  each with its ESP surface ready to draw. Run on request
   *  (ui/def2-panel.ts) and kept for the structure's life, so the two can be
   *  compared at a click. */
  def2: Partial<Record<Def2Method, { molecule: Molecule; result: Def2SinglePoint; esp: EspSurfaceData | null }>>;
  /** Why a method's single point could not be had for this molecule; GFN2's
   *  charges, and its localized orbitals, stand in. */
  /** `again`: nothing to do with the molecule, so it can be tried again. */
  def2Failed: Partial<Record<Def2Method, { molecule: Molecule; reason: string; again: boolean }>>;
  /** Extracted isosurfaces, keyed by orbital and level (`mo:<index>@…`,
   *  `localized:<index>@…`, `gfn2:<run>:<orbital>@…`,
   *  `hf:<run>:<orbital>@…`, `wb97xd:…`). Each costs ~50 ms to
   *  extract, and the same orbital can be picked, dropped and
   *  picked again while comparing orbitals — so they are kept until the
   *  isovalue or the molecule changes. */
  moSurfaces: Map<string, MoSurfaceData>;
  /** Evaluated fields, keyed by the orbital — the half of the surface that
   *  does not depend on the level, so a level change re-marches a field that
   *  is already in hand (see computeMoField). */
  moFields: Map<string, MoFieldData>;
  /** Cached extended-Hückel result for the current molecule (computed once in
   *  buildScene); null when an element is outside the parameter table. */
  ehResult: ExtendedHuckelResult | null;
  /** The Localized view's list, built on first ask from the orbitals it names
   *  (see localizedOnScreen) and kept until they change. */
  localized: LocalizedList | null;
  /** Every localized list built for this molecule — both spin channels of an
   *  open shell — so switching back is instant. */
  localizedLists: LocalizedList[];
  rerender: () => void;
  /** Draw the scene on the next animation frame. Frames are drawn on demand
   *  (see initScene): whatever changes the scene outside a rebuild or an
   *  input event must ask for one. */
  requestRender: () => void;
  /** Called when the GFN2 single point lands — its orbitals are the ladder's
   *  GFN2 rows and the Localized view's list, which waited for it. */
  onGfn2Orbitals: () => void;
  /** A Hartree–Fock or ωB97X-D single point landed, or could not be had: the
   *  Localized view, waiting on its orbitals, fills in. */
  onDef2Orbitals: () => void;
  /** GFN2-xTB's harmonic vibrations for the structure on screen — only when
   *  that structure is GFN2's own minimum (a fetched conformer is not one, so
   *  its "frequencies" would be meaningless). Paired with its molecule. */
  vibrations: { molecule: Molecule; modes: NormalMode[] } | null;
  /** Why optimising the structure on screen would not give a minimum of the
   *  molecule drawn — a held structure, or GFN2's set-aside result shown on
   *  request — paired with its molecule; the Thermo view refuses with it. */
  noMinimum: { molecule: Molecule; reason: string } | null;
  /** Called whenever the vibrations are synced with the structure on screen:
   *  their thermochemistry (null until the structure has both vibrations and
   *  GFN2's energy) and the modes — the Thermo view's panel draws them. */
  onVibrations: (thermochemistry: Thermochemistry | null, modes: NormalMode[] | null, from: EnergySource) => void;
  /** The same thermochemistry, kept for the Thermo view's hover. */
  thermochemistry: Thermochemistry | null;
  /** Called on every animation frame (the vibration drives it), or null.
   *  While it is set, frames are drawn continuously. */
  frame: { onFrame: ((now: number) => void) | null };
  /** Called at the end of buildScene, i.e. when a new molecule is in the
   *  scene — panels that read per-molecule data (the MO ladder) redraw here
   *  rather than polling or guessing. */
  onSceneBuilt: () => void;
  teardown: () => void;
  autoRotate: boolean;
  setAutoRotate: (on: boolean) => void;
}

export function initScene(container: HTMLElement): SceneContext {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xffffff);
  const camera = new THREE.PerspectiveCamera(75, container.clientWidth / container.clientHeight, 0.1, 1000);
  camera.position.z = 5;

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(container.clientWidth, container.clientHeight);
  container.appendChild(renderer.domElement);
  const axisLegend = createAxisLegend(container);

  const controls = new TrackballControls(camera, renderer.domElement);
  controls.rotateSpeed = 3.0;
  controls.zoomSpeed = 1.2;
  controls.panSpeed = 0.8;

  // Auto-rotate stops on first user interaction
  controls.addEventListener('start', () => {
    autoRotate = false;
  });

  const light = new THREE.AmbientLight(0xffffff, 0.5);
  scene.add(light);
  const directionalLight = new THREE.DirectionalLight(0xffffff, 0.8);
  directionalLight.position.set(1, 1, 1);
  scene.add(directionalLight);

  // Atom-only studio rig, dark until an atom style turns it on.  Layer 1
  // keeps it off the orbitals and bonds.
  const atomRig = {
    key: new THREE.DirectionalLight(0xffffff, 0),
    fill: new THREE.DirectionalLight(0xffffff, 0),
    rim: new THREE.DirectionalLight(0xffffff, 0),
  };
  atomRig.key.position.set(2, 3, 4);
  atomRig.fill.position.set(-2, -3, 2);
  atomRig.rim.position.set(-3, 2, -4);
  for (const lamp of [atomRig.key, atomRig.fill, atomRig.rim]) {
    lamp.layers.set(ATOM_LAYER);
    scene.add(lamp);
  }
  // Atom meshes of the lit styles render on layer 1; the camera must see it.
  camera.layers.enable(ATOM_LAYER);

  const moleculeGroup = new THREE.Group();
  moleculeGroup.visible = false;
  scene.add(moleculeGroup);
  const orbitalGroup = new THREE.Group();
  orbitalGroup.visible = true;
  scene.add(orbitalGroup);
  const labelGroup = new THREE.Group();
  labelGroup.visible = false;
  scene.add(labelGroup);
  const orbitalLabelGroup = new THREE.Group();
  orbitalLabelGroup.visible = false;
  scene.add(orbitalLabelGroup);
  const piSystemGroup = new THREE.Group();
  piSystemGroup.visible = false;
  scene.add(piSystemGroup);
  const dipoleGroup = new THREE.Group();
  // Off by default — a dipole is a thing you ask to see, not the default view.
  dipoleGroup.visible = false;
  scene.add(dipoleGroup);
  const moGroup = new THREE.Group();
  // Nothing to show until an orbital is picked.
  moGroup.visible = false;
  scene.add(moGroup);
  const espGroup = new THREE.Group();
  // Off by default, like the dipole — the ESP surface is a thing you ask to see.
  espGroup.visible = false;
  scene.add(espGroup);
  const symmetryGroup = new THREE.Group();
  symmetryGroup.visible = false;
  scene.add(symmetryGroup);
  const nmrGroup = new THREE.Group();
  nmrGroup.visible = false;
  scene.add(nmrGroup);
  const stereoGroup = new THREE.Group();
  stereoGroup.visible = false;
  scene.add(stereoGroup);

  let autoRotate = false;
  const frame: SceneContext['frame'] = { onFrame: null };

  // Frames are drawn on demand, not at the display's refresh rate: a still
  // picture redrawn sixty times a second kept the GPU process busy with
  // nothing on screen. A frame is asked for when something may have changed
  // — a rebuild, the trackball moving (its own damping included), a resize —
  // and the loop keeps going only while something moves by itself.
  let frameQueued = false;
  function requestRender() {
    if (frameQueued) return;
    frameQueued = true;
    requestAnimationFrame(animate);
  }

  function animate() {
    frameQueued = false;
    frame.onFrame?.(performance.now());
    if (autoRotate) {
      moleculeGroup.rotation.y += 0.005;
      orbitalGroup.rotation.y += 0.005;
      labelGroup.rotation.y += 0.005;
      orbitalLabelGroup.rotation.y += 0.005;
      piSystemGroup.rotation.y += 0.005;
      dipoleGroup.rotation.y += 0.005;
      espGroup.rotation.y += 0.005;
      moGroup.rotation.y += 0.005;
      symmetryGroup.rotation.y += 0.005;
      nmrGroup.rotation.y += 0.005;
      stereoGroup.rotation.y += 0.005;
    }
    // fires 'change' while the camera is still moving, which asks for the next frame
    controls.update();
    // Forward-push the atom labels against the (moved) camera. The dipole
    // group is all meshes (its δ+ tail cross is geometry, not a sprite), so it
    // needs no per-frame push.
    updateLabels(labelGroup, camera);
    renderer.render(scene, camera);
    axisLegend.update(camera, moleculeGroup, moleculeGroup.children.length > 0);
    if (autoRotate || frame.onFrame) requestRender();
  }
  controls.addEventListener('change', requestRender);
  requestRender();

  // The catch-all: any input anywhere on the page may change the scene — a
  // control, a hover highlight, a drag on the canvas — so it earns a frame.
  // Rebuilds ask for their own (rebuild.ts); this covers what changes the
  // scene directly from an event handler.
  const INPUT_EVENTS = ['pointerdown', 'pointermove', 'pointerup', 'wheel', 'keydown', 'keyup', 'click', 'input', 'change'];
  for (const type of INPUT_EVENTS) document.addEventListener(type, requestRender, { capture: true, passive: true });
  document.addEventListener('visibilitychange', requestRender);

  // The canvas follows its container's box, not the window: docking the
  // sketcher or the inspector, or dragging the splitter, resizes the scene
  // with the window unchanged, and a canvas left at its old size leaves a
  // dead strip that the picking (sized to the container) no longer matches.
  const handleResize = () => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (w === 0 || h === 0) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    // resizing clears the canvas, so the picture must be drawn again
    renderer.setSize(w, h);
    requestRender();
  };
  const containerResize = new ResizeObserver(handleResize);
  containerResize.observe(container);

  const teardown = () => {
    containerResize.disconnect();
    for (const type of INPUT_EVENTS) document.removeEventListener(type, requestRender, { capture: true });
    document.removeEventListener('visibilitychange', requestRender);
  };

  return {
    scene, camera, renderer, controls, moleculeGroup, orbitalGroup, labelGroup, orbitalLabelGroup, piSystemGroup, dipoleGroup, espGroup, moGroup, symmetryGroup, symmetry: null, nmrGroup, nmr: null, stereoGroup, stereo: null, atomRig,
    display: {
      atomScale: 1, bondScale: 1, labelMode: 'atom', labelChoice: 'view', axialLabels: false, orbitalPreset: 'metallic', atomStyle: 'glossy', bgColor: '#ffffff',
      colors: { scheme: 'element', sigma: [0, 0, 1], pi: [0.58, 0.7, 1], lonePair: [0.1, 0.7, 1] },
      viewPreset: 'all',
      representation: 'ball-and-stick',
      highlightPiSystems: false,
      moIndex: null,
      orbitalView: 'delocalized',
      ladderFrom: 'method',
      moSpin: 'alpha',
      localizeMethod: 'lewis',
      vibrationIndex: null,
      localizedSelection: [],
      showAtoms: true,
      modelView: 'structure',
      showOrbitals: true,
      showEsp: false,
      method: 'gfn2',
      chargeSet: 'chelpg',
      espOpacity: 0.5,
      smoothMo: true,
      moOpacity: 0.85,
      symmetrySelection: [],
      nmrNucleus: 'H',
      nmrSelection: [],
      showNmr: true,
      stereoSelection: [],
      showStereo: true,
      isoMode: 'percentile',
      moIsovalue: MO_SURFACE_ISOVALUE,
      localizedIsovalue: LOCALIZED_ISOVALUE,
      moPercentile: MO_SURFACE_PERCENTILE,
      localizedPercentile: LOCALIZED_PERCENTILE,
    },
    atomOrbitals: null,
    dipole: null,
    gfn2Properties: null,
    gfn2PropertiesRequest: null,
    gfn2Ladders: null,
    surfaceRequests: new Set(),
    gfn2Esp: null,
    gfn2EspRequest: null,
    gfn2ChargeSets: null,
    def2: {},
    def2Failed: {},
    def2Ladders: {},
    gfn2ChargeSetsRequest: null,
    moSurfaces: new Map(),
    moFields: new Map(),
    ehResult: null,
    localized: null,
    localizedLists: [],
    rerender: () => {},
    requestRender,
    vibrations: null,
    noMinimum: null,
    onVibrations: () => {},
    thermochemistry: null,
    frame,
    onSceneBuilt: () => {},
    onGfn2Orbitals: () => {},
    onDef2Orbitals: () => {},
    teardown,
    get autoRotate() { return autoRotate; },
    setAutoRotate: (on: boolean) => { autoRotate = on; requestRender(); },
  };
}
