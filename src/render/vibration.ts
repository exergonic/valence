/**
 * A normal mode, played: the atoms swing along the mode's displacements and
 * the bonds stretch and turn with them. The existing atom and bond meshes are
 * moved each frame — nothing is rebuilt — and the orbital pictures, labels
 * and surfaces step aside, since none of them would follow the atoms.
 *
 * Real vibrations are ~10¹³ Hz, so the speed is a picture, not a clock: the
 * period scales as 1/ν, so a stiff O–H stretch visibly beats faster than a
 * soft bend — the bond strength the frequency stands for.
 */
import * as THREE from 'three';
import type { Method, SceneContext } from './setup';
import type { Molecule } from '../mol-parser';
import type { NormalMode } from '../chem/gfn2-xtb/normal-modes';
import type { Gfn2Properties } from '../geometry/gfn2-refine';
import { detectPointGroup } from '../geometry/symmetrize';
import { symmetryNumber, thermochemistry, type Thermochemistry } from '../chem/gfn2-xtb/thermochemistry';

/** The largest atom's swing, Å — enough to see, small enough to stay a bond. */
const AMPLITUDE = 0.25;
/** The period at 2000 cm⁻¹, seconds; other modes scale as 2000/ν. */
const PERIOD_AT_2000 = 0.8;

const UP = new THREE.Vector3(0, 1, 0);

/** Start (or restart, after a rebuild made new meshes) the selected mode. */
function startVibration(ctx: SceneContext, mode: NormalMode): void {
  const molecule = ctx.currentMolecule;
  if (!molecule) return;
  const base = molecule.atoms.map((a) => new THREE.Vector3(a.x, a.y, a.z));
  const swing = mode.displacements.map(([x, y, z]) => new THREE.Vector3(x, y, z).multiplyScalar(AMPLITUDE));

  const atoms: Array<{ mesh: THREE.Object3D; index: number }> = [];
  const bonds: Array<{ mesh: THREE.Object3D; a: number; b: number; at: number; offset: THREE.Vector3; length: number }> = [];
  ctx.moleculeGroup.traverse((object) => {
    const data = object.userData as {
      lobeType?: string; atomIndex?: number; atom1Index?: number; atom2Index?: number; span?: [number, number];
    };
    if (data.lobeType === 'atom' && data.atomIndex !== undefined) {
      atoms.push({ mesh: object, index: data.atomIndex });
    } else if (data.lobeType === 'bond' && data.atom1Index !== undefined && data.atom2Index !== undefined) {
      // a mesh covers its stretch of the bond (a stick's half, or all of it),
      // and a double bond's cylinders sit off the axis: keep each one's offset
      const [from, to] = data.span ?? [0, 1];
      const at = (from + to) / 2;
      const centre = base[data.atom1Index].clone().lerp(base[data.atom2Index], at);
      bonds.push({
        mesh: object,
        a: data.atom1Index,
        b: data.atom2Index,
        at,
        offset: object.position.clone().sub(centre),
        length: base[data.atom1Index].distanceTo(base[data.atom2Index]),
      });
    }
  });

  // the atoms and bonds are the picture now; nothing else follows them, so
  // nothing else is shown
  ctx.moleculeGroup.visible = true;
  for (const group of [ctx.orbitalGroup, ctx.labelGroup, ctx.orbitalLabelGroup, ctx.piSystemGroup, ctx.dipoleGroup, ctx.espGroup, ctx.moGroup]) {
    group.visible = false;
  }

  const period = PERIOD_AT_2000 * Math.min(4, Math.max(0.25, 2000 / Math.abs(mode.frequency || 2000)));
  const positions = base.map((p) => p.clone());
  ctx.frame.onFrame = (now) => {
    const s = Math.sin((2 * Math.PI * now) / (period * 1000));
    for (let i = 0; i < base.length; i++) positions[i].copy(base[i]).addScaledVector(swing[i], s);
    for (const { mesh, index } of atoms) mesh.position.copy(positions[index]);
    for (const bond of bonds) {
      const pa = positions[bond.a];
      const pb = positions[bond.b];
      const direction = pb.clone().sub(pa);
      const length = direction.length();
      if (length < 1e-6) continue;
      bond.mesh.position.copy(pa).lerp(pb, bond.at).add(bond.offset);
      bond.mesh.quaternion.setFromUnitVectors(UP, direction.divideScalar(length));
      bond.mesh.scale.set(1, length / bond.length, 1);
    }
  };
}

/** Stop the animation. It is stopped only from syncVibration, at the end of a
 *  rebuild, which has already put every mesh and group back as the view
 *  wants them — the atom layer included. */
function stopVibration(ctx: SceneContext): void {
  ctx.frame.onFrame = null;
}

/**
 * Keep the animation in step with the structure on screen, and tell the
 * Thermo view's panel (ui/thermo-panel.ts, through ctx.onVibrations) what the
 * structure's vibrations are and what they give.
 */
export function syncVibration(ctx: SceneContext, properties: Gfn2Properties | null, electronic: { method: Method; energy: number | null }): void {
  const modes = ctx.vibrations && ctx.vibrations.molecule === ctx.currentMolecule ? ctx.vibrations.modes : null;
  if (!modes) ctx.display.vibrationIndex = null;
  ctx.thermochemistry = ctx.currentMolecule ? thermochemistryOf(ctx.currentMolecule, modes, properties, electronic.energy) : null;
  ctx.onVibrations(ctx.thermochemistry, modes, { method: electronic.method, pending: electronic.energy === null });
  const index = ctx.display.vibrationIndex;
  if (modes && index !== null && modes[index]) startVibration(ctx, modes[index]);
  else stopVibration(ctx);
}

/**
 * The structure's thermochemistry at 298.15 K, 1 atm — when it has vibrations
 * (a GFN2 minimum) and GFN2's single point has given its
 * energy; null otherwise. `energy`, when given, is another method's electronic
 * energy at the same minimum, and takes GFN2's place under the same vibrations:
 * the usual recipe, a better energy on a cheaper method's geometry and thermal
 * correction. The symmetry number comes from the point group the
 * structure has; the spin, from the single point.
 */
export function thermochemistryOf(
  molecule: Molecule,
  modes: NormalMode[] | null,
  properties: Gfn2Properties | null,
  energy: number | null = null,
): Thermochemistry | null {
  if (!modes || modes.length === 0 || !properties || properties.charges.length !== molecule.atoms.length) return null;
  return thermochemistry({
    atoms: molecule.atoms,
    frequencies: modes.map((mode) => mode.frequency),
    energy: energy ?? properties.energy,
    multiplicity: properties.multiplicity,
    symmetryNumber: symmetryNumber(detectPointGroup(molecule)),
  });
}
