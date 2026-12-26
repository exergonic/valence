/**
 * The Hartree–Fock single point, as two views offer it: the Charge Model's HF
 * charge sets (decided with the user 2026-11-11) and the Localized view's
 * "HF/def2-SVP" (2026-12-25). Choosing either runs HF/def2-SVP at the
 * structure on screen, once for both: the labels, the ESP surface and the
 * dipole follow to its density, and the localized orbitals and their E(2) to
 * its orbitals. Thermo's rule for long runs: the time is estimated on this
 * machine, a run of 15 s or less goes unasked, a longer one waits for the
 * button with the estimate on it, and a run shows its time against the
 * estimate and can be cancelled — which puts GFN2-xTB's back in that view, and
 * leaves the button for another try.
 *
 * A transition-metal complex gets a plain note, not a refusal: Hartree–Fock
 * describes them less well than main-group molecules, and the student can see
 * where the method strains (the user's call).
 */
import { hfOrbitalsRefusal, type SceneContext } from '../render';
import { isHfChargeModel } from '../render/setup';
import type { Molecule } from '../mol-parser';
import { cancelHf, hfSeconds, hfSinglePoint, HfCancelled, HF_METHOD } from '../geometry/hf-single-point';
import { espVmax } from '../chem/charge-model/esp';
import { isDBlock } from '../chem/elements';
import { ASK_ABOVE_SECONDS } from './long-runs';

const METAL_NOTE = 'A note: Hartree–Fock leaves out electron correlation, which matters more in a transition-metal '
  + 'complex than in a main-group molecule, so read this surface and these charges as a rougher guide.';

