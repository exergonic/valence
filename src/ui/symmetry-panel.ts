/**
 * The Structure view's "Symmetry elements": the point group named, and its
 * elements listed by kind — the way a character table's header counts them
 * (3 σv) — for any structure that has one. The list works as the localized
 * orbitals' does: a hover brings a kind forward on the molecule, picked or
 * not, and fades the rest; a click keeps it drawn, and another takes it away.
 * Nothing is drawn until picked: methane's thirteen elements at once are a
 * thicket, and the lesson is usually one kind at a time. A structure with no
 * symmetry says so, rather than leaving the reader to wonder where the list is.
 *
 * Each row's dot is ringed in the colour its elements are drawn in, and
 * filled while they are drawn. The list is the Structure view's, but what
 * is picked there stays drawn in every view: an MO's nodal planes, a
 * vibration's symmetry, are read against the same mirrors and axes.
 */
import type { SceneContext } from '../render';
import { highlightSymmetryElements, symmetryColor, symmetryOnScreen } from '../render';
import type { SymmetryAxis, SymmetryElements } from '../geometry/symmetry-elements';

interface ElementKind {
  label: string;
  count: number;
  principal: boolean;
  /** the axes' order, which picks their colour; 0 for a mirror or i */
  order: number;
  /** what the operation does, for the row's tooltip */
  about: string;
}

/** D6h → D<sub>6h</sub>: everything after the first letter is a subscript. */
function pointGroupHtml(symbol: string): string {
  return `${symbol[0]}<sub>${symbol.slice(1)}</sub>`;
}

/** σd → σ<sub>d</sub>; an axis label keeps its Unicode subscripts. */
function labelHtml(label: string): string {
  return label.length === 2 && label[0] === 'σ' ? `σ<sub>${label[1]}</sub>` : label;
}

function axisAbout(axis: SymmetryAxis): string {
  if (!Number.isFinite(axis.order)) {
    return axis.improperOrder
      ? 'Any turn at all about the molecule’s axis — and any turn followed by a reflection through the plane across it at the centre (S∞).'
      : 'Any turn at all about the molecule’s axis.';
  }
  const what = [`Turn by ${360 / axis.order}° about this line`];
  const lower = axis.properOrders.slice(1);
  if (lower.length > 0) what.push(`so it is also ${lower.map((n) => `C${n}`).join(' and ')}`);
  if (axis.improperOrder) {
    what.push(`and an S${axis.improperOrder}: turn by ${360 / axis.improperOrder}°, then reflect through the plane perpendicular to the line`);
  }
  let about = `${what.join('; ')}.`;
  if (axis.principal) about += ' The principal axis: the one of highest order.';
  return about;
}

function mirrorAbout(label: string, symbol: string): string {
  if (symbol === 'Td' || (symbol === 'Oh' && label === 'σd')) return 'A mirror containing two of the C3 axes';
  if (label === 'σh') {
    if (symbol === 'Cs') return 'The structure’s only mirror';
    if (symbol === 'Oh' || symbol === 'Th') return 'A mirror perpendicular to a C4 or C2 axis, through the centre';
    return 'A mirror perpendicular to the principal axis';
  }
  if (label === 'σv') return 'A mirror containing the principal axis';
  if (label === 'σd') return 'A mirror containing the principal axis, between two C2 axes across it, or between two σv';
  return 'One of three mutually perpendicular mirrors';
}

/** The elements by kind, in the order they are listed: axes, mirrors, i. */
function elementKinds(elements: SymmetryElements): ElementKind[] {
  const kinds: ElementKind[] = [];
  const add = (label: string, order: number, principal: boolean, about: string) => {
    const kind = kinds.find((k) => k.label === label);
    if (kind) kind.count++;
    else kinds.push({ label, count: 1, order, principal, about });
  };
  for (const axis of elements.axes) add(axis.label, axis.order, axis.principal, axisAbout(axis));
  for (const mirror of elements.mirrors) add(mirror.label, 0, false, mirrorAbout(mirror.label, elements.symbol));
  if (elements.inversion && elements.symbol !== 'Kh') {
    add('i', 0, false, 'The inversion centre: every atom has a twin straight through it, as far out on the other side');
  }
  return kinds;
}

export function setupSymmetryPanel(ctx: SceneContext): void {
  const section = document.getElementById('symmetry-section')!;
  const group = document.getElementById('symmetry-group')!;
  const list = document.getElementById('symmetry-list')!;
  const note = document.getElementById('symmetry-note')!;
  const reading = document.getElementById('symmetry-reading')!;

  const toggle = (label: string) => {
    const picked = ctx.display.symmetrySelection;
    ctx.display.symmetrySelection = picked.includes(label) ? picked.filter((l) => l !== label) : [...picked, label];
    fill();
    ctx.rerender();
  };

  const fill = () => {
    list.replaceChildren();
    const elements = ctx.currentMolecule ? symmetryOnScreen(ctx) : null;
    const kinds = elements ? elementKinds(elements) : [];
    const none = elements?.symbol === 'C1';
    section.classList.toggle('hidden', kinds.length === 0 && !none);
    reading.classList.toggle('hidden', none);
    if (none) {
      group.innerHTML = `No symmetry detected <span class="symmetry-symbol">(${pointGroupHtml('C1')})</span>`;
      note.classList.add('hidden');
      return;
    }
    if (!elements || kinds.length === 0) return;
    group.innerHTML = `Point group <span class="symmetry-symbol">${pointGroupHtml(elements.symbol)}</span>`;
    for (const kind of kinds) {
      const picked = ctx.display.symmetrySelection.includes(kind.label);
      const colour = symmetryColor(kind.label, kind.order, kind.principal);
      const row = document.createElement('button');
      row.className = `orb-item${picked ? ' selected' : ''}`;
      row.title = kind.about;
      row.setAttribute('aria-pressed', String(picked));
      row.innerHTML = `<span class="orb-dot" style="border-color:${colour}${picked ? `;background:${colour}` : ''}"></span>`
        + `<span class="symmetry-count">${kind.count > 1 ? kind.count : ''}</span>`
        + `<span class="orb-type">${labelHtml(kind.label)}</span>`
        + (kind.principal ? '<span class="orb-tag">PRINCIPAL</span>' : '');
      row.addEventListener('click', () => toggle(kind.label));
      row.addEventListener('mouseenter', () => {
        highlightSymmetryElements(ctx.symmetryGroup, kind.label, ctx.display.symmetrySelection);
        ctx.requestRender();
      });
      row.addEventListener('mouseleave', () => {
        highlightSymmetryElements(ctx.symmetryGroup, null, ctx.display.symmetrySelection);
        ctx.requestRender();
      });
      list.appendChild(row);
    }
    note.textContent = elements.continuous.map((s) => `${s}.`).join(' ');
    note.classList.toggle('hidden', elements.continuous.length === 0);
  };

  // a new structure has its own elements; picks are kept by name, so a kind
  // the new one has too (σv from water to ammonia) stays drawn
  const sceneBuilt = ctx.onSceneBuilt;
  ctx.onSceneBuilt = () => {
    sceneBuilt();
    fill();
  };
}
