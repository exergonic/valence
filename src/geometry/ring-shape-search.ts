/**
 * The shape a build gives its joined or large rings: the least strained of
 * many (ring-shapes.ts makes them, one from each seed).
 *
 * How many is many depends on the rings. Triptycene has one shape and every
 * seed finds it; reserpine's best comes up a few times in a hundred, baccatin's
 * once, and the first to turn up can be tens of kcal/mol worse. So the seeds go
 * in rounds, and the shapes met so far say when to stop: the share of them met
 * only once is about the chance that the next is a new one (Good and Turing's
 * estimate). Until that is small, among those near the lowest, there may be a
 * better one to come.
 *
 * A round is the same seeds however many workers share it, so the structure
 * does not depend on the machine.
 */
import type { Molecule } from '../mol-parser';
import type { RingShape } from './ring-shapes';
import { engineThreads } from './threads';
import { workerClient, type WorkerClient } from './worker-client';

const ROUND = 24;
const ROUNDS = 10;
const MET = 3;
const MET_ONCE = 0.05;
/** kcal/mol: a shape strained this much more than the lowest is out of the
 *  running, however rare. */
const IN_THE_RUNNING = 8;
/** kcal/mol: two shapes this alike in strain are one shape met twice. */
const SAME = 0.1;

/** Makes the ring system once from each seed. */
export type RingSampler = (molecule: Molecule, system: number[], seeds: number[]) => RingShape[] | Promise<RingShape[]>;

/** Thrown when the reader cancels. */
export class RingSearchCancelled extends Error {}

/** The shape for each of `systems`; one with none to be had is left out. */
export async function findRingShapes(molecule: Molecule, systems: number[][], sample?: RingSampler): Promise<RingShape[]> {
  if (systems.length === 0) return [];
  const make = sample ?? hireWorkers();
  try {
    const chosen: RingShape[] = [];
    for (const system of systems) {
      const shapes: RingShape[] = [];
      for (let round = 0; round < ROUNDS; round++) {
        shapes.push(...await make(molecule, system, Array.from({ length: ROUND }, (_, k) => round * ROUND + k + 1)));
        if (enough(shapes.map((s) => s.strain))) break;
      }
      if (shapes.length > 0) chosen.push(shapes.reduce((best, s) => (s.strain < best.strain ? s : best)));
    }
    return chosen;
  } finally {
    if (!sample) dismissWorkers(() => new Error('the search is over'));
  }
}

/** Whether the shapes met, by their strain, are likely all there is to meet:
 *  the lowest three times, and hardly any near it only once. */
function enough(strains: number[]): boolean {
  const met: { strain: number; times: number }[] = [];
  for (const strain of [...strains].sort((a, b) => a - b)) {
    const last = met[met.length - 1];
    if (last && strain - last.strain < SAME) last.times++;
    else met.push({ strain, times: 1 });
  }
  return met.length > 0 && met[0].times >= MET
    && met.filter((shape) => shape.times === 1 && shape.strain < met[0].strain + IN_THE_RUNNING).length <= MET_ONCE * strains.length;
}

/** Stop a search under way: its promise is rejected with RingSearchCancelled. */
export function cancelRingSearch(): void {
  dismissWorkers(() => new RingSearchCancelled());
}

let workers: WorkerClient<never>[] = [];

function dismissWorkers(reason: () => Error): void {
  for (const worker of workers) worker.drop(reason);
  workers = [];
}

/** A few workers, each given its share of a round. They need no shared memory,
 *  so where the engine has one thread for want of it (threads.ts) they are
 *  still several. */
function hireWorkers(): RingSampler {
  const threads = globalThis.crossOriginIsolated ? engineThreads() : navigator.hardwareConcurrency || 1;
  workers = Array.from({ length: Math.min(threads, 8) }, () => workerClient<never>(
    () => new Worker(new URL('./ring-shapes.worker.ts', import.meta.url), { type: 'module' }),
    () => new Error('this browser has no Web Workers'), 'the ring search stopped'));
  const hired = workers;
  return async (molecule, system, seeds) => (await Promise.all(hired.map((worker, w) =>
    worker.ask<RingShape[]>({ molecule, system, seeds: seeds.filter((_, k) => k % hired.length === w) })))).flat();
}
