/**
 * The stereodescriptors on the molecule: a ring around each stereocentre,
 * with its R or S beside it, and a ring on each atom of a stereogenic double
 * bond, with its E or Z at the bond's middle.
 *
 * Rings, where the NMR environments are filled halos, so the two never read
 * as one when both are marked. Each ring and label is a sprite: it faces the
 * reader from any side, and draws over the atoms, so a centre at the back is
 * still found. The label is anchored up and right of its point on screen, off
 * the atom. Every mark is built and only the picked ones are visible, so a
 * hover over the panel's list shows another without a rebuild.
 */
import * as THREE from 'three';
import type { Molecule } from '../mol-parser';
import type { Stereodescriptors } from '../chem/stereodescriptors';
import type { DisplaySettings } from './setup';
import { haloRadius } from './nmr-environments';

const RING_COLOR = '#f59f00';
const MARK_OPACITY = 0.95;
const FADED = 0.3;

function ringSprite(radius: number): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const c = canvas.getContext('2d')!;
  c.strokeStyle = RING_COLOR;
  c.lineWidth = 9;
  c.beginPath();
  c.arc(64, 64, 56, 0, Math.PI * 2);
  c.stroke();
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: new THREE.CanvasTexture(canvas), transparent: true, depthTest: false, depthWrite: false,
  }));
  sprite.scale.set(2 * radius, 2 * radius, 1);
  sprite.renderOrder = 12;
  return sprite;
}

function labelSprite(text: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 104;
  canvas.height = 104;
  const c = canvas.getContext('2d')!;
  c.fillStyle = RING_COLOR;
  c.beginPath();
  c.arc(52, 52, 48, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = '#1a1a1a';
  c.font = '700 64px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(text, 52, 56);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: new THREE.CanvasTexture(canvas), transparent: true, depthTest: false, depthWrite: false,
  }));
  sprite.scale.set(0.62, 0.62, 1);
  // drawn up and right of its point on screen, clear of the atom
  sprite.center.set(-0.15, -0.15);
  sprite.renderOrder = 13;
  return sprite;
}

export function renderStereodescriptors(group: THREE.Group, molecule: Molecule, found: Stereodescriptors, display: DisplaySettings): void {
  const at = (i: number) => new THREE.Vector3(molecule.atoms[i].x, molecule.atoms[i].y, molecule.atoms[i].z);
  const add = (sprite: THREE.Sprite, position: THREE.Vector3, key: string) => {
    sprite.position.copy(position);
    sprite.userData.stereoKey = key;
    group.add(sprite);
  };
  for (const centre of found.centres) {
    const radius = haloRadius(molecule.atoms[centre.atom].element, display);
    add(ringSprite(radius), at(centre.atom), centre.key);
    add(labelSprite(centre.descriptor), at(centre.atom), centre.key);
  }
  for (const bond of found.bonds) {
    for (const i of bond.atoms) add(ringSprite(haloRadius(molecule.atoms[i].element, display)), at(i), bond.key);
    add(labelSprite(bond.descriptor), at(bond.atoms[0]).add(at(bond.atoms[1])).multiplyScalar(0.5), bond.key);
  }
  highlightStereodescriptor(group, null, display.stereoSelection);
}

/** Bring one mark forward, picked or not, and fade the picked ones behind
 *  it; null shows the picked marks alone. */
export function highlightStereodescriptor(group: THREE.Group, key: string | null, selection: readonly string[]): void {
  for (const object of group.children) {
    const sprite = object as THREE.Sprite;
    const own = sprite.userData.stereoKey as string;
    sprite.visible = selection.includes(own) || own === key;
    sprite.material.opacity = key === null || own === key ? MARK_OPACITY : MARK_OPACITY * FADED;
  }
}

export function clearStereodescriptors(group: THREE.Group): void {
  for (const object of [...group.children]) {
    group.remove(object);
    const sprite = object as THREE.Sprite;
    sprite.material.map?.dispose();
    sprite.material.dispose();
  }
}
