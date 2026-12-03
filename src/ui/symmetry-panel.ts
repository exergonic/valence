/**
 * The Structure view's "Symmetry elements": a checkbox that draws the point
 * group's elements over the molecule, the group named, and a list of the
 * elements by kind — the way a character table's header counts them (3 σv) —
 * each row the colour its elements are drawn in. Hovering a row lights that
 * kind and fades the rest, which is how methane's six σd are told from one
 * another; unticking it takes that kind off the picture.
 *
 * Like the Structure view's tools, the elements go off outside the view and
 * come back with it; the checkbox keeps the reader's choice.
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
  const toggle = document.getElementById('ctrl-show-symmetry') as HTMLInputElement;
  const panel = document.getElementById('symmetry-panel')!;
  const group = document.getElementById('symmetry-group')!;
  const list = document.getElementById('symmetry-list')!;
  const note = document.getElementById('symmetry-note')!;
  let inStructureView = true;

  const fill = () => {
    list.replaceChildren();
    if (!toggle.checked || !ctx.currentMolecule) {
      group.textContent = '';
      note.classList.add('hidden');
      return;
    }
    const elements = symmetryOnScreen(ctx);
    group.innerHTML = `Point group <span class="symmetry-symbol">${pointGroupHtml(elements.symbol)}</span>`;
    const hidden = new Set(ctx.display.hiddenSymmetry);
    for (const kind of elementKinds(elements)) {
      const row = document.createElement('li');
      row.innerHTML = `<label class="symmetry-row" title="${kind.about}">`
        + `<input type="checkbox"${hidden.has(kind.label) ? '' : ' checked'} />`
        + `<span class="symmetry-swatch" style="background:${symmetryColor(kind.label, kind.order, kind.principal)}"></span>`
        + `<span class="symmetry-count">${kind.count > 1 ? kind.count : ''}</span>`
        + `<span>${labelHtml(kind.label)}</span>`
        + (kind.principal ? '<span class="symmetry-what">principal</span>' : '')
        + '</label>';
      const box = row.querySelector('input')!;
      box.addEventListener('change', () => {
        const rest = ctx.display.hiddenSymmetry.filter((l) => l !== kind.label);
        ctx.display.hiddenSymmetry = box.checked ? rest : [...rest, kind.label];
        ctx.rerender();
      });
      row.addEventListener('mouseenter', () => {
        highlightSymmetryElements(ctx.symmetryGroup, kind.label);
        ctx.requestRender();
      });
      row.addEventListener('mouseleave', () => {
        highlightSymmetryElements(ctx.symmetryGroup, null);
        ctx.requestRender();
      });
      list.appendChild(row);
    }
    const said = elements.symbol === 'C1'
      ? ['Only the identity, E: no axis, plane or centre of symmetry.']
      : elements.continuous.map((s) => `${s}.`);
    note.textContent = said.join(' ');
    note.classList.toggle('hidden', said.length === 0);
  };

  const sync = () => {
    ctx.display.showSymmetry = toggle.checked && inStructureView;
    panel.classList.toggle('hidden', !toggle.checked);
    fill();
  };

  toggle.addEventListener('change', () => {
    sync();
    ctx.rerender();
  });
  // model-views.ts asks on every change of view, and rebuilds after
  document.addEventListener('structure-tool-off', () => {
    inStructureView = false;
    ctx.display.showSymmetry = false;
  });
  document.addEventListener('structure-tool-resume', () => {
    inStructureView = true;
    ctx.display.showSymmetry = toggle.checked;
  });
  // a new structure has its own elements
  const sceneBuilt = ctx.onSceneBuilt;
  ctx.onSceneBuilt = () => {
    sceneBuilt();
    if (toggle.checked) fill();
  };
  sync();
}
