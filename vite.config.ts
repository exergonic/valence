/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import { copyFileSync, createReadStream, existsSync, mkdirSync, readdirSync, statSync } from 'fs';
import { extname, join } from 'path';

/** Whether `copy` already is the file: the same size, and no older. */
function upToDate(file: string, copy: string): boolean {
  if (!existsSync(copy)) return false;
  const [source, copied] = [statSync(file), statSync(copy)];
  return source.size === copied.size && source.mtimeMs <= copied.mtimeMs;
}

/** Copies only what has changed. Every dev server, build and test run copies
 *  JSME as it starts, and one rewriting it under another locked the file the
 *  dev server was about to watch, which ended it with EBUSY (2026-12-26). */
function copyDir(src: string, dest: string) {
  // A vendored directory may legitimately be absent (e.g. the GFN2 wasm before
  // it has been built and vendored); copying nothing beats crashing the dev server.
  if (!existsSync(src)) return;
  mkdirSync(dest, { recursive: true });
  for (const entry of readdirSync(src)) {
    if (entry.endsWith('.json')) continue;
    const p = join(src, entry);
    const d = join(dest, entry);
    if (statSync(p).isDirectory()) copyDir(p, d);
    else if (!upToDate(p, d)) copyFileSync(p, d);
  }
}

const VENDOR_TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain',
};

/** What public/_headers has Cloudflare send, so that `bun run dev` and `bun run
 *  preview` run the threaded engine too. */
const ISOLATED = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

export default defineConfig({
  base: process.env.TAURI_ENV_PLATFORM ? '/' : '/valence/',
  build: { target: 'esnext' },
  test: {
    // A test's limit is for hangs, not speed. The heavy ones (an orbital
    // surface, a localization) take 0.4-1.4 s alone and several times that
    // when the whole suite runs in parallel beside a dev server — two passed
    // Vitest's 5 s default that way. The GFN2 tests set their own, longer.
    testTimeout: 30_000,
  },
  preview: { headers: ISOLATED },
  server: {
    headers: ISOLATED,
    watch: {
      // The Rust build output is not the app's source, and a `tauri build`
      // holds its files locked: watching them crashed the dev server with
      // EBUSY on target/release/deps/valence.exe (2026-10-07).
      // public/jsme is a copy this file makes.
      ignored: ['**/src-tauri/target/**', '**/public/jsme/**'],
    },
  },
  worker: {
    // The worker is created with `{ type: 'module' }`, and the vendored
    // emscripten glue uses top-level await (its Node-detection branches), which
    // the default 'iife' worker format cannot express. ES is both correct here
    // and what the worker is declared as.
    format: 'es',
    rollupOptions: {
      // The glue's Node-only branches are never executed in a browser, but
      // their bare specifiers would otherwise need resolving at build time.
      external: ['node:module', 'node:worker_threads'],
    },
  },
  plugins: [
    {
      name: 'copy-jsme',
      buildStart() { copyDir('node_modules/jsme-editor', 'public/jsme'); },
      writeBundle() { copyDir('public/jsme', 'dist/jsme'); },
    },
    {
      // Dev-only: the sketcher bench's vendored sketchers (playground/vendor/)
      // are classic non-module bundles that Vite's transform pipeline would
      // mangle, and they must never be copied into dist/. Serve them raw in dev.
      name: 'playground-vendor',
      configureServer(server) {
        const root = join(process.cwd(), 'playground/vendor');
        server.middlewares.use('/valence/playground/vendor', (req, res, next) => {
          const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
          const filePath = join(root, urlPath);
          if (!filePath.startsWith(root) || !existsSync(filePath) || statSync(filePath).isDirectory()) {
            next();
            return;
          }
          res.setHeader('Content-Type', VENDOR_TYPES[extname(filePath)] ?? 'application/octet-stream');
          createReadStream(filePath).pipe(res);
        });
      },
    },
  ],
});
