/**
 * The Structure view's "Stereochemistry": each stereocentre with its R or S,
 * each stereogenic double bond with its E or Z, read from the structure on
 * screen. The list works as the NMR environments' does: a hover marks one on
 * the molecule, a click keeps the mark, another takes it away; nothing is
 * marked until picked. It is a list, not a Labels option, so the atoms keep
 * whatever labels the reader has chosen (decided with the user, 2026-12-09).
 *
 * The descriptors come from OpenChemLib, in the chunk fetched when the first
 * structure is built (as nmr-panel.ts). A pick is kept by a key the centre
 * keeps in every conformer, so it outlasts a turned bond — and the descriptor
 * beside it follows the geometry: a double bond turned past 90° goes from E
 * to Z under the reader's eyes. The marks go off outside the Structure view.
 */
import type { SceneContext } from '../render';
import { highlightStereodescriptor } from '../render';
import type { Molecule } from '../mol-parser';

/** C1, H7: the names the Element + number labels print. */
const atomName = (molecule: Molecule, i: number) => `${molecule.atoms[i].element}${i + 1}`;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function setupStereoPanel(ctx: SceneContext): void {
  const section = document.getElementById('stereo-section')!;
  const count = document.getElementById('stereo-count')!;
  const list = document.getElementById('stereo-list')!;

  const toggle = (key: string) => {
    const picked = ctx.display.stereoSelection;
    ctx.display.stereoSelection = picked.includes(key) ? picked.filter((p) => p !== key) : [...picked, key];
    fill();
    ctx.rerender();
  };

  const row = (key: string, name: string, descriptor: string, about: string) => {
    const picked = ctx.display.stereoSelection.includes(key);
    const button = document.createElement('button');
    button.className = `orb-item${picked ? ' selected' : ''}`;
    button.setAttribute('aria-pressed', String(picked));
    button.title = about;
    button.innerHTML = `<span class="orb-dot stereo-dot${picked ? ' picked' : ''}"></span>`
      + `<span class="orb-type">${name}</span>`
      + `<span class="stereo-descriptor">${descriptor}</span>`;
    button.addEventListener('click', () => toggle(key));
    button.addEventListener('mouseenter', () => {
      highlightStereodescriptor(ctx.stereoGroup, key, ctx.display.stereoSelection);
      ctx.requestRender();
    });
    button.addEventListener('mouseleave', () => {
      highlightStereodescriptor(ctx.stereoGroup, null, ctx.display.stereoSelection);
      ctx.requestRender();
    });
    list.appendChild(button);
  };

  const fill = () => {
    list.replaceChildren();
    const molecule = ctx.currentMolecule;
    const found = molecule && ctx.stereo?.molecule === molecule ? ctx.stereo.descriptors : null;
    const any = !!found && found.centres.length + found.bonds.length > 0;
    section.classList.toggle('hidden', !any);
    if (!molecule || !found || !any) return;
    const parts = [];
    if (found.centres.length > 0) parts.push(plural(found.centres.length, 'stereocentre', 'stereocentres'));
    if (found.bonds.length > 0) parts.push(plural(found.bonds.length, 'stereogenic bond', 'stereogenic bonds'));
    count.textContent = parts.join(', ');
    for (const centre of found.centres) {
      const name = atomName(molecule, centre.atom);
      const about = centre.descriptor === '?' ? `${name}: a stereocentre whose descriptor could not be decided`
        : centre.descriptor === 'M' || centre.descriptor === 'P' ? `${name}: the centre of a chiral allene, its axis ${centre.descriptor}`
          : `${name}: a stereocentre, ${centre.descriptor}`;
      row(centre.key, name, centre.descriptor, about);
    }
    for (const bond of found.bonds) {
      const [a, b] = bond.atoms.map((i) => atomName(molecule, i));
      const double = bond.descriptor === 'E' || bond.descriptor === 'Z';
      const about = bond.descriptor === '?' ? `${a}–${b}: stereogenic, its descriptor not decided`
        : double ? `${a}=${b}: a stereogenic double bond, ${bond.descriptor}` : `${a}–${b}: a chiral axis, ${bond.descriptor}`;
      row(bond.key, double ? `${a}=${b}` : `${a}–${b}`, bond.descriptor, about);
    }
  };

  const read = async (molecule: Molecule) => {
    const { stereodescriptors } = await import('../chem/stereodescriptors');
    if (ctx.currentMolecule !== molecule) return; // a newer structure is on screen
    ctx.stereo = { molecule, descriptors: stereodescriptors(molecule) };
    fill();
    ctx.rerender();
  };

  // model-views.ts asks on every change of view, and rebuilds after
  document.addEventListener('structure-tool-off', () => {
    ctx.display.showStereo = false;
  });
  document.addEventListener('structure-tool-resume', () => {
    ctx.display.showStereo = true;
  });
  const sceneBuilt = ctx.onSceneBuilt;
  ctx.onSceneBuilt = () => {
    sceneBuilt();
    fill();
    const molecule = ctx.currentMolecule;
    if (molecule && ctx.stereo?.molecule !== molecule) void read(molecule);
  };
}
