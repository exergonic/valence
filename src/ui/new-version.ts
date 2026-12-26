/**
 * "A new version of Valence is ready": a line for a page left open while the
 * site was updated.
 *
 * Such a page goes on asking for the files it was built with, and they are
 * gone: Hartree–Fock and ωB97X-D, fetched when first chosen, would not load
 * (NOTES.md, 2026-12-26). It never reloads by itself, which would throw a
 * drawing away or stop a lesson; it says so once, and the reader's own Reload
 * brings the sketch back.
 *
 * How it knows: a build names its script and stylesheet by their contents, and
 * those names are in the site's front page. When the front page names others,
 * there has been an update. Asked for when the reader comes back to the tab,
 * and now and then while it is in sight.
 */
import { drawKeptSketch, sketchToKeep } from './sketcher-toolbar';

/** ms: how often a page in sight asks, and the least time between two asks. */
const EVERY = 30 * 60_000;
const AT_MOST_EVERY = 60_000;

const KEPT_SKETCH = 'valence-sketch-kept';

/** The names of the built script and stylesheet a front page asks for; none in
 *  a page the dev server made. */
export function buildFiles(html: string): string[] {
  return [...html.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)="[^"]*?assets\/([^"/]+-[\w-]+\.(?:js|css))"/g)].map((m) => m[1]).sort();
}

/** Whether `latest`, the site's front page now, is of another build than the
 *  page open. An answer that names no build (an error page, a sign-in to a
 *  hotel's network) says nothing. */
export function isAnotherBuild(open: string[], latest: string[]): boolean {
  return open.length > 0 && latest.length > 0 && open.join() !== latest.join();
}

let lastAsked = 0;
let open: string[] = [];
/** the build the reader has waved away, not to be told of twice */
let dismissed = '';

/** Ask the site now, unless it was asked a moment ago. */
export async function lookForNewVersion(): Promise<void> {
  if (open.length === 0 || Date.now() - lastAsked < AT_MOST_EVERY) return;
  lastAsked = Date.now();
  try {
    const answer = await fetch('./', { cache: 'no-store' });
    if (!answer.ok) return;
    const latest = buildFiles(await answer.text());
    if (!isAnotherBuild(open, latest) || latest.join() === dismissed) return;
    const notice = document.getElementById('new-version')!;
    notice.classList.remove('hidden');
    document.getElementById('new-version-close')!.onclick = () => {
      dismissed = latest.join();
      notice.classList.add('hidden');
    };
  } catch {
    // offline, or the server down: nothing to say
  }
}

/** Called before anything else starts: a file fetched later is added to the
 *  page's head too, and is no part of what its front page asked for. */
export function setupNewVersionNotice(): void {
  restoreSketch();
  open = buildFiles(document.head.outerHTML);
  document.getElementById('new-version-reload')!.addEventListener('click', () => {
    try {
      const sketch = sketchToKeep();
      if (sketch) sessionStorage.setItem(KEPT_SKETCH, sketch);
    } catch {
      // blocked storage: the reload goes ahead without it
    }
    window.location.reload();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void lookForNewVersion();
  });
  window.setInterval(() => {
    if (document.visibilityState === 'visible') void lookForNewVersion();
  }, EVERY);
}

/** The sketch a Reload kept, drawn once the sketcher is there. */
function restoreSketch(): void {
  let kept: string | null = null;
  try {
    kept = sessionStorage.getItem(KEPT_SKETCH);
    sessionStorage.removeItem(KEPT_SKETCH);
  } catch {
    return;
  }
  if (!kept) return;
  const sketch = kept;
  if (window.jsmeApplet) drawKeptSketch(sketch);
  else window.addEventListener('jsme-ready', () => drawKeptSketch(sketch), { once: true });
}
