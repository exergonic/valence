/// <reference types="vite/client" />
/**
 * The one quantum-chemistry engine, OCC (vendor/occ-wasm): GFN2-xTB,
 * Hartree–Fock and ωB97X-D in a single WebAssembly file. The GFN2 worker
 * loads it at startup; the other two methods each run their own instance of
 * the same file, from the browser's cache, so a long run there never holds up
 * GFN2 and can be stopped by stopping its worker.
 */
import createOccModule from '../../vendor/occ-wasm/occjs.js';
import wasmUrl from '../../vendor/occ-wasm/occjs.wasm?url';
import dataUrl from '../../vendor/occ-wasm/occjs.data?url';

let modulePromise: Promise<any> | null = null;

/** Vite emits the wasm and its preloaded data as hashed assets (`?url`), so
 *  both paths are known at build time: exactly one of each ships. */
const shippedFile = (path: string) =>
  path.endsWith('.wasm') ? wasmUrl : path.endsWith('.data') ? dataUrl : path;

/**
 * The engine, instantiated once per worker. `locateFile` is injectable so a
 * test can point it at the vendored files on disk (under Node the glue reads
 * them from the filesystem).
 */
export function loadOcc(locateFile: (path: string) => string = shippedFile): Promise<any> {
  if (!modulePromise) {
    modulePromise = (async () => {
      // The SCF prints its table for every energy evaluation straight to
      // stdout — outside OCC's logger, so no log level silences it — and an
      // optimisation makes thousands of evaluations: 409 851 console lines for
      // one cyclopropenyl-anion run (measured 2026-10-05), slower to print than
      // to compute. Emscripten routes stdout through `print`; drop it. stderr
      // (`printErr`) is left alone, so a real error still reaches the console.
      const module = await createOccModule({ locateFile, print: () => {} });
      module.setNumThreads?.(1);
      // the parameters, the basis set and the functional's definition are read
      // from the preloaded share/ tree, mounted at '/'
      module.setDataDirectory?.('/');
      // OCC's own logger, by name: the LogLevel enum binding does not map onto
      // spdlog's levels — passing LogLevel.WARN made it four times noisier.
      module.setLogLevelString?.('warn');
      return module;
    })().catch((err) => {
      modulePromise = null;
      throw err;
    });
  }
  return modulePromise;
}
