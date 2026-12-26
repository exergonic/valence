/**
 * Hartree–Fock/def2-SVP and ωB97X-D/def2-SVP behind Web Workers
 * (def2-single-point.worker.ts): one single point at the structure on screen,
 * run when the user chooses the method in the Charge Model or the Localized
 * view — never a geometry, never unasked.
 *
 * The engine is the one GFN2 loads at startup (load-occ.ts). Each method has a
 * worker of its own, with its own copy of it, started the first time it is
 * asked for: a finished run's orbitals are drawn from its worker, so a long
 * ωB97X-D run neither holds Hartree–Fock's up nor, cancelled, takes them away.
 */
import type { Molecule } from '../mol-parser';
import { workerClient, type WorkerClient } from './worker-client';
import type { Def2Method, Def2SinglePoint, Def2EspSurface } from './def2-single-point.worker';
import type { OrbitalSurface, OrbitalSurfaceRequest } from './orbital-surface';

export type { Def2Method, Def2SinglePoint, Def2EspSurface };

/** The methods, as the app names them everywhere they appear: in full, and in
 *  a sentence. */
export const DEF2_METHOD: Record<Def2Method, { name: string; short: string }> = {
  hf: { name: 'HF/def2-SVP', short: 'Hartree–Fock' },
  wb97xd: { name: 'ωB97X-D/def2-SVP', short: 'ωB97X-D' },
};

/** ωB97X-D's paper, linked wherever the app says how it computed something with
 *  the functional, as GFN2-xTB's is. */
export const WB97XD_LINK = {
  label: 'Chai & Head-Gordon, PCCP 2008',
  href: 'https://doi.org/10.1039/b810189b',
};

/** Thrown into a run's promise when the user cancels it. */
export class Def2Cancelled extends Error {
  constructor() {
    super('single point cancelled');
  }
}

const engine = (method: Def2Method): WorkerClient<never> => workerClient<never>(
  () => new Worker(new URL('./def2-single-point.worker.ts', import.meta.url), { type: 'module' }),
  () => new Error('this browser cannot run the engine (it needs Web Workers)'),
  `${DEF2_METHOD[method].short} worker failed`,
);
const engines: Record<Def2Method, WorkerClient<never>> = { hf: engine('hf'), wb97xd: engine('wb97xd') };

/** How long the single point will take on this machine, seconds; null when
 *  the engine cannot set the molecule up. Loads the engine on first use. */
export function def2Seconds(method: Def2Method, molecule: Molecule): Promise<number | null> {
  return engines[method].ask({ task: 'seconds', method, molecule });
}

/** The single point: energy, dipole, the CHELPG and CM5 charges, the ESP
 *  surface, and a closed shell's orbitals. Null when the SCF gives no energy. */
export function def2SinglePoint(method: Def2Method, molecule: Molecule): Promise<Def2SinglePoint | null> {
  return engines[method].ask({ task: 'single-point', method, molecule });
}

/** One orbital's isosurface, built in the worker from the basis of the run
 *  `request.key` names; null when a newer run has replaced it. */
export function def2OrbitalSurface(method: Def2Method, request: OrbitalSurfaceRequest): Promise<OrbitalSurface | null> {
  return engines[method].ask({ task: 'surface', surface: request });
}

/** Stop a method's run in flight: the engine is synchronous inside its worker,
 *  so the worker goes, and the next request starts a fresh one. */
export function cancelDef2(method: Def2Method): void {
  if (engines[method].busy()) engines[method].drop(() => new Def2Cancelled());
}
