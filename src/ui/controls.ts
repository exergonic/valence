import * as THREE from 'three';
import type { SceneContext, ColorScheme, AtomStyle } from '../render';
import { frameCamera, syncChargeControls } from '../render';
import { hexToHsv, COLOR_PRESETS } from '../render/color-schemes';
import { kekulizeSmiles } from '../chem/kekulize-smiles';
import { espColor } from '../chem/charge-model/esp';
import { lowestMultiplicity } from '../chem/elements';
import { engineThreads, maxThreads, setEngineThreads } from '../geometry/threads';
import type { Molecule } from '../mol-parser';
import { collectSdfData, sdfDataFields, type SdfField } from './sdf-data';
import { vecSub, vecDot, vecLength, dihedralAngle, type Vec3 } from '../utils/vec3';

/** The Structure view's tools; a click on the molecule goes to the one on. */
export type StructureTool = 'turn' | 'flip' | 'measure';

/** The measuring tool's state, which the canvas click handler (main.ts) adds
 *  picked atoms to. */
export interface MeasureTool {
  readonly active: boolean;
  addAtom(index: number): void;
}

export function setupControls(ctx: SceneContext): { measure: MeasureTool } {
  let rafScheduled = false;
  const rerender = () => {
    if (rafScheduled) return;
    rafScheduled = true;
    requestAnimationFrame(() => {
      rafScheduled = false;
      ctx.rerender();
    });
  };

  // The controls live in two places — the inspector (the active view's) and
  // the settings drawer (everything global) — so they are found by id.

  // ── Settings drawer ──
  const settingsBtn = document.getElementById('settings-btn')!;
  const settingsDrawer = document.getElementById('settings-drawer')!;
  const setSettingsOpen = (open: boolean) => {
    settingsDrawer.classList.toggle('hidden', !open);
    settingsBtn.setAttribute('aria-expanded', String(open));
    settingsBtn.classList.toggle('active', open);
  };
  settingsBtn.addEventListener('click', () => setSettingsOpen(settingsDrawer.classList.contains('hidden')));
  document.getElementById('settings-close')!.addEventListener('click', () => setSettingsOpen(false));

  // ── Projector mode ── one click 140%, the next back; remembered, and
  // applied before the first paint by index.html's head script.
  const projectorBtn = document.getElementById('projector-btn')!;
  projectorBtn.setAttribute('aria-pressed', String(document.documentElement.classList.contains('projector')));
  projectorBtn.addEventListener('click', () => {
    const on = document.documentElement.classList.toggle('projector');
    projectorBtn.setAttribute('aria-pressed', String(on));
    try {
      localStorage.setItem('valence-projector', on ? '1' : '0');
    } catch {
      // private mode or no storage: the mode just won't be remembered
    }
  });

  // Show Orbitals — the checkbox records the intent; visibility is resolved
  // in rebuildDisplay, because a selected MO takes the stage over the
  // VSEPR/hybrid lobes (two answers to the same question).
  const orbToggle = document.querySelector<HTMLInputElement>('#ctrl-show-orb')!;
  ctx.display.showOrbitals = orbToggle.checked;
  orbToggle.addEventListener('change', () => {
    ctx.display.showOrbitals = orbToggle.checked;
    rerender();
  });

  // Dipole arrow — same visibility pattern as the orbital toggle: the arrow
  // is rebuilt per molecule by rebuildDisplay, the checkbox only shows it.
  const dipoleToggle = document.querySelector<HTMLInputElement>('#ctrl-show-dipole')!;
  ctx.dipoleGroup.visible = dipoleToggle.checked;
  dipoleToggle.addEventListener('change', () => {
    ctx.dipoleGroup.visible = dipoleToggle.checked;
  });

  // The ESP surface — rebuilt per molecule by rebuildDisplay; the checkbox
  // shows it and the slider sets the translucency.
  const espToggle = document.querySelector<HTMLInputElement>('#ctrl-show-esp')!;
  espToggle.checked = ctx.display.showEsp;
  espToggle.addEventListener('change', () => {
    ctx.display.showEsp = espToggle.checked;
    rerender();
  });
  // The key beside the slider is drawn from the surface's own colour function,
  // so the two cannot disagree (the ramp is linear in RGB between its stops).
  const espKey = document.querySelector<HTMLElement>('.esp-scale');
  if (espKey) espKey.style.background = `linear-gradient(90deg, ${[-1, 0, 1].map((t) => `rgb(${espColor(t).join(', ')})`).join(', ')})`;
  const espOpacity = document.querySelector<HTMLInputElement>('#ctrl-esp-opacity')!;
  espOpacity.value = String(ctx.display.espOpacity);
  espOpacity.addEventListener('input', () => {
    ctx.display.espOpacity = parseFloat(espOpacity.value);
    rerender();
  });

  // Charge Model — whose density, and how the labels divide it into charges.
  // The run a method needs is def2-panel.ts's, which listens to the same buttons.
  for (const button of document.querySelectorAll<HTMLButtonElement>('#charge-method-row [data-method]')) {
    button.addEventListener('click', () => {
      ctx.display.method = button.dataset.method as SceneContext['display']['method'];
      rerender();
    });
  }
  for (const button of document.querySelectorAll<HTMLButtonElement>('#charge-set-row [data-charge-set]')) {
    button.addEventListener('click', () => {
      ctx.display.chargeSet = button.dataset.chargeSet === 'cm5' ? 'cm5' : 'chelpg';
      rerender();
    });
  }
  syncChargeControls(ctx);

  // Labels, under Settings: as each view sets them, or one kind in every view
  const labelModeSelect = document.querySelector<HTMLSelectElement>('#ctrl-label-mode')!;
  labelModeSelect.addEventListener('change', () => {
    ctx.display.labelChoice = labelModeSelect.value as SceneContext['display']['labelChoice'];
    ctx.rerender();
  });
  const axialToggle = document.querySelector<HTMLInputElement>('#ctrl-axial-labels')!;
  axialToggle.addEventListener('change', () => {
    ctx.display.axialLabels = axialToggle.checked;
    ctx.rerender();
  });

  // Atom Scale — drives the ball-and-stick spheres and the bond cylinders.
  // Orbital lobes intentionally do NOT scale here: their size is the
  // covalent radius (hybrid-orbitals.ts: the covalent radius + 0.2 Å),
  // which sets the lobe length so lobes overlap bonds at the right
  // atomic centers. Making them track this slider would decouple the
  // lobes from the bond endpoints.
  const atomScale = document.querySelector<HTMLInputElement>('#ctrl-atom-scale')!;
  atomScale.addEventListener('input', () => {
    ctx.display.atomScale = parseFloat(atomScale.value);
    rerender();
  });

  // Bond Scale — drives only the cylinders; atoms and lobes are independent.
  const bondScale = document.querySelector<HTMLInputElement>('#ctrl-bond-scale')!;
  bondScale.addEventListener('input', () => {
    ctx.display.bondScale = parseFloat(bondScale.value);
    rerender();
  });

  // Threads — the engine's, from its next calculation on. Where the page may
  // have only one, the slider says so instead of moving.
  const threads = document.querySelector<HTMLInputElement>('#ctrl-threads')!;
  const threadsShown = document.getElementById('threads-shown')!;
  const showThreads = () => { threadsShown.textContent = `${threads.value} of ${threads.max}`; };
  threads.max = String(maxThreads());
  threads.value = String(engineThreads());
  threads.disabled = maxThreads() === 1;
  document.getElementById('threads-note')!.textContent = maxThreads() === 1
    ? 'This site or browser allows the engine one thread.'
    : 'Used from the next calculation on.';
  showThreads();
  threads.addEventListener('input', () => {
    setEngineThreads(parseInt(threads.value, 10));
    showThreads();
  });

  // Representation: ball and stick, stick, or space-filling
  const representationButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('#ctrl-representation [data-representation]'));
  for (const button of representationButtons) {
    button.addEventListener('click', () => {
      ctx.display.representation = button.dataset.representation as SceneContext['display']['representation'];
      syncRepresentationControl(ctx);
      ctx.rerender();
    });
  }

  // Auto-rotate toggle
  const autoRotateToggle = document.querySelector<HTMLInputElement>('#ctrl-auto-rotate')!;
  autoRotateToggle.addEventListener('change', () => {
    ctx.setAutoRotate(autoRotateToggle.checked);
  });

  // π system highlighting toggle
  const highlightPiToggle = document.querySelector<HTMLInputElement>('#ctrl-highlight-pi')!;
  highlightPiToggle.addEventListener('change', () => {
    ctx.display.highlightPiSystems = highlightPiToggle.checked;
    ctx.rerender();
  });

  // Pedagogical view presets (All / σ-only / π-only / LP-only)
  const viewPresetBtns = document.querySelectorAll<HTMLButtonElement>('.view-preset-btn[data-preset]');
  viewPresetBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      viewPresetBtns.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      ctx.display.viewPreset = btn.dataset.preset as 'all' | 'sigma-only' | 'pi-only' | 'lone-pairs-only';
      ctx.rerender();
    });
  });

  // Atom and orbital looks.  Both go through buildScene, which applies the
  // atom lighting before it rebuilds the meshes.
  const atomStyleSelect = document.querySelector<HTMLSelectElement>('#ctrl-atom-style')!;
  atomStyleSelect.value = ctx.display.atomStyle;
  atomStyleSelect.addEventListener('change', () => {
    ctx.display.atomStyle = atomStyleSelect.value as AtomStyle;
    rerender();
  });

  const orbitalStyleSelect = document.querySelector<HTMLSelectElement>('#ctrl-orbital-style')!;
  orbitalStyleSelect.value = ctx.display.orbitalPreset;
  orbitalStyleSelect.addEventListener('change', () => {
    ctx.display.orbitalPreset = orbitalStyleSelect.value as 'glass' | 'glossy' | 'matte' | 'metallic';
    rerender();
  });

  // Background presets
  const bgBtns = document.querySelectorAll<HTMLButtonElement>('.bg-btn')!;
  const bgCustom = document.querySelector<HTMLInputElement>('#ctrl-bg-custom')!;
  const setBg = (hex: string) => {
    ctx.display.bgColor = hex;
    ctx.scene.background = new THREE.Color(hex);
    bgCustom.value = hex;
    bgBtns.forEach((b) => b.classList.toggle('active', b.dataset.bg === hex));
  };
  bgBtns.forEach((btn) => {
    btn.addEventListener('click', () => setBg(btn.dataset.bg!));
  });
  bgCustom.addEventListener('input', () => {
    setBg(bgCustom.value);
  });

  // ── Color scheme presets ──

  const csBtns = document.querySelectorAll<HTMLButtonElement>('.cs-btn')!;
  const csCustom = document.getElementById('cs-custom')!;
  const applyScheme = (scheme: ColorScheme) => {
    ctx.display.colors.scheme = scheme;
    if (scheme !== 'custom') {
      const p = COLOR_PRESETS[scheme];
      ctx.display.colors.sigma = p.sigma.slice() as [number,number,number];
      ctx.display.colors.pi = p.pi.slice() as [number,number,number];
      ctx.display.colors.lonePair = p.lonePair.slice() as [number,number,number];
    }
    csBtns.forEach((b) => b.classList.toggle('active', b.dataset.cs === scheme));
    csCustom.classList.toggle('hidden', scheme !== 'custom');
    rerender();
  };

  csBtns.forEach((btn) => {
    btn.addEventListener('click', () => applyScheme(btn.dataset.cs as ColorScheme));
  });

  // ── Custom color pickers ──

  function updateColor(cIdx: number) {
    const channel = csCustom.querySelectorAll('.cs-channel')[cIdx] as HTMLElement;
    const picker = channel.querySelector<HTMLInputElement>('.cs-color')!;
    const hex = parseInt(picker.value.slice(1), 16);
    const [h, s, v] = hexToHsv(hex);

    const key = ['sigma', 'pi', 'lonePair'][cIdx] as 'sigma' | 'pi' | 'lonePair';
    ctx.display.colors[key] = [h, s, v];
    rerender();
  }

  csCustom.querySelectorAll<HTMLInputElement>('.cs-color').forEach((picker, idx) => {
    picker.addEventListener('input', () => updateColor(idx));
  });

  // ── Export ──

  // Export PNG
  const exportBtn = document.getElementById('ctrl-export-png')!;
  exportBtn.addEventListener('click', async () => {
    downloadBlob(await capturePng(ctx), 'molecule.png');
  });

  // Export SDF
  const exportSdf = document.getElementById('ctrl-export-sdf')!;
  exportSdf.addEventListener('click', () => {
    if (!ctx.currentMolecule) return;
    void sdfWithData(ctx).then((sdf) => {
      if (sdf) downloadFile(sdf, 'molecule.sdf', 'chemical/x-mol');
    });
  });

  // Export XYZ
  const exportXyz = document.getElementById('ctrl-export-xyz')!;
  exportXyz.addEventListener('click', () => {
    if (!ctx.currentMolecule) return;
    const xyz = moleculeToXYZ(ctx.currentMolecule);
    downloadFile(xyz, 'molecule.xyz', 'chemical/x-xyz');
  });

  // Copy SMILES — run through the Kekulizer so the exported string matches
  // what is actually rendered/fetched (JSME's raw output can be aromatic
  // lower-case, e.g. "c1ccc1" for cyclobutadiene, which other tools resolve
  // to the wrong compound).
  const copySmilesBtn = document.getElementById('ctrl-copy-smiles')!;
  const clipboardFeedback = document.getElementById('clipboard-feedback')!;
  copySmilesBtn.addEventListener('click', async () => {
    const raw = window.jsmeApplet?.smiles();
    if (!raw) return;
    const smiles = await kekulizeSmiles(raw);
    await navigator.clipboard.writeText(smiles);
    clipboardFeedback.classList.remove('hidden');
    setTimeout(() => clipboardFeedback.classList.add('hidden'), 2000);
  });

  // ── The Structure view's tools: one at a time, so a click on the molecule
  // has one meaning. Pressing the tool that is on turns it off.
  const toolButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-structure-tool]')];
  const setTool = (tool: StructureTool | null) => {
    for (const button of toolButtons) {
      const on = button.dataset.structureTool === tool;
      button.classList.toggle('active', on);
      button.setAttribute('aria-pressed', String(on));
    }
    document.getElementById('turn-tool')!.classList.toggle('hidden', tool !== 'turn');
    document.getElementById('flip-tool')!.classList.toggle('hidden', tool !== 'flip');
    document.getElementById('measure-tool')!.classList.toggle('hidden', tool !== 'measure');
    if (tool !== 'measure') clearMeasure();
    document.dispatchEvent(new CustomEvent<StructureTool | null>('structure-tool', { detail: tool }));
  };
  for (const button of toolButtons) {
    button.addEventListener('click', () => {
      const tool = button.dataset.structureTool as StructureTool;
      setTool(button.classList.contains('active') ? null : tool);
    });
  }

  // ── Measure ──
  const measurePoints = document.getElementById('measure-points')!;
  const measureResult = document.getElementById('measure-result')!;
  const measureClear = document.getElementById('ctrl-measure-clear')!;
  let measureAtomIndices: number[] = [];
  function clearMeasure() {
    measureAtomIndices = [];
    measurePoints.innerHTML = '';
    measureResult.innerHTML = '';
    measureClear.classList.add('hidden');
  }

  measureClear.addEventListener('click', clearMeasure);

  const measure: MeasureTool = {
    get active() { return toolButtons.some((b) => b.dataset.structureTool === 'measure' && b.classList.contains('active')); },
    addAtom(index: number) {
      measureAtomIndices.push(index);
      updateMeasureDisplay();
    },
  };

  function updateMeasureDisplay() {
    const mol = ctx.currentMolecule;
    if (!mol) return;
    const pts = measureAtomIndices;
    measurePoints.innerHTML = pts.map((i) => {
      const a = mol.atoms[i];
      return `<div>Point ${pts.indexOf(i) + 1}: ${a.element} (${a.x.toFixed(2)}, ${a.y.toFixed(2)}, ${a.z.toFixed(2)})</div>`;
    }).join('');

    const [a, b, c, d] = pts.slice(0, 4).map((i): Vec3 => [mol.atoms[i].x, mol.atoms[i].y, mol.atoms[i].z]);
    if (pts.length >= 2) {
      measureResult.innerHTML = `Distance: ${vecLength(vecSub(a, b)).toFixed(3)} Å`;
    }
    if (pts.length >= 3) {
      const ba = vecSub(a, b);
      const bc = vecSub(c, b);
      const cos = Math.max(-1, Math.min(1, vecDot(ba, bc) / (vecLength(ba) * vecLength(bc))));
      measureResult.innerHTML += `<br>Angle: ${(Math.acos(cos) * 180 / Math.PI).toFixed(2)}°`;
    }
    if (pts.length >= 4) {
      measureResult.innerHTML += `<br>Dihedral: ${(dihedralAngle(a, b, c, d) * 180 / Math.PI).toFixed(2)}°`;
    }
    measureClear.classList.toggle('hidden', pts.length === 0);
  }

  // ── Cite dialog ──
  const citeBtn = document.getElementById('cite-btn')!;
  const citeDialog = document.getElementById('cite-dialog')!;
  citeBtn.addEventListener('click', () => citeDialog.classList.remove('hidden'));
  document.getElementById('cite-close')!.addEventListener('click', () => citeDialog.classList.add('hidden'));
  citeDialog.addEventListener('click', (e) => { if (e.target === citeDialog) citeDialog.classList.add('hidden'); });

  document.getElementById('cite-copy')!.addEventListener('click', async () => {
    const text = document.getElementById('cite-text')!.textContent || '';
    await navigator.clipboard.writeText(text);
    const btn = document.getElementById('cite-copy')!;
    btn.textContent = 'Copied!';
    setTimeout(() => { btn.textContent = 'Copy to clipboard'; }, 2000);
  });

  // ── Help dialog ──
  const helpBtn = document.getElementById('help-btn')!;
  const helpDialog = document.getElementById('help-dialog')!;
  helpBtn.addEventListener('click', () => helpDialog.classList.remove('hidden'));
  document.getElementById('help-close')!.addEventListener('click', () => helpDialog.classList.add('hidden'));
  document.getElementById('help-ok')!.addEventListener('click', () => helpDialog.classList.add('hidden'));
  helpDialog.addEventListener('click', (e) => { if (e.target === helpDialog) helpDialog.classList.add('hidden'); });

  // leaving the Structure view turns its tool off, and coming back turns it
  // on again (model-views.ts asks)
  let suspended: StructureTool | null = null;
  document.addEventListener('structure-tool-off', () => {
    const on = toolButtons.find((b) => b.classList.contains('active'))?.dataset.structureTool as StructureTool | undefined;
    if (on) suspended = on;
    setTool(null);
  });
  document.addEventListener('structure-tool-resume', () => {
    if (suspended) setTool(suspended);
    suspended = null;
  });

  // ── Reset view ──
  const resetBtn = document.getElementById('reset-view-btn')!;
  resetBtn.addEventListener('click', () => {
    if (ctx.currentMolecule) frameCamera(ctx);
  });

  return { measure };
}

