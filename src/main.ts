// The themes' typefaces, bundled rather than fetched, so the app works offline
// in a classroom; a browser downloads only the faces the active theme uses.
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import * as THREE from 'three';
import type { SceneContext } from './render';
import { initScene, buildScene, ATOM_LAYER } from './render';
import { mountJsmePanel, toggleJsmeCollapsed, setJsmeCollapsed, snapToSymmetry, showMoleculeHeader, resetGfn2Spin } from './ui/jsme-panel';
import { setupControls, type MeasureTool } from './ui/controls';
import { setupTooltip } from './ui/tooltip';
import { setupContextMenu } from './ui/context-menu';
import { setupMoPanel, type MoPanel } from './ui/mo-diagram';
import { setupModelViews } from './ui/model-views';
import { setupThermoPanel } from './ui/thermo-panel';
import { setupDef2Panel } from './ui/def2-panel';
import { setupTurnPanel } from './ui/turn-panel';
import { setupFlipPanel } from './ui/flip-panel';
import { setupSymmetryPanel } from './ui/symmetry-panel';
import { setupNmrPanel } from './ui/nmr-panel';
import { setupStereoPanel } from './ui/stereo-panel';
import { setupAnnotations } from './ui/annotations';
import { saveViewToFile, loadViewFromFile, buildShareLink, parseShareLink, applyViewState } from './ui/view-state';
import { parseMolBlock, type Molecule } from './mol-parser';
import { withDrawnPositions } from './geometry/drawn-positions';
import { EXAMPLE_GROUPS, EXAMPLES } from './ui/examples';
import { preloadGfn2 } from './geometry/gfn2-refine';
import { setupTheme } from './ui/theme';
import { setupNewVersionNotice } from './ui/new-version';
import { drawInSketcher, setupSketcherToolbar } from './ui/sketcher-toolbar';

function setupSplitter() {
  const splitter = document.getElementById('splitter')!;
  const jsmePanel = document.getElementById('jsme-panel')!;
  let dragging = false;

  splitter.addEventListener('pointerdown', (e) => {
    dragging = true;
    splitter.classList.add('active');
    // A drag starts from a visible panel — undock the sketcher first.
    if (jsmePanel.classList.contains('collapsed')) setJsmeCollapsed(false);
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  });

  splitter.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const w = Math.max(280, Math.min(e.clientX, window.innerWidth - 200));
    jsmePanel.style.width = w + 'px';
    if (window.jsmeApplet) window.jsmeApplet.repaint();
  });

  splitter.addEventListener('pointerup', () => {
    dragging = false;
    splitter.classList.remove('active');
    if (window.jsmeApplet) {
      setTimeout(() => window.jsmeApplet.repaint(), 50);
    }
  });
}

function loadMolecule(ctx: SceneContext, parsed: Molecule, multiplicity = 1): string[] {
  if (parsed.atoms.length === 0) return [];
  // An example is snapped like any rendered structure: its stored coordinates
  // are a little off their point group (benzene's by 0.1 mÅ), which is enough
  // to split a degenerate pair by 0.1 meV — and a split pair is two levels the
  // solver will not rotate into the textbook partners or label as one E set.
  const snapped = snapToSymmetry(parsed);
  // the MOL block cannot carry a multiplicity, so a caller that knows one sets
  // it here (see Example.multiplicity)
  ctx.currentMolecule = multiplicity > 1 ? { ...snapped.molecule, multiplicity } : snapped.molecule;
  buildScene(ctx);
  return snapped.info;
}

