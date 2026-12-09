/**
 * The Structure view's "NMR environments": the ¹H or ¹³C environments of the
 * structure on screen, one row per signal, a switch between the two nuclei.
 * The list works as the symmetry elements' and the localized orbitals' do: a
 * hover marks an environment's atoms on the molecule, picked or not; a click
 * keeps them marked, and another takes the marks away. Nothing is marked
 * until picked.
 *
 * OpenChemLib is 1.1 MB, so the module that uses it is fetched the first time
 * a structure is built, not at startup; the section appears when it has read
 * the structure. A pick is kept by OpenChemLib's id for the environment, the
 * same in every conformer, so it outlasts a turned bond or a flipped ring and
 * lapses with a different molecule.
 *
 * Like the Structure view's tools, the marks go off outside the view and come
 * back with it: a playing vibration would carry the atoms out of them.
 */
import type { SceneContext } from '../render';
import { highlightNmrEnvironment, nmrColor } from '../render';
import type { Molecule } from '../mol-parser';
import type { NmrEnvironment } from '../chem/nmr-environments';

/** C1, H7: the names the Element + number labels print. */
const atomName = (molecule: Molecule, i: number) => `${molecule.atoms[i].element}${i + 1}`;

export function setupNmrPanel(ctx: SceneContext): void {
  const section = document.getElementById('nmr-section')!;
  const count = document.getElementById('nmr-count')!;
  const list = document.getElementById('nmr-list')!;
  const nucleusButtons = [...document.querySelectorAll<HTMLButtonElement>('#nmr-nucleus [data-nucleus]')];

  const toggle = (id: string) => {
    const picked = ctx.display.nmrSelection;
    ctx.display.nmrSelection = picked.includes(id) ? picked.filter((p) => p !== id) : [...picked, id];
    fill();
    ctx.rerender();
  };

  const fill = () => {
    list.replaceChildren();
    const molecule = ctx.currentMolecule;
    const environments = molecule && ctx.nmr?.molecule === molecule ? ctx.nmr.environments : null;
    const has = { H: (environments?.proton.length ?? 0) > 0, C: (environments?.carbon.length ?? 0) > 0 };
    section.classList.toggle('hidden', !has.H && !has.C);
    if (!molecule || !environments || (!has.H && !has.C)) return;
    // a molecule with no hydrogens (CCl₄) shows its carbons
    if (!has[ctx.display.nmrNucleus]) ctx.display.nmrNucleus = has.H ? 'H' : 'C';
    const nucleus = ctx.display.nmrNucleus;
    for (const button of nucleusButtons) {
      const own = button.dataset.nucleus as 'H' | 'C';
      button.classList.toggle('active', own === nucleus);
      button.disabled = !has[own];
    }
    const shown: NmrEnvironment[] = nucleus === 'H' ? environments.proton : environments.carbon;
    count.textContent = `${shown.length} ${nucleus === 'H' ? '¹H' : '¹³C'} environment${shown.length === 1 ? '' : 's'}`;
    shown.forEach((environment, position) => {
      const picked = ctx.display.nmrSelection.includes(environment.id);
      const colour = nmrColor(nucleus, position);
      const where = environment.on.map((i) => atomName(molecule, i)).join(', ');
      const row = document.createElement('button');
      row.className = `orb-item${picked ? ' selected' : ''}`;
      row.setAttribute('aria-pressed', String(picked));
      row.title = nucleus === 'H'
        ? `${environment.atoms.length} equivalent H (${environment.atoms.map((i) => atomName(molecule, i)).join(', ')}) on ${where}: one ¹H signal`
        : `${environment.atoms.length} equivalent C (${where}): one ¹³C signal`;
      row.innerHTML = `<span class="orb-dot" style="border-color:${colour}${picked ? `;background:${colour}` : ''}"></span>`
        + `<span class="symmetry-count">${environment.atoms.length}${nucleus}</span>`
        + `<span class="orb-type">${nucleus === 'H' ? `on ${where}` : where}</span>`;
      row.addEventListener('click', () => toggle(environment.id));
      row.addEventListener('mouseenter', () => {
        highlightNmrEnvironment(ctx.nmrGroup, environment.id, ctx.display.nmrSelection);
        ctx.requestRender();
      });
      row.addEventListener('mouseleave', () => {
        highlightNmrEnvironment(ctx.nmrGroup, null, ctx.display.nmrSelection);
        ctx.requestRender();
      });
      list.appendChild(row);
    });
  };

  for (const button of nucleusButtons) {
    button.addEventListener('click', () => {
      ctx.display.nmrNucleus = button.dataset.nucleus as 'H' | 'C';
      fill();
    });
  }

  // OpenChemLib reads each new structure once, off the critical path
  const read = async (molecule: Molecule) => {
    const { nmrEnvironments } = await import('../chem/nmr-environments');
    if (ctx.currentMolecule !== molecule) return; // a newer structure is on screen
    ctx.nmr = { molecule, environments: nmrEnvironments(molecule) };
    fill();
    ctx.rerender();
  };

  // model-views.ts asks on every change of view, and rebuilds after
  document.addEventListener('structure-tool-off', () => {
    ctx.display.showNmr = false;
  });
  document.addEventListener('structure-tool-resume', () => {
    ctx.display.showNmr = true;
  });
  const sceneBuilt = ctx.onSceneBuilt;
  ctx.onSceneBuilt = () => {
    sceneBuilt();
    fill();
    const molecule = ctx.currentMolecule;
    if (molecule && ctx.nmr?.molecule !== molecule) void read(molecule);
  };
}