// ── Helpers ──

export function downloadFile(content: string, filename: string, mimeType: string) {
  downloadBlob(new Blob([content], { type: mimeType }), filename);
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * One frame of the live view as a PNG, rendered at 2x so the export is
 * sharper than the window. The canvas is not created with
 * `preserveDrawingBuffer`, so the pixels are read in the same task as the
 * render that produced them — the callback takes a copy, and the drawing
 * buffer is restored to the display size immediately after.
 */
export function capturePng(ctx: SceneContext): Promise<Blob> {
  const w = ctx.renderer.domElement.width;
  const h = ctx.renderer.domElement.height;
  ctx.renderer.setSize(w * 2, h * 2, false);
  ctx.renderer.render(ctx.scene, ctx.camera);
  const png = new Promise<Blob>((resolve, reject) => {
    ctx.renderer.domElement.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('canvas.toBlob returned null'))),
      'image/png',
    );
  });
  ctx.renderer.setSize(w, h, false);
  ctx.renderer.render(ctx.scene, ctx.camera);
  return png;
}

/**
 * The molecule as an SDF record: the V2000 block, then any data fields — the
 * `> <NAME>` blocks after `M  END` (what Valence computed, see sdf-data.ts).
 * A field's value may run over several lines; a blank line ends it in the
 * format, so blank lines inside a value are dropped.
 */
