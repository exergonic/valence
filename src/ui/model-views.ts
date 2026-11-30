/**
 * The model views: the bare structure, then one button per model of bonding
 * the app can draw, and the inspector on the right that holds that model's
 * controls and nothing else.
 *
 *   Structure    — the atoms and bonds alone, element labels (the view the app
 *                  opens on: a lesson about a shape, a bond length or an angle
 *                  wants nothing drawn over the atoms — asked for 2026-11-04),
 *                  and the tools that bear on the geometry itself: measure,
 *                  the spin and Refine, the build's two switches
 *   VSEPR        — the hybrid orbitals and lone pairs alone, element labels
 *   Charge Model — the atoms, their partial charges, the ESP surface, the dipole
 *   Localized    — the atoms, numbered labels (C1, H7), the orbital list
 *                  with its highest occupied orbital drawn
 *   Delocalized  — the atoms, numbered labels, the MO ladder (GFN2-xTB's by
 *                  default, extended Hückel's beside it)
 *                  with the HOMO drawn
 *   Thermo       — the atoms, the slowest vibration playing, and the
 *                  thermochemistry those vibrations give (thermo-panel.ts)
 *
 * A view is a mode, not a one-off preset: it stays selected while the user
 * adjusts its controls, because the inspector shows that view's controls —
 * clearing the selection would leave the panel naming nothing. Choosing a view
 * sets its picture by driving the existing controls (the same checkboxes and
 * menu entries a user would pick, their own handlers doing the rest), so there
 * is one code path per setting. The atoms and bonds have no control: the view
 * alone decides whether they are drawn. An orbital view comes back to what
 * the reader last drew in it (mo-diagram.ts keeps it, by name, through a new
 * structure of the same drawing); a new drawing gets its HOMO.
 */
import type { SceneContext } from '../render';
import type { MoPanel } from './mo-diagram';
import type { ThermoPanel } from './thermo-panel';

export type ModelView = 'structure' | 'vsepr' | 'charge' | 'localized' | 'delocalized' | 'thermo';

interface Preset {
  /** The atoms and bonds drawn (no control: the view decides) */
  atoms: boolean;
  /** The VSEPR hybrid lobes and lone pairs */
  vseprOrbitals: boolean;
  /** 'atom-id' in the orbital views: their lists name the atoms C1, H7 */
  labels: 'atom' | 'atom-id' | 'charge';
  esp: boolean;
  dipole: boolean;
  /** Which orbital list is on stage, if any */
  orbitals: 'none' | 'delocalized' | 'localized';
  title: string;
  blurb: string;
}

const PRESETS: Record<ModelView, Preset> = {
  structure: {
    atoms: true, vseprOrbitals: false, labels: 'atom', esp: false, dipole: false, orbitals: 'none',
    title: 'Structure',
    blurb: 'The atoms where the calculation put them: the shape, the bond lengths and angles.',
  },
  vsepr: {
    atoms: false, vseprOrbitals: true, labels: 'atom', esp: false, dipole: false, orbitals: 'none',
    title: 'VSEPR',
    blurb: 'Count electron domains, choose a hybridization, read off the shape.',
  },
  charge: {
    atoms: true, vseprOrbitals: false, labels: 'charge', esp: true, dipole: true, orbitals: 'none',
    title: 'Charge model',
    blurb: 'Where the electrons sit: partial charges, the potential they make, and the dipole.',
  },
  localized: {
    atoms: true, vseprOrbitals: false, labels: 'atom-id', esp: false, dipole: false, orbitals: 'localized',
    title: 'Localized orbitals',
    blurb: 'The calculated orbitals rearranged into bonds and lone pairs (Pipek–Mezey).',
  },
  delocalized: {
    atoms: true, vseprOrbitals: false, labels: 'atom-id', esp: false, dipole: false, orbitals: 'delocalized',
    title: 'Delocalized orbitals',
    blurb: 'The canonical molecular orbitals, GFN2-xTB’s or extended Hückel’s: each spread over the molecule.',
  },
  thermo: {
    atoms: true, vseprOrbitals: false, labels: 'atom', esp: false, dipole: false, orbitals: 'none',
    title: 'Thermochemistry',
    blurb: 'The molecule never stands still: its vibrations, and the energy, enthalpy, entropy and free energy they give at 298 K.',
  },
};