function setupExamples(ctx: SceneContext) {
  const dropdown = document.getElementById('examples-dropdown') as HTMLSelectElement;

  // One section per group; each option's value is its index in EXAMPLES,
  // which lists the groups' examples in this same order
  let index = 0;
  for (const group of EXAMPLE_GROUPS) {
    const section = document.createElement('optgroup');
    section.label = group.label;
    for (const example of group.examples) {
      const opt = document.createElement('option');
      opt.value = String(index++);
      opt.textContent = example.name;
      section.appendChild(opt);
    }
    dropdown.appendChild(section);
  }

  dropdown.addEventListener('change', () => {
    const idx = parseInt(dropdown.value);
    if (isNaN(idx)) return;
    const ex = EXAMPLES[idx];
    if (!ex) return;

    resetGfn2Spin();
    // the sketcher shows what the scene shows, rather than the last drawing
    if (window.jsmeApplet) drawInSketcher(window.jsmeApplet, ex.mol);
    const example = parseMolBlock(ex.mol);
    // the sketcher laid the example out afresh, its atoms in the same order:
    // the structure is seen as it lies there
    const sketch = window.jsmeApplet ? parseMolBlock(window.jsmeApplet.molFile()) : null;
    const parsed = sketch?.atoms.length === example.atoms.length
      ? { ...example, atoms: example.atoms.map((a, i) => ({ ...a, drawn: withDrawnPositions(sketch).atoms[i].drawn })) }
      : example;
    const notes = loadMolecule(ctx, parsed, ex.multiplicity ?? 1);
    if (ctx.currentMolecule) {
      // examples are loaded from disk, not PubChem: no record, no warnings;
      // the example's own note is the card's first
      showMoleculeHeader(ctx.currentMolecule, { source: 'example', name: ex.name, info: ex.note ? [ex.note, ...notes] : notes });
    }

    // Reset to the placeholder so the dropdown never reads as the molecule's
    // permanent label and the same example can be picked again.
    dropdown.value = '';
  });
}

function setupKeyboardShortcuts() {
  document.addEventListener('keydown', (e) => {
    // Don't capture when typing in an input
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) return;

    if (e.key === 'Enter') {
      // Trigger render
      document.getElementById('render-btn')?.click();
    } else if (e.key === 'r' || e.key === 'R') {
      // Reset view
      document.getElementById('reset-view-btn')?.click();
    } else if (e.key === 'o' || e.key === 'O') {
      // Fold/unfold the model panel on the right
      const folded = document.getElementById('inspector')?.classList.contains('collapsed');
      document.getElementById(folded ? 'inspector-rail' : 'inspector-collapse')?.click();
    } else if (e.key === 'b' || e.key === 'B') {
      // Dock/undock the sketcher panel
      toggleJsmeCollapsed();
    } else if (e.key === 'p' || e.key === 'P') {
      // Projector mode on/off
      document.getElementById('projector-btn')?.click();
    } else if (e.key === 'Escape') {
      // Close any open dialogs
      document.getElementById('cite-dialog')?.classList.add('hidden');
      document.getElementById('help-dialog')?.classList.add('hidden');
      if (!document.getElementById('settings-drawer')?.classList.contains('hidden')) {
        document.getElementById('settings-close')?.click();
      }
    } else if (e.key >= '1' && e.key <= '9') {
      // Jump to example by number
      const idx = parseInt(e.key) - 1;
      // through the dropdown, so a shortcut loads an example exactly as a pick
      // does — header, multiplicity, snap and all
      const dropdown = document.getElementById('examples-dropdown') as HTMLSelectElement | null;
      if (dropdown && idx < EXAMPLES.length) {
        dropdown.value = String(idx);
        dropdown.dispatchEvent(new Event('change'));
      }
    }
  });
}

/** A click on an atom in the scene: Measure's, in the Structure view; the
 *  Donations table's, in the Localized view (an atom's donations, through
 *  any orbital drawn over it). */
function setupAtomClicks(ctx: SceneContext, measure: MeasureTool, moPanel: MoPanel) {
  const raycaster = new THREE.Raycaster();
  // Atom meshes of the lit styles sit on the atom layer; picking must see them.
  raycaster.layers.enable(ATOM_LAYER);
  const mouse = new THREE.Vector2();
  const container = document.getElementById('canvas-container')!;
  // a drag turns the molecule, and ends in a click the table must not take
  let pressedAt = { x: 0, y: 0 };
  container.addEventListener('pointerdown', (e) => { pressedAt = { x: e.clientX, y: e.clientY }; });
  // a shift-click otherwise stretches a text selection across the panel
  container.addEventListener('mousedown', (e) => { if (e.shiftKey) e.preventDefault(); });

  container.addEventListener('click', (e) => {
    const rect = container.getBoundingClientRect();
    mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(mouse, ctx.camera);

    if (!measure.active) {
      if (Math.hypot(e.clientX - pressedAt.x, e.clientY - pressedAt.y) > 4) return;
      // the atoms alone: a drawn orbital is not in the way of its own atoms
      const atom = raycaster.intersectObjects(ctx.moleculeGroup.children, true)
        .map((hit) => hit.object.userData?.atomIndex as number | undefined)
        .find((index) => index !== undefined);
      if (atom !== undefined) moPanel.chooseAtom(atom, e.shiftKey);
      return;
    }

    // Collect all meshes from molecule and orbital groups
    const objects: THREE.Object3D[] = [];
    ctx.moleculeGroup.children.forEach((c) => objects.push(c));
    ctx.orbitalGroup.children.forEach((c) => objects.push(c));

    const hits = raycaster.intersectObjects(objects, true);
    if (hits.length > 0) {
      const hit = hits[0].object;
      const atomIndex = hit.userData?.atomIndex;
      if (atomIndex !== undefined) {
        measure.addAtom(atomIndex);
      }
    }
  });
}