export function moleculeToSDF(
  mol: { atoms: any[]; bonds: any[]; multiplicity?: number },
  fields: SdfField[] = [],
  title = 'Valence export',
): string {
  const lines: string[] = [];
  lines.push(title);
  lines.push('  converter');
  lines.push('');
  lines.push(`${mol.atoms.length.toString().padStart(3)}${mol.bonds.length.toString().padStart(3)}  0  0  0  0  0  0  0  0999 V2000`);
  for (const a of mol.atoms) {
    lines.push(`${a.x.toFixed(4).padStart(10)}${a.y.toFixed(4).padStart(10)}${a.z.toFixed(4).padStart(10)} ${a.element.padStart(3)}  0  0  0  0  0  0  0  0  0  0  0  0`);
  }
  for (const b of mol.bonds) {
    // Drawn wedge/hash rides in the V2000 bond stereo column, columns
    // 10-12: 1 = wedge (up), 6 = hash (down) — exactly the column
    // parseMolBlock reads back, so an export round-trips the
    // stereochemistry instead of flattening it to plain bonds.
    lines.push(`${(b.atom1Index + 1).toString().padStart(3)}${(b.atom2Index + 1).toString().padStart(3)}${b.order.toString().padStart(3)}${(b.stereo ?? 0).toString().padStart(3)}  0  0  0`);
  }
  // Formal charges ride on M  CHG property lines — the V2000 way, and
  // exactly what parseMolBlock reads back (it lets M  CHG override the
  // atom-line charge code, which is also how JSME encodes a drawn ion).
  // The atom block keeps its zero charge columns: one source of truth,
  // and its own code covers only -3..+3.  Up to eight index/charge pairs
  // per line.  Without this a drawn ion exported as a neutral radical.
  const charged = mol.atoms
    .map((a, i) => ({ idx: i + 1, charge: a.charge ?? 0 }))
    .filter((c) => c.charge !== 0);
  for (let i = 0; i < charged.length; i += 8) {
    const chunk = charged.slice(i, i + 8);
    lines.push('M  CHG' + chunk.length.toString().padStart(3)
      + chunk.map((c) => c.idx.toString().padStart(4) + c.charge.toString().padStart(4)).join(''));
  }
  // A drawn radical rides on M  RAD lines the same way: 2, a doublet — one
  // unpaired electron on that atom. A carbene's two dots are 1 or 3, singlet
  // or triplet; the dots do not say which, so it is the spin the structure
  // was computed at. parseMolBlock reads all three back.
  const carbeneRad = (mol.multiplicity ?? 1) >= 3 ? 3 : 1;
  const radicals = mol.atoms.flatMap((a, i) => (a.radical ? [{ idx: i + 1, rad: a.radical === 2 ? carbeneRad : 2 }] : []));
  for (let i = 0; i < radicals.length; i += 8) {
    const chunk = radicals.slice(i, i + 8);
    lines.push('M  RAD' + chunk.length.toString().padStart(3) + chunk.map((r) => r.idx.toString().padStart(4) + r.rad.toString().padStart(4)).join(''));
  }
  lines.push('M  END');
  for (const field of fields) {
    lines.push(`> <${field.name}>`);
    lines.push(...field.value.split('\n').filter((line) => line.trim() !== ''));
    lines.push('');
  }
  lines.push('$$$$');
  return lines.join('\n') + '\n';
}