function setChecked(id: string, checked: boolean): void {
  const box = document.getElementById(id) as HTMLInputElement | null;
  if (!box || box.checked === checked) return;
  box.checked = checked;
  box.dispatchEvent(new Event('change', { bubbles: true }));
}

function setSelected(id: string, value: string): void {
  const select = document.getElementById(id) as HTMLSelectElement | null;
  if (!select || select.value === value) return;
  select.value = value;
  select.dispatchEvent(new Event('change', { bubbles: true }));
}

export function setupModelViews(ctx: SceneContext, moPanel: MoPanel, thermoPanel: ThermoPanel): void {
  const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('#model-views [data-model]'));
  const inspector = document.getElementById('inspector')!;
  const title = document.getElementById('inspector-title')!;
  const railLabel = document.getElementById('inspector-rail-label')!;
  const blurb = document.getElementById('inspector-blurb')!;

  let active: ModelView = 'structure';
  // The orbital views number their atoms, as their lists do. Elsewhere,
  // numbered labels are a reader's choice: once picked, a view that shows
  // element symbols shows them numbered, until plain symbols are picked
  // again. Only the reader's own pick counts (a trusted event) — not an
  // orbital view setting the menu itself.
  let numberedLabels = false;
  document.getElementById('ctrl-label-mode')?.addEventListener('change', (event) => {
    if (!event.isTrusted) return;
    const mode = (event.target as HTMLSelectElement).value;
    if (mode === 'atom-id') numberedLabels = true;
    else if (mode === 'atom') numberedLabels = false;
  });

  const apply = (view: ModelView) => {
    const preset = PRESETS[view];
    active = view;
    // the inspector switches first: the orbital list scrolls its drawn row into
    // view, and a row in a hidden section cannot be scrolled to
    inspector.dataset.view = view;
    title.textContent = preset.title;
    railLabel.textContent = preset.title;
    blurb.textContent = preset.blurb;
    ctx.display.showAtoms = preset.atoms;
    setChecked('ctrl-show-orb', preset.vseprOrbitals);
    setSelected('ctrl-label-mode', preset.labels === 'atom' && numberedLabels ? 'atom-id' : preset.labels);
    setChecked('ctrl-show-esp', preset.esp);
    setChecked('ctrl-show-dipole', preset.dipole);
    // The Structure view's tools (Turn a bond, Measure) and the Thermo view's
    // vibrations: their controls go with the view, so they do not keep running
    // where they cannot be stopped (Thermo's panel stops its own on leaving).
    // A structure turned by hand stays on screen; only the tool goes off, and
    // comes back with the view.
    document.dispatchEvent(new Event(view === 'structure' ? 'structure-tool-resume' : 'structure-tool-off'));
    if (view === 'thermo') thermoPanel.enter();
    else thermoPanel.leave();
    if (preset.orbitals === 'none') {
      // a drawn MO takes the stage over everything else, so it goes too
      moPanel.clearSelections();
      moPanel.setOnStage(false);
    } else {
      moPanel.setOnStage(true);
      moPanel.setView(preset.orbitals);
      moPanel.selectRemembered();
    }
    for (const button of buttons) button.classList.toggle('active', button.dataset.model === view);
    ctx.rerender();
  };

  for (const button of buttons) {
    button.addEventListener('click', () => apply(button.dataset.model as ModelView));
  }

  // The inspector folds to a rail on the right edge (the O key), the mirror of
  // the sketcher's Build rail; the scene takes the room on its own.
  const setFolded = (folded: boolean) => {
    inspector.classList.toggle('collapsed', folded);
  };
  document.getElementById('inspector-collapse')!.addEventListener('click', () => setFolded(true));
  document.getElementById('inspector-rail')!.addEventListener('click', () => setFolded(false));

  // A new structure clears the drawn orbital; under an orbital view, draw the
  // reader's pick again if it is the same drawing, otherwise the HOMO.
  const sceneBuilt = ctx.onSceneBuilt;
  ctx.onSceneBuilt = () => {
    sceneBuilt();
    if (active === 'localized' || active === 'delocalized') moPanel.selectRemembered();
  };

  apply('structure');
}
