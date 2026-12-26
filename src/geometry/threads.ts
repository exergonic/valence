/**
 * How many processor threads the engine may use: the reader's choice under
 * Settings, remembered, as a chess site lets one choose Stockfish's.
 *
 * Threads share one memory, which a browser allows only on a page served with
 * the headers in public/_headers. Cloudflare and `bun run dev` send them.
 * GitHub Pages cannot, so there the maximum is 1 and the engine is the
 * single-threaded build (load-occ.ts); every result is the same, only slower.
 */
const STORAGE_KEY = 'valence-threads';

/** The most there can be: one for each of the processor's threads, as the
 *  browser counts them (some browsers report fewer than there are). */
export function maxThreads(): number {
  return globalThis.crossOriginIsolated ? Math.max(1, navigator.hardwareConcurrency || 1) : 1;
}

/** The threads the next calculation will use: every one the machine has,
 *  unless the reader chose fewer. */
export function engineThreads(): number {
  let chosen = NaN;
  try {
    chosen = parseInt(localStorage.getItem(STORAGE_KEY) ?? '', 10);
  } catch {
    // blocked storage: the default
  }
  return Number.isNaN(chosen) ? maxThreads() : Math.min(Math.max(chosen, 1), maxThreads());
}

export function setEngineThreads(threads: number): void {
  try {
    localStorage.setItem(STORAGE_KEY, String(threads));
  } catch {
    // the choice simply won't be remembered
  }
}
