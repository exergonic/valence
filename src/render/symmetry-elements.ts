/**
 * The point group's symmetry elements over the molecule: each mirror a
 * translucent disc, each proper axis a line labelled Cₙ (the principal axis
 * thicker and in its own colour), the inversion centre a point.
 *
 * The axes and the point draw on top of everything (no depth test): an axis
 * that passes through an atom, or a centre inside one (SF₆'s S), must still
 * be seen, or the element is not there to find. The discs are depth-tested
 * and write no depth, so the molecule shows through them and they never hide
 * each other.
 *
 * Every element is built and only the kinds the reader picked are visible:
 * a hover over another kind in the panel's list shows it without a rebuild.
 * Every object carries its element's label in userData.symmetryLabel, so a
 * kind (all six of methane's σd) is found by name.
 */
import * as THREE from 'three';
import type { Molecule } from '../mol-parser';
import type { SymmetryElements } from '../geometry/symmetry-elements';

/** Beyond the farthest atom centre, so a disc's rim and an axis's ends clear
 *  the atoms drawn there. */
const MARGIN = 0.8;
const AXIS_RADIUS = 0.022;
const PRINCIPAL_RADIUS = 0.04;
const PRINCIPAL_COLOR = 0xe8590c;
/** The other axes by order, so methane's C3 and C2 read apart at a glance. */
const AXIS_COLORS: Record<number, number> = { 2: 0x1c7ed6, 3: 0xd6336c, 4: 0xf59f00, 5: 0x7048e8, 6: 0x0ca678 };
const axisColor = (order: number, principal: boolean) => (principal ? PRINCIPAL_COLOR : AXIS_COLORS[order] ?? 0x1c7ed6);
const INVERSION_COLOR = 0x495057;
const MIRROR_COLOR: Record<string, number> = { σh: 0x2f9e44, σv: 0x1971c2, σd: 0xae3ec9, σ: 0x0c8599 };
const DISC_OPACITY = 0.16;
const RIM_OPACITY = 0.55;
/** What everything else fades to while one class is lit. */
const FADED = 0.25;

/** The colour an element is drawn in, as CSS — for the panel's swatches, so
 *  the list and the scene cannot disagree. */
export function symmetryColor(label: string, order: number, principal: boolean): string {
  const hex = label === 'i' ? INVERSION_COLOR
    : label.startsWith('σ') ? MIRROR_COLOR[label]
      : axisColor(order, principal);
  return `#${hex.toString(16).padStart(6, '0')}`;
}