/**
 * The molecule on screen as SDF with everything Valence computed for it —
 * what the Export button downloads and the right-click copies. Waits for the
 * GFN2 single point and its charge sets if they are still on their way; null
 * when the molecule changed meanwhile.
 */
export async function sdfWithData(ctx: SceneContext): Promise<string | null> {
  const data = await collectSdfData(ctx);
  if (!data) return null;
  return moleculeToSDF(data.molecule, sdfDataFields(data), data.header.name ?? 'Valence export');
}

/**
 * The molecule as XYZ. The format has no place for the charge or the spin,
 * and a program reading it (ORCA, xtb) must be told both, so the comment line
 * states them, as extended-XYZ key=value pairs that ASE and a script both
 * read: the net formal charge, and the multiplicity GFN2 ran at — the
 * structure's own, else the lowest the electron count allows (the worker's
 * rule).
 */
export function moleculeToXYZ(mol: Pick<Molecule, 'atoms' | 'multiplicity'>): string {
  const charge = mol.atoms.reduce((sum, a) => sum + (a.charge ?? 0), 0);
  const multiplicity = mol.multiplicity ?? lowestMultiplicity(mol.atoms);
  const lines: string[] = [];
  lines.push(mol.atoms.length.toString());
  lines.push(`charge=${charge} multiplicity=${multiplicity} Valence export`);
  for (const a of mol.atoms) {
    lines.push(`${a.element}  ${a.x.toFixed(6)}  ${a.y.toFixed(6)}  ${a.z.toFixed(6)}`);
  }
  return lines.join('\n') + '\n';
}

/** Mark the representation on screen — after a click, or a saved view restored. */
export function syncRepresentationControl(ctx: SceneContext): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>('#ctrl-representation [data-representation]')) {
    button.classList.toggle('active', button.dataset.representation === ctx.display.representation);
  }
}
