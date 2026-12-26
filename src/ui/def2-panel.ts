/**
 * The Hartree–Fock and ωB97X-D single points, as two views offer them: the
 * Charge Model's density (decided with the user 2026-11-11) and the Localized
 * view's orbitals (2026-12-25), one choice of method for both (2026-12-26).
 * Choosing HF or ωB97X-D runs it at the structure on screen, once: the labels,
 * the ESP surface, the dipole, the localized orbitals and their E(2) all
 * follow to it. Thermo's rule for long runs: the time is estimated on this
 * machine, a run of 15 s or less goes unasked, a longer one waits for the
 * button with the estimate on it, and a run shows its time against the
 * estimate and can be cancelled — which puts GFN2-xTB's back, and leaves the
 * button for another try.
 *
 * A transition-metal complex under Hartree–Fock gets a plain note, not a
 * refusal: the method describes them less well than main-group molecules, and
 * the student can see where it strains (the user's call).
 */
import { def2OnScreen, orbitalsRefusal, type SceneContext } from '../render';
import type { Molecule } from '../mol-parser';
import { cancelDef2, def2Seconds, def2SinglePoint, Def2Cancelled, DEF2_METHOD, WB97XD_LINK, type Def2Method } from '../geometry/def2-single-point';
import { espVmax } from '../chem/charge-model/esp';
import { isDBlock } from '../chem/elements';
import { writeNote } from './info-note';
import { lookForNewVersion } from './new-version';
import { ASK_ABOVE_SECONDS } from './long-runs';

const METAL_NOTE = 'A note: Hartree–Fock leaves out electron correlation, which matters more in a transition-metal '
  + 'complex than in a main-group molecule, so read this surface and these charges as a rougher guide.';

const METHODS: Def2Method[] = ['hf', 'wb97xd'];

/** What the panel keeps of one method. Each has a worker of its own, so one's
 *  run goes on while the other is looked at. */
interface MethodRuns {
  estimates: WeakMap<Molecule, Promise<number | null>>;
  /** A cancelled structure waits for the button next time. */
  declined: WeakSet<Molecule>;
  running: { molecule: Molecule; line: () => string; timer: number } | null;
}