export function setupHfPanel(ctx: SceneContext): void {
  const select = document.getElementById('ctrl-charge-model') as HTMLSelectElement;
  const note = document.getElementById('hf-note')!;
  /** Where the run is offered. The charges are on screen in every view (the
   *  dipole in the header), so a chosen HF set keeps to its structure in all
   *  of them; the orbitals are wanted only where they are listed. */
  const places = [
    {
      status: document.getElementById('hf-status')!,
      button: document.getElementById('hf-compute') as HTMLButtonElement,
      wants: () => isHfChargeModel(ctx.display.chargeModel),
      giveWay: () => {
        ctx.display.chargeModel = 'gfn2-esp';
        select.value = 'gfn2-esp';
      },
    },
    {
      status: document.getElementById('mo-hf-status')!,
      button: document.getElementById('mo-hf-compute') as HTMLButtonElement,
      // a refusal is the list's own to explain: its note says what stands in
      wants: () => ctx.display.modelView === 'localized' && ctx.display.localizedFrom === 'hf' && hfOrbitalsRefusal(ctx) === null,
      giveWay: () => { ctx.display.localizedFrom = 'gfn2'; },
    },
  ];

  const estimates = new WeakMap<Molecule, Promise<number | null>>();
  // a cancelled structure waits for the button next time
  const declined = new WeakSet<Molecule>();
  let running: { molecule: Molecule; tick: () => void; timer: number } | null = null;

  /** The run's line and its button, wherever it is wanted. */
  const show = (text: string, buttonText: string | null = null) => {
    for (const { status, button, wants } of places) {
      const here = wants();
      status.textContent = here ? text : '';
      status.classList.toggle('hidden', status.textContent === '');
      button.textContent = here ? buttonText ?? '' : '';
      button.classList.toggle('hidden', button.textContent === '');
    }
  };
  const about = (seconds: number) => `about ${Math.max(1, Math.round(seconds))} s`;

  /** The structure card's row for the run, when there is one. */
  const writeCardRow = () => {
    const facts = document.getElementById('structure-facts');
    if (!facts) return;
    facts.querySelector('[data-hf]')?.remove();
    const hf = ctx.hf && ctx.hf.molecule === ctx.currentMolecule ? ctx.hf.result : null;
    if (!hf) return;
    const row = document.createElement('div');
    row.className = 'data-row';
    row.dataset.hf = '';
    const dt = document.createElement('dt');
    dt.textContent = 'Hartree–Fock';
    const dd = document.createElement('dd');
    dd.textContent = `${HF_METHOD} single point (${hf.restricted ? 'RHF' : 'UHF'}, ${hf.basisFunctions} basis functions): `
      + `${hf.energy.toFixed(6).replace('-', '−')} Eh, in ${Math.round(hf.seconds)} s`;
    row.append(dt, dd);
    facts.append(row);
  };

  const fail = (molecule: Molecule, reason: string) => {
    ctx.hfFailed = { molecule, reason };
    ctx.rerender();
    ctx.onHfOrbitals();
  };

  const run = async (molecule: Molecule, seconds: number) => {
    const started = performance.now();
    const tick = () => {
      show(`Computing ${HF_METHOD}: ${Math.round((performance.now() - started) / 1000)} s of ${about(seconds)}.`, 'Cancel');
    };
    running = { molecule, tick, timer: window.setInterval(tick, 1000) };
    tick();
    try {
      const result = await hfSinglePoint(molecule);
      if (ctx.currentMolecule !== molecule) return;
      if (!result) {
        fail(molecule, 'its SCF gave no energy');
        return;
      }
      const esp = result.surface ? { ...result.surface, vmax: espVmax(Array.from(result.surface.potentials)) } : null;
      ctx.hf = { molecule, result, esp };
      ctx.hfFailed = null;
      ctx.rerender();
      ctx.onHfOrbitals();
    } catch (err) {
      if (err instanceof HfCancelled) return;
      if (ctx.currentMolecule === molecule) fail(molecule, (err as Error)?.message ?? 'the engine failed');
    } finally {
      window.clearInterval(running?.timer);
      running = null;
      void update();
    }
  };

  const update = async () => {
    const molecule = ctx.currentMolecule;
    writeCardRow();
    const chosen = places.some(({ wants }) => wants());
    note.textContent = METAL_NOTE;
    note.classList.toggle('hidden', !isHfChargeModel(ctx.display.chargeModel) || !molecule || !molecule.atoms.some((a) => isDBlock(a.element)));
    if (running) {
      running.tick(); // in the view that has just asked for it, too
      return;
    }
    show('');
    if (!molecule || !chosen || ctx.hf?.molecule === molecule) return;
    if (ctx.hfFailed?.molecule === molecule) {
      show(`Hartree–Fock could not be run for this molecule (${ctx.hfFailed.reason}), so GFN2-xTB’s ESP-fitted charges are shown.`);
      return;
    }
    show(`Estimating the time for ${HF_METHOD}…`);
    let estimate = estimates.get(molecule);
    if (!estimate) {
      estimate = hfSeconds(molecule).catch(() => null);
      estimates.set(molecule, estimate);
    }
    const seconds = await estimate;
    // the screen may have moved on while the engine loaded and measured
    if (running || ctx.currentMolecule !== molecule || !places.some(({ wants }) => wants()) || ctx.hf?.molecule === molecule) return;
    if (seconds === null) {
      fail(molecule, 'the engine could not set it up');
      return;
    }
    if (seconds > ASK_ABOVE_SECONDS || declined.has(molecule)) {
      show(
        declined.has(molecule)
          ? 'You cancelled it before, so this time it waits for you.'
          : `Over ${ASK_ABOVE_SECONDS} s on this machine, so it waits for you.`,
        `Compute ${HF_METHOD} — ${about(seconds)}`,
      );
      return;
    }
    void run(molecule, seconds);
  };

  for (const { button, giveWay } of places) {
    button.addEventListener('click', () => {
      if (running) {
        // stop the run, and put GFN2-xTB's back on screen here
        declined.add(running.molecule);
        cancelHf();
        giveWay();
        ctx.rerender();
        ctx.onHfOrbitals();
        return;
      }
      const molecule = ctx.currentMolecule;
      const estimate = molecule ? estimates.get(molecule) : undefined;
      if (!molecule || !estimate) return;
      void estimate.then((seconds) => {
        if (seconds !== null && !running && ctx.currentMolecule === molecule) void run(molecule, seconds);
      });
    });
  }

  // a new choice of charges or orbitals, a new view or a new structure, is
  // looked at afresh; the view and the choice are set by the time these run,
  // since their own panels listened first (main.ts)
  select.addEventListener('change', () => void update());
  for (const chooser of document.querySelectorAll('#model-views [data-model], #mo-source-row [data-localized-from]')) {
    chooser.addEventListener('click', () => void update());
  }
  const sceneBuilt = ctx.onSceneBuilt;
  ctx.onSceneBuilt = () => {
    sceneBuilt();
    void update();
  };
}
