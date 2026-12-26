/**
 * How many threads the engine may use (geometry/threads.ts). That they give
 * the same energy, sooner, is the smoke test's to show (engineThreads): it
 * takes a real browser on a page served with the headers.
 */
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { engineThreads, maxThreads, setEngineThreads } from '../src/geometry/threads';

/** A page on a machine with this many threads. */
function page(isolated: boolean, cores: number) {
  const stored = new Map<string, string>();
  vi.stubGlobal('crossOriginIsolated', isolated);
  vi.stubGlobal('navigator', { hardwareConcurrency: cores });
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
  });
}
afterEach(() => vi.unstubAllGlobals());

describe('the engine’s threads', () => {
  it('are all the machine has, until the reader chooses fewer', () => {
    page(true, 8);
    expect(engineThreads()).toBe(8);
    setEngineThreads(3);
    expect(engineThreads()).toBe(3);
  });

  it('never pass what the machine has, whatever was remembered', () => {
    page(true, 4);
    setEngineThreads(16);
    expect(engineThreads()).toBe(4);
  });

  it('are one where the page may not share memory', () => {
    page(false, 8);
    setEngineThreads(4);
    expect(maxThreads()).toBe(1);
    expect(engineThreads()).toBe(1);
  });

  it('get the same two headers from Cloudflare as from the dev server', () => {
    const headers = readFileSync('public/_headers', 'utf-8');
    const config = readFileSync('vite.config.ts', 'utf-8');
    for (const [name, value] of [['Cross-Origin-Opener-Policy', 'same-origin'], ['Cross-Origin-Embedder-Policy', 'require-corp']]) {
      expect(headers).toContain(`\n  ${name}: ${value}\n`);
      expect(config).toContain(`'${name}': '${value}'`);
    }
  });
});