export function setupDef2Panel(ctx: SceneContext): void {
  const note = document.getElementById('def2-note')!;
  /** Where the run is offered and says how it is going. */
  const places = [
    {
      status: document.getElementById('def2-status')!,
      button: document.getElementById('def2-compute') as HTMLButtonElement,
      wants: () => true,
    },
    {
      status: document.getElementById('mo-def2-status')!,
      button: document.getElementById('mo-def2-compute') as HTMLButtonElement,
      // the ladder takes any run's orbitals; the localized list can refuse
      // them, which is its own to explain: its note says what stands in
      wants: () => (ctx.display.orbitalView === 'delocalized'
        ? ctx.display.ladderFrom === 'method' : orbitalsRefusal(ctx) === null),
    },
    {
      status: document.getElementById('thermo-def2-status')!,
      button: document.getElementById('thermo-def2-compute') as HTMLButtonElement,
      wants: () => true,
    },
  ];
  const runs: Record<Def2Method, MethodRuns> = {
    hf: { estimates: new WeakMap(), declined: new WeakSet(), running: null },
    wb97xd: { estimates: new WeakMap(), declined: new WeakSet(), running: null },
  };
  /** The method chosen, when it is one that needs a run. The charges are on
   *  screen in every view (the dipole in the header), so it is run for in all
   *  of them. */
  const chosen = (): Def2Method | null => (ctx.display.method === 'gfn2' ? null : ctx.display.method);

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

  /** The structure card's rows for the runs there have been. */
  const writeCardRows = () => {
    const facts = document.getElementById('structure-facts');
    if (!facts) return;
    for (const row of facts.querySelectorAll('[data-def2]')) row.remove();
    for (const method of METHODS) {
      const result = def2OnScreen(ctx, method)?.result;
      if (!result) continue;
      const row = document.createElement('div');
      row.className = 'data-row';
      row.dataset.def2 = method;
      const dt = document.createElement('dt');
      dt.textContent = DEF2_METHOD[method].short;
      const dd = document.createElement('dd');
      const shell = method === 'hf' ? (result.restricted ? 'RHF' : 'UHF') : (result.restricted ? 'RKS' : 'UKS');
      const text = `${DEF2_METHOD[method].name} single point (${shell}, ${result.basisFunctions} basis functions): `
        + `${result.energy.toFixed(6).replace('-', '−')} Eh, `
        + `in ${Math.round(result.seconds)} s`;
      writeNote(dd, method === 'wb97xd' ? { text: `${text}.`, link: WB97XD_LINK } : text);
      row.append(dt, dd);
      facts.append(row);
    }
  };

  const fail = (method: Def2Method, molecule: Molecule, reason: string, again = false) => {
    ctx.def2Failed[method] = { molecule, reason, again };
    ctx.rerender();
    ctx.onDef2Orbitals();
  };

  const run = async (method: Def2Method, molecule: Molecule, seconds: number) => {
    const started = performance.now();
    const line = () => `Computing ${DEF2_METHOD[method].name}: ${Math.round((performance.now() - started) / 1000)} s of ${about(seconds)}.`;
    const tick = () => { if (chosen() === method) show(line(), 'Cancel'); };
    const running = { molecule, line, timer: window.setInterval(tick, 1000) };
    runs[method].running = running;
    tick();
    try {
      const result = await def2SinglePoint(method, molecule);
      if (ctx.currentMolecule !== molecule) return;
      if (!result) {
        fail(method, molecule, 'its SCF gave no energy');
        return;
      }
      const esp = result.surface ? { ...result.surface, vmax: espVmax(Array.from(result.surface.potentials)) } : null;
      ctx.def2[method] = { molecule, result, esp };
      delete ctx.def2Failed[method];
      ctx.rerender();
      ctx.onDef2Orbitals();
    } catch (err) {
      if (err instanceof Def2Cancelled) return;
      if (ctx.currentMolecule === molecule) fail(method, molecule, (err as Error)?.message ?? 'the engine failed');
    } finally {
      window.clearInterval(running.timer);
      runs[method].running = null;
      void update();
    }
  };

  const update = async () => {
    const molecule = ctx.currentMolecule;
    const method = chosen();
    writeCardRows();
    note.textContent = METAL_NOTE;
    note.classList.toggle('hidden', method !== 'hf' || !molecule || !molecule.atoms.some((a) => isDBlock(a.element)));
    show('');
    if (!molecule || !method) return;
    const { estimates, declined } = runs[method];
    if (runs[method].running) {
      show(runs[method].running.line(), 'Cancel');
      return;
    }
    if (def2OnScreen(ctx, method)) return;
    const { name, short } = DEF2_METHOD[method];
    const failed = ctx.def2Failed[method];
    if (failed?.molecule === molecule) {
      if (failed.again) show(`${failed.reason} GFN2-xTB’s are shown meanwhile.`, 'Try again');
      else show(`${short} could not be run for this molecule (${failed.reason}), so GFN2-xTB’s are shown.`);
      return;
    }
    show(`Estimating the time for ${name}…`);
    let estimate = estimates.get(molecule);
    if (!estimate) {
      estimate = def2Seconds(method, molecule);
      estimates.set(molecule, estimate);
    }
    let seconds: number | null;
    try {
      seconds = await estimate;
    } catch (error) {
      // The engine never started. Its files are fetched when the method is first
      // chosen, and a page open since before the app was updated asks for files
      // that are gone: said to be the molecule's fault, it was looked for in
      // p-cresol (2026-12-26).
      estimates.delete(molecule);
      if (error instanceof Def2Cancelled || ctx.currentMolecule !== molecule || chosen() !== method) return;
      console.error(`[engine] ${name} did not start:`, error);
      fail(method, molecule, `${short} could not be loaded. If the app has been updated since this page was opened, or its server `
        + 'has stopped, reload the page.', true);
      void lookForNewVersion();
      void update();
      return;
    }
    // the screen may have moved on while the engine loaded and measured
    if (runs[method].running || ctx.currentMolecule !== molecule || chosen() !== method || def2OnScreen(ctx, method)) return;
    if (seconds === null) {
      fail(method, molecule, 'the engine could not set it up');
      void update();
      return;
    }
    if (seconds > ASK_ABOVE_SECONDS || declined.has(molecule)) {
      show(
        declined.has(molecule)
          ? 'You cancelled it before, so this time it waits for you.'
          : `Over ${ASK_ABOVE_SECONDS} s on this machine, so it waits for you.`,
        `Compute ${name} — ${about(seconds)}`,
      );
      return;
    }
    void run(method, molecule, seconds);
  };

  for (const { button } of places) {
    button.addEventListener('click', () => {
      const method = chosen();
      if (!method) return;
      const { estimates, declined, running } = runs[method];
      if (ctx.def2Failed[method]?.again) {
        delete ctx.def2Failed[method];
        void update();
        return;
      }
      if (running) {
        // stop the run, and put GFN2-xTB's back on screen
        declined.add(running.molecule);
        cancelDef2(method);
        ctx.display.method = 'gfn2';
        ctx.rerender();
        ctx.onDef2Orbitals();
        return;
      }
      const molecule = ctx.currentMolecule;
      const estimate = molecule ? estimates.get(molecule) : undefined;
      if (!molecule || !estimate) return;
      void estimate.then((seconds) => {
        if (seconds !== null && !runs[method].running && ctx.currentMolecule === molecule) void run(method, molecule, seconds);
      }, () => {}); // one that failed is said by `update`
    });
  }

  // a new choice of method, or a new structure, is looked at afresh; so is a
  // new view, whose list may refuse what the last one took. The choice is set
  // by the time these run, since the views' own panels listened first (main.ts)
  for (const chooser of document.querySelectorAll('#model-views [data-model], #charge-method-row [data-method], #mo-source-row button, #thermo-method-row [data-method]')) {
    chooser.addEventListener('click', () => void update());
  }
  // another number of threads is another time: what was estimated is dropped
  document.getElementById('ctrl-threads')!.addEventListener('change', () => {
    for (const method of METHODS) runs[method].estimates = new WeakMap();
    void update();
  });
  const sceneBuilt = ctx.onSceneBuilt;
  ctx.onSceneBuilt = () => {
    sceneBuilt();
    void update();
  };
}