/** A label sprite: white text on a dark pill, sized in Å. */
function labelSprite(text: string, height = 0.42): THREE.Sprite {
  const canvas = document.createElement('canvas');
  const scale = 4;
  const font = `600 ${16 * scale}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
  const measure = canvas.getContext('2d')!;
  measure.font = font;
  const width = Math.ceil(measure.measureText(text).width) + 16 * scale;
  canvas.width = width;
  canvas.height = 26 * scale;
  const c = canvas.getContext('2d')!;
  c.fillStyle = 'rgba(0,0,0,0.6)';
  c.beginPath();
  c.roundRect(0, 0, canvas.width, canvas.height, canvas.height / 2);
  c.fill();
  c.fillStyle = '#ffffff';
  c.font = font;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(text, canvas.width / 2, canvas.height / 2 + scale);
  const texture = new THREE.CanvasTexture(canvas);
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set((height * canvas.width) / canvas.height, height, 1);
  sprite.renderOrder = 12;
  return sprite;
}

/** Every material's resting opacity is kept, so a highlight can be undone. */
function tag(object: THREE.Object3D, label: string): void {
  object.userData.symmetryLabel = label;
  const material = (object as THREE.Mesh).material as THREE.Material;
  object.userData.restingOpacity = material.opacity;
}

export function renderSymmetryElements(group: THREE.Group, molecule: Molecule, elements: SymmetryElements, selection: readonly string[]): void {
  const centre = new THREE.Vector3(...elements.centre);
  const offsets = molecule.atoms.map((a) => new THREE.Vector3(a.x, a.y, a.z).sub(centre));
  const reach = Math.max(0, ...offsets.map((p) => p.length())) + MARGIN;
  const up = new THREE.Vector3(0, 1, 0);

  for (const axis of elements.axes) {
    const direction = new THREE.Vector3(...axis.direction);
    const radius = axis.principal ? PRINCIPAL_RADIUS : AXIS_RADIUS;
    const line = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius, 2 * reach, 12, 1),
      new THREE.MeshBasicMaterial({ color: axisColor(axis.order, axis.principal), transparent: true, opacity: 0.9, depthTest: false }),
    );
    line.position.copy(centre);
    line.quaternion.setFromUnitVectors(up, direction);
    line.renderOrder = 11;
    tag(line, axis.label);
    group.add(line);
    // one label, just past one end: either end would do
    const label = labelSprite(axis.label);
    label.position.copy(centre).addScaledVector(direction, reach + 0.25);
    tag(label, axis.label);
    group.add(label);
  }

  for (const mirror of elements.mirrors) {
    const normal = new THREE.Vector3(...mirror.normal);
    // the disc's radius: the farthest atom measured in the plane
    const inPlane = Math.max(0, ...offsets.map((p) => p.clone().addScaledVector(normal, -p.dot(normal)).length())) + MARGIN;
    const color = MIRROR_COLOR[mirror.label];
    const orientation = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(inPlane, 64),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: DISC_OPACITY, side: THREE.DoubleSide, depthWrite: false }),
    );
    disc.position.copy(centre);
    disc.quaternion.copy(orientation);
    tag(disc, mirror.label);
    group.add(disc);
    const rimPoints = Array.from({ length: 96 }, (_, k) => {
      const t = (2 * Math.PI * k) / 96;
      return new THREE.Vector3(inPlane * Math.cos(t), inPlane * Math.sin(t), 0);
    });
    const rim = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(rimPoints),
      new THREE.LineBasicMaterial({ color, transparent: true, opacity: RIM_OPACITY, depthWrite: false }),
    );
    rim.position.copy(centre);
    rim.quaternion.copy(orientation);
    tag(rim, mirror.label);
    group.add(rim);
  }

  if (elements.inversion && elements.symbol !== 'Kh') {
    const point = new THREE.Mesh(
      new THREE.SphereGeometry(0.09, 20, 14),
      new THREE.MeshBasicMaterial({ color: INVERSION_COLOR, transparent: true, opacity: 0.95, depthTest: false }),
    );
    point.position.copy(centre);
    point.renderOrder = 11;
    tag(point, 'i');
    group.add(point);
    const label = labelSprite('i', 0.36);
    label.position.copy(centre).add(new THREE.Vector3(0.22, 0.22, 0));
    tag(label, 'i');
    group.add(label);
  }
  highlightSymmetryElements(group, null, selection);
}

/** Bring one kind of element forward, picked or not, and fade the picked
 *  ones behind it; null shows the picked kinds alone, as they rest. */
export function highlightSymmetryElements(group: THREE.Group, label: string | null, selection: readonly string[]): void {
  for (const object of group.children) {
    const material = (object as THREE.Mesh).material as THREE.Material;
    const resting = object.userData.restingOpacity as number;
    const kind = object.userData.symmetryLabel as string;
    const picked = selection.includes(kind);
    object.visible = picked || kind === label;
    if (label === null) material.opacity = resting;
    else if (kind === label) material.opacity = Math.min(1, resting * 2.2);
    else material.opacity = resting * FADED;
  }
}

/** Empty the group and free what it held — the discs' rims are lines and the
 *  labels sprites, which the scene's own mesh-only clearing would leave. */
export function clearSymmetryElements(group: THREE.Group): void {
  for (const object of [...group.children]) {
    group.remove(object);
    const drawn = object as THREE.Mesh;
    drawn.geometry?.dispose();
    const material = drawn.material as THREE.Material & { map?: THREE.Texture | null };
    material.map?.dispose();
    material.dispose();
  }
}
