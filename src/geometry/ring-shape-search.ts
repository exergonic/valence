/**
 * The shape a build gives its joined or large rings: the least strained of
 * many (ring-shapes.ts makes them, one from each seed).
 *
 * How many is many depends on the rings. Triptycene has one shape and every
 * seed finds it; reserpine's best comes up one time in fourteen, baccatin's
 * one in a hundred, and the first to turn up can be tens of kcal/mol worse. So
 * the seeds go in rounds, until the lowest strain has been met three times.
 *
 * A round is the same seeds however many workers share it, so the structure
 * does not depend on the machine.
 */
import type { Molecule } from '../mol-parser';
import type { RingShape } from './ring-shapes';
import { engineThreads } from './threads';
import { workerClient, type WorkerClient } from './worker-client';

const ROUND = 48;
const ROUNDS = 5;
const MET = 3;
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
        const lowest = Math.min(...shapes.map((s) => s.strain));
        if (shapes.filter((s) => s.strain < lowest + SAME).length >= MET) break;
      }
      if (shapes.length > 0) chosen.push(shapes.reduce((best, s) => (s.strain < best.strain ? s : best)));
    }
    return chosen;
  } finally {
    if (!sample) dismissWorkers(() => new Error('the search is over'));
  }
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
