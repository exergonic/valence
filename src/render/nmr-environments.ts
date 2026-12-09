/**
 * The ¹H and ¹³C environments on the molecule: a translucent halo, in the
 * environment's colour, around every atom in it — the atoms that give one
 * NMR signal wear one colour.
 *
 * A halo, not a recoloured atom: the atom keeps its element's colour and its
 * style, and the halo shows through every atom style and representation.
 * Every environment is built and only the picked ones are visible, so a hover
 * over the panel's list shows another without a rebuild — as the symmetry
 * elements are drawn (symmetry-elements.ts).
 */
import * as THREE from 'three';
import type { Molecule } from '../mol-parser';
import type { NmrEnvironments } from '../chem/nmr-environments';
import type { DisplaySettings } from './setup';
import { getVdwRadius, getVisualRadius } from './chem-data';
import { stickRadius } from './bonds';

/** One colour per environment, in list order: distinct hues that are neither
 *  white nor grey, so a halo never reads as an H or a C. */
const PALETTE = [0xe8590c, 0x1c7ed6, 0x2f9e44, 0xae3ec9, 0xf59f00, 0x0ca678, 0xd6336c, 0x7048e8, 0x1098ad, 0x74b816];
/** The carbon list starts half-way round the palette, so a picked carbon and
 *  a picked proton list's first rows do not share a colour. */
const CARBON_OFFSET = 5;
const HALO_OPACITY = 0.42;
const FADED = 0.3;

export function nmrColor(nucleus: 'H' | 'C', position: number): string {
  const hex = PALETTE[(position + (nucleus === 'C' ? CARBON_OFFSET : 0)) % PALETTE.length];
  return `#${hex.toString(16).padStart(6, '0')}`;
}

/** Around the atom as drawn: well clear of a ball, just clear of a vdW sphere. */
export function haloRadius(element: string, display: DisplaySettings): number {
  if (display.representation === 'space-filling') return getVdwRadius(element) * 1.08;
  const drawn = display.representation === 'stick' ? stickRadius(display) : getVisualRadius(element) * display.atomScale;
  return Math.max(drawn * 1.6, drawn + 0.2);
}

export function renderNmrEnvironments(group: THREE.Group, molecule: Molecule, environments: NmrEnvironments, display: DisplaySettings): void {
  const lists = [['H', environments.proton], ['C', environments.carbon]] as const;
  for (const [nucleus, list] of lists) {
    list.forEach((environment, position) => {
      const color = new THREE.Color(nmrColor(nucleus, position));
      for (const i of environment.atoms) {
        const atom = molecule.atoms[i];
        const halo = new THREE.Mesh(
          new THREE.SphereGeometry(haloRadius(atom.element, display), 32, 24),
          new THREE.MeshBasicMaterial({ color, transparent: true, opacity: HALO_OPACITY, depthWrite: false }),
        );
        halo.position.set(atom.x, atom.y, atom.z);
        halo.userData.nmrId = environment.id;
        group.add(halo);
      }
    });
  }
  highlightNmrEnvironment(group, null, display.nmrSelection);
}

/** Bring one environment forward, picked or not, and fade the picked ones
 *  behind it; null shows the picked environments alone. */
export function highlightNmrEnvironment(group: THREE.Group, id: string | null, selection: readonly string[]): void {
  for (const object of group.children) {
    const halo = object as THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
    const own = halo.userData.nmrId as string;
    halo.visible = selection.includes(own) || own === id;
    halo.material.opacity = id === null || own === id ? HALO_OPACITY : HALO_OPACITY * FADED;
  }
}

export function clearNmrEnvironments(group: THREE.Group): void {
  for (const object of [...group.children]) {
    group.remove(object);
    const halo = object as THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
    halo.geometry.dispose();
    halo.material.dispose();
  }
}
