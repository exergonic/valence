/// <reference types="vite/client" />
/**
 * The one quantum-chemistry engine, OCC (vendor/occ-wasm): GFN2-xTB,
 * Hartree–Fock and ωB97X-D in a single WebAssembly file. The GFN2 worker
 * loads it at startup; the other two methods each run their own instance of
 * the same file, from the browser's cache, so a long run there never holds up
 * GFN2 and can be stopped by stopping its worker.
 *
 * It is vendored twice, built from the same source: with threads, for a page
 * the browser lets share memory between them (threads.ts), and without, for
 * any other. A browser fetches one or the other, never both, unless the
 * threaded one will not start.
 */
import createOccModule from '../../vendor/occ-wasm/occjs.js';
import wasmUrl from '../../vendor/occ-wasm/occjs.wasm?url';
import dataUrl from '../../vendor/occ-wasm/occjs.data?url';
import createThreadedOccModule from '../../vendor/occ-wasm/threads/occjs.js';
import threadedWasmUrl from '../../vendor/occ-wasm/threads/occjs.wasm?url';

/** Where one build's files are, by the name its loader asks for. */
export type LocateFile = (path: string) => string;

/** Vite emits the wasm and its preloaded data as hashed assets (`?url`), so
 *  the paths are known at build time. The two builds share the data. */
const shipped = (wasm: string): LocateFile => (path) =>
  path.endsWith('.wasm') ? wasm : path.endsWith('.data') ? dataUrl : path;

let modulePromise: Promise<any> | null = null;

/** The threads allowed, as the page last said with a request. */
let threads = 1;
/** The threads the engine is running with, and the latest change to them. */
let running = 1;
let awake: Promise<void> = Promise.resolve();

export function allowThreads(count: number): void {
  threads = count;
}

/** The threads the engine is running with, for an estimate of its time. */
export function threadsRunning(): number {
  return running;
}

async function start(create: typeof createOccModule, locateFile: LocateFile, threadPool: number): Promise<any> {
  // The SCF prints its table for every energy evaluation straight to
  // stdout — outside OCC's logger, so no log level silences it — and an
  // optimisation makes thousands of evaluations: 409 851 console lines for
  // one cyclopropenyl-anion run (measured 2026-10-05), slower to print than
  // to compute. Emscripten routes stdout through `print`; drop it. stderr
  // (`printErr`) is left alone, so a real error still reaches the console.
  const module = await create({ locateFile, print: () => {}, threadPool });
  module.setNumThreads(1);
  running = 1;
  // the parameters, the basis set and the functional's definition are read
  // from the preloaded share/ tree, mounted at '/'
  module.setDataDirectory?.('/');
  // OCC's own logger, by name: the LogLevel enum binding does not map onto
  // spdlog's levels — passing LogLevel.WARN made it four times noisier.
  module.setLogLevelString?.('warn');
  return module;
}

/** The engine's threads, all of them awake before a calculation begins. One
 *  that is not started by then never joins it: a thread can start only while
 *  its worker is idle, and a calculation is one unbroken call. */
async function setThreads(module: any, count: number): Promise<void> {
  if (!module.wakeThreads || count === running) return;
  running = count;
  module.setNumThreads(count);
  for (let tries = 0; tries < 50 && module.wakeThreads() < count; tries++) {
    await new Promise((next) => setTimeout(next, 0));
  }
}

/**
 * The engine, instantiated once per worker. `locateFile` is injectable so a
 * test can point it at the vendored files on disk (under Node the glue reads
 * them from the filesystem); a test gets the build without threads.
 */
export async function loadOcc(locateFile?: LocateFile): Promise<any> {
  modulePromise ??= (async () => {
    if (!locateFile && globalThis.crossOriginIsolated) {
      try {
        // the pool is every thread the machine has, so that the reader's
        // choice can be raised without starting the engine again
        return await start(createThreadedOccModule, shipped(threadedWasmUrl), navigator.hardwareConcurrency);
      } catch (error) {
        console.warn('[engine] the threaded build did not start; using the other:', error);
      }
    }
    return start(createOccModule, locateFile ?? shipped(wasmUrl), 0);
  })().catch((err) => {
    modulePromise = null;
    throw err;
  });
  const module = await modulePromise;
  awake = awake.then(() => setThreads(module, threads));
  await awake;
  return module;
}
