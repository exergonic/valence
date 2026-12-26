/**
 * The README's pictures, retaken from the running app into doc/screens/.
 *
 *   bun run dev              # in another terminal
 *   bun run screens          # all of them, about a minute
 *   bun run screens water    # one, by its name below
 *
 * Look at every picture before committing it: this stops when a row or a
 * surface it needs is missing, but only a chemist sees a lobe hidden behind
 * an atom. The numbers the README quotes from them (methylcyclohexane's
 * 1.5 kcal/mol) are to be read off again too.
 *
 * SCREENS_URL and SCREENS_OUT change where the app is and where the pictures go.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  aim, build, clickAtoms, closer, enlargeSketch, example, foldSketcher, open, pick, saveScene, saveWindow,
  saveWithPanel, sleep, start, surface, until, view, type Browser,
} from './camera';

const url = process.env.SCREENS_URL ?? 'http://localhost:5173/valence/';
const folder = process.env.SCREENS_OUT ?? join(import.meta.dir, '../../doc/screens');
const only = process.argv[2];
const file = (name: string) => join(folder, `${name}.jpg`);

type Shot = { name: string; take: (b: Browser) => Promise<void> };

// Formaldehyde keeps one viewpoint through the four models, near enough to
// side-on that the p orbitals stand up, high enough that both H's show.
const formaldehyde = (b: Browser, zoom: number) => aim(b, [0, 1, 2], [0.12, -0.72, 0.68], [0, 0, 1], zoom);

const fourModels: Shot[] = [
  { name: 'formaldehyde', take: async (b) => {
    await example(b, 'Formaldehyde');
    await view(b, 'vsepr');
    await formaldehyde(b, 1.45);
    await saveScene(b, file('lesson-1-vsepr'));

    await view(b, 'charge');
    await surface(b, 'esp');
    await formaldehyde(b, 1);
    await saveScene(b, file('lesson-2-charge'));

    await view(b, 'localized');
    await pick(b, [/^C1-O2 π ?-/]);
    await surface(b, 'orbital');
    await formaldehyde(b, 1.45);
    await saveScene(b, file('lesson-3-localized'));

    await view(b, 'delocalized');
    await pick(b, [/LUMO/]);
    await surface(b, 'orbital');
    await formaldehyde(b, 1.2);
    await saveScene(b, file('lesson-4-delocalized'));
  } },
  { name: 'water', take: async (b) => {
    await example(b, 'Water');
    await view(b, 'vsepr');
    // off the molecule's face, where one lone pair would hide the other
    await aim(b, [1, 2, 0], [0.72, -0.12, 0.68], [0, 1, 0], 1.1);
    await saveScene(b, file('show-water'));
  } },
  { name: 'pcl5', take: async (b) => {
    await example(b, 'Phosphorus');
    await view(b, 'vsepr');
    await closer(b, 1.35);
    await saveScene(b, file('show-pcl5'));
  } },
];

const gallery: Shot[] = [
  { name: 'benzene', take: async (b) => {
    await example(b, 'Benzene');
    await view(b, 'delocalized'); // opens on the HOMO
    await surface(b, 'orbital');
    await aim(b, [0, 1, 2], [0.2, -0.8, 0.62], [0, 0, 1], 1.35);
    await saveScene(b, file('show-benzene'));
  } },
  { name: 'nicn4', take: async (b) => {
    await example(b, 'Tetracyano');
    await view(b, 'delocalized');
    // the empty dx²−y² is the lowest empty b1g, not the LUMO, a ligand π* (a2u)
    await pick(b, [/^MO 26 · b1g/]);
    await surface(b, 'orbital');
    await aim(b, [0, 1, 5], [0.25, -0.5, 0.8], [0.35, 1, 0], 1.55);
    await saveScene(b, file('show-nicn4'));
  } },
  { name: 'pyridine', take: async (b) => {
    await example(b, 'Pyridine');
    await view(b, 'localized');
    await pick(b, [/^N1\(LP/]);
    await surface(b, 'orbital');
    await aim(b, [0, 1, 2], [-0.1, -0.6, 0.8], [0, 1, 0], 1.3);
    await saveScene(b, file('show-pyridine'));
  } },
  { name: 'br2', take: async (b) => {
    await build(b, 'BrBr', 'fetched');
    await view(b, 'charge');
    // GFN2-xTB has no σ-hole here; Hartree–Fock does
    await b.run(`const model = document.getElementById('ctrl-charge-model'); model.value = 'hf-esp'; model.dispatchEvent(new Event('change'));`);
    await until(b, `/Hartree/.test(document.getElementById('mol-dipole').title) && document.getElementById('hf-status').classList.contains('hidden')`);
    await surface(b, 'esp');
    await aim(b, [0, 1], [0.72, -0.6, 0.3], [0, 0, 1], 0.62);
    await saveScene(b, file('show-br2'));
  } },
];

const structureTools: Shot[] = [
  { name: 'turn', take: async (b) => {
    await foldSketcher(b);
    await build(b, 'CCCC', 'locally');
    await b.run(`document.querySelector('[data-structure-tool="turn"]').click();`);
    await clickAtoms(b, [1, 2]);
    await sleep(1500);
    // with other browsers at work the scan can look long, and wait for its button
    await b.run(`const scan = document.getElementById('turn-scan'); if (!scan.classList.contains('hidden')) scan.click();`);
    await until(b, `document.querySelector('#turn-curve path') && document.getElementById('turn-scan-status').classList.contains('hidden')`, 120_000);
    await b.run(`
      const angle = document.getElementById('turn-angle');
      angle.value = 65; // gauche
      angle.dispatchEvent(new Event('input', { bubbles: true }));
      angle.dispatchEvent(new Event('change', { bubbles: true }));`);
    await sleep(2500);
    await aim(b, [1, 2, 0], [-0.62, -0.7, 0.35], [0, 0.2, 1], 1.15);
    await saveWithPanel(b, file('tool-turn'));
  } },
  { name: 'donations', take: async (b) => {
    await foldSketcher(b);
    await build(b, 'NC=O', 'locally');
    await view(b, 'localized');
    await b.run(`document.querySelector('#mo-e2 details').open = true;`);
    await b.run(`document.querySelector('#mo-e2 .e2-entry').click();`); // the strongest: N lone pair → C=O π*
    await surface(b, 'orbital', 2);
    await aim(b, [2, 0, 1], [0.05, -0.8, 0.6], [0, 0, 1], 1.35);
    await saveWithPanel(b, file('tool-donations'));
  } },
];

const moreTools: Shot[] = [
  { name: 'flip', take: async (b) => {
    await foldSketcher(b);
    await build(b, 'CC1CCCCC1', 'locally');
    await b.run(`document.querySelector('[data-structure-tool="flip"]').click();`);
    // a ring carbon may sit behind a hydrogen: try each until one is hit
    for (const carbon of [1, 2, 3, 4, 5, 6]) {
      await clickAtoms(b, [carbon]);
      if (await b.run(`return !document.getElementById('flip-ring').classList.contains('hidden');`)) break;
    }
    await until(b, `/kcal/.test(document.getElementById('flip-energy').textContent) && document.getElementById('flip-status').classList.contains('hidden')`);
    await b.run(`const labels = document.getElementById('ctrl-axial-labels'); if (!labels.checked) labels.click();`);
    await aim(b, [1, 3, 5], [0.45, -0.85, 0.3], [0, 0, 1], 1.3);
    await saveWithPanel(b, file('tool-flip'));
  } },
  { name: 'thermo', take: async (b) => {
    await foldSketcher(b);
    await example(b, 'Water');
    await view(b, 'thermo');
    await until(b, `document.querySelector('#thermo-readout .mode-row')`);
    await sleep(1500);
    await saveWithPanel(b, file('tool-thermo'));
  } },
  { name: 'symmetry', take: async (b) => {
    await foldSketcher(b);
    await example(b, 'Ammonia');
    await until(b, `document.querySelector('#symmetry-list button')`);
    await pick(b, [/C₃/, /σ/], '#symmetry-list');
    await aim(b, [1, 2, 3], [0.55, -0.75, 0.38], [0, 0, 1], 0.72);
    await saveWithPanel(b, file('tool-symmetry'));
  } },
  { name: 'nmr', take: async (b) => {
    await foldSketcher(b);
    await build(b, 'CCOC(C)=O', 'fetched');
    await until(b, `document.querySelectorAll('#nmr-list button').length === 3`);
    await pick(b, [/on C3/, /on C4/, /on C6/], '#nmr-list');
    await saveWithPanel(b, file('tool-nmr'));
  } },
];

const hero: Shot[] = [
  { name: 'hero', take: async (b) => {
    await build(b, 'C=CC=O', 'fetched');
    await view(b, 'delocalized');
    await pick(b, [/LUMO/]);
    await surface(b, 'orbital');
    await aim(b, [0, 1, 2], [0.1, -0.75, 0.62], [0, 0, 1], 1.25);
    await enlargeSketch(b);
    await saveWindow(b, file('hero'));
  } },
];

const themes: Shot[] = [
  { name: 'themes', take: async (b) => {
    await build(b, 'Oc1ccccc1', 'fetched');
    await view(b, 'delocalized');
    await surface(b, 'orbital');
    await aim(b, [0, 1, 2], [0.1, -0.7, 0.68], [0, 0, 1], 1.2);
    await enlargeSketch(b);
    for (const theme of ['graphite', 'steel', 'light']) {
      await b.run(`document.querySelector('.theme-option[data-theme-choice="${theme}"]').click();`);
      await sleep(1000);
      await surface(b, 'orbital');
      await saveWindow(b, file(`theme-${theme}`));
    }
  } },
];

const WINDOW = [1600, 1000] as const;
// smaller, so the inspector is legible at half a page's width
const TOOL_WINDOW = [1240, 900] as const;

/** One browser to a group, all at once; each shot starts from a fresh page. */
async function takeGroup(shots: Shot[], [width, height]: readonly [number, number]): Promise<string[]> {
  const wanted = shots.filter((shot) => !only || shot.name === only);
  if (wanted.length === 0) return [];
  const failed: string[] = [];
  const b = await start(width, height);
  try {
    for (const { name, take } of wanted) {
      try {
        await open(b, url);
        await take(b);
        console.log(`  ok    ${name}`);
      } catch (error) {
        failed.push(name);
        console.log(`  FAIL  ${name} — ${(error as Error).message.split('\n')[0]}`);
      }
    }
  } finally {
    await b.close();
  }
  return failed;
}

const groups = [[fourModels, WINDOW], [gallery, WINDOW], [structureTools, TOOL_WINDOW], [moreTools, TOOL_WINDOW], [hero, WINDOW], [themes, WINDOW]] as const;
const names = groups.flatMap(([shots]) => shots.map((shot) => shot.name));
if (only && !names.includes(only)) {
  console.log(`No picture called "${only}". There are: ${names.join(', ')}`);
  process.exit(1);
}
mkdirSync(folder, { recursive: true });
const started = Date.now();
const failed = (await Promise.all(groups.map(([shots, size]) => takeGroup(shots, size)))).flat();
console.log(`\n${failed.length ? `Not taken: ${failed.join(', ')}` : 'All taken'} (${((Date.now() - started) / 1000).toFixed(0)} s), in ${folder}`);
process.exit(failed.length ? 1 : 0);