function setupViewStateUI(ctx: SceneContext, annotations: ReturnType<typeof setupAnnotations>) {
  const saveBtn = document.getElementById('ctrl-save-view')!;
  saveBtn.addEventListener('click', () => {
    if (!ctx.currentMolecule) return;
    saveViewToFile(ctx, annotations.getAnnotations());
  });

  const loadBtn = document.getElementById('ctrl-load-view')!;
  const fileInput = document.getElementById('ctrl-load-view-input') as HTMLInputElement;
  loadBtn.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      await loadViewFromFile(ctx, file, annotations);
    } catch (err) {
      console.error('Failed to load view:', err);
    } finally {
      fileInput.value = '';
    }
  });

  const shareBtn = document.getElementById('ctrl-share-link')!;
  const shareFeedback = document.getElementById('share-feedback')!;
  shareBtn.addEventListener('click', async () => {
    if (!ctx.currentMolecule) return;
    const link = buildShareLink(ctx, annotations.getAnnotations());
    await navigator.clipboard.writeText(link);
    shareFeedback.classList.remove('hidden');
    setTimeout(() => shareFeedback.classList.add('hidden'), 2000);
  });
}

function setupAnnotationsUI(annotations: ReturnType<typeof setupAnnotations>) {
  const addBtn = document.getElementById('ctrl-add-annotation')!;
  addBtn.addEventListener('click', () => annotations.add(50, 40));
  const clearBtn = document.getElementById('ctrl-clear-annotations')!;
  clearBtn.addEventListener('click', () => annotations.clear());
}

async function main() {
  setupNewVersionNotice();
  const ctx = initScene(document.getElementById('canvas-container')!);
  const annotations = setupAnnotations(document.getElementById('canvas-container')!);
  mountJsmePanel(ctx);
  const { measure } = setupControls(ctx);
  // after the controls: a theme sets the scene background through their Background input
  setupTheme(ctx);
  setupSplitter();
  setupExamples(ctx);
  setupTooltip(ctx, document.getElementById('canvas-container')!);
  setupContextMenu(ctx, document.getElementById('canvas-container')!);
  setupSketcherToolbar();
  const moPanel = setupMoPanel(ctx);
  setupModelViews(ctx, moPanel, setupThermoPanel(ctx));
  setupDef2Panel(ctx);
  // after the orbital panel: it chains that panel's hooks for the single point
  setupTurnPanel(ctx);
  setupFlipPanel(ctx);
  setupSymmetryPanel(ctx);
  setupNmrPanel(ctx);
  setupStereoPanel(ctx);
  setupKeyboardShortcuts();
  setupAtomClicks(ctx, measure, moPanel);
  setupViewStateUI(ctx, annotations);
  setupAnnotationsUI(annotations);

  // The GFN2-xTB engine streams in while the user draws, so the first
  // optimisation does not wait on a download. After the page's own load, so
  // it does not compete with the sketcher's assets.
  if (document.readyState === 'complete') preloadGfn2();
  else window.addEventListener('load', () => preloadGfn2(), { once: true });

  // Restore a shared view from the URL hash, if present (#view=<base64url>)
  const state = parseShareLink(window.location.hash);
  if (state) {
    try {
      applyViewState(ctx, state, annotations);
    } catch (err) {
      console.error('Failed to restore shared view:', err);
    }
  }
}

main();
