import type { Molecule } from '../mol-parser';
import { VALENCE_ELECTRONS } from './valence-electrons';
import { idealVseprVectors } from './vsepr/ideal-vsepr-vectors';
import { vecNormalize, crossProduct, rotateRodrigues } from '../utils/vec3';

// Nonmetals and the semimetals only (SiH₄, GeH₄, AsH₃, SbH₃, H₂Te and BH₃
// are the textbook hydrides). A metal or a noble gas gets no hydrogen it was
// not drawn with: a sketched Na is sodium, not NaH, and Sn is tin, not SnH₄.
// The sketch is the specification; hydrogens on a metal are the user's to
// draw.
const TAKES_HYDROGENS = new Set([
  'H',
  'B', 'C', 'N', 'O', 'F',
  'Si', 'P', 'S', 'Cl',
  'Ge', 'As', 'Se', 'Br',
  'Sb', 'Te', 'I',
]);

/** True for the elements that take implicit hydrogens — the nonmetals and
 *  semimetals; a metal or a noble gas carries only the hydrogens drawn. */
export function takesImplicitHydrogens(element: string): boolean {
  return TAKES_HYDROGENS.has(element);
}

/**
 * The σ bonds an atom usually forms, by the octet rule: the electrons it has
 * to share or the ones it lacks for a filled shell, whichever is fewer (a
 * duet for H). C has 4 and forms 4; N has 5, lacks 3, forms 3; O 2; F 1.
 *
 * A formal charge changes its valence electrons, and the atom forms the bonds
 * of the neutral atom with that many — the isoelectronic one: N⁺ has C's four
 * (ammonium, four bonds), C⁺ has B's three (a carbocation, three), O⁻ has F's
 * seven (alkoxide, one), O²⁻ and N³⁻ have Ne's eight (oxide, nitride: none).
 * One rule for every charge; a table of the ±1 states stood here until
 * 2026-12-09 and left any other charge at the neutral count.
 *
 * Hypervalence is never assumed: an S drawn with two bonds is a thiol or a
 * sulfide; SF₆'s six bonds are drawn, and then nothing is filled.
 */
function usualBondCount(element: string, charge: number): number {
  const shell = element === 'H' ? 2 : 8;
  const electrons = VALENCE_ELECTRONS[element] - charge;
  if (electrons < 0 || electrons > shell) return 0;
  return Math.min(electrons, shell - electrons);
}

/**
 * The hydrogens each atom is missing: its usual bond count (shifted by its
 * formal charge, one fewer for each radical dot) less the bond orders it
 * already has; zero for a metal or a
 * noble gas. Read by the filler below and by the fetch guard, which checks
 * that a remote structure has the hydrogens the local pipeline would give.
 */
export function implicitHydrogenCounts(molecule: Molecule): number[] {
  const bondOrderSum: number[] = new Array(molecule.atoms.length).fill(0);
  for (const bond of molecule.bonds) {
    bondOrderSum[bond.atom1Index] += bond.order;
    bondOrderSum[bond.atom2Index] += bond.order;
  }
  return molecule.atoms.map((atom, i) => {
    if (!takesImplicitHydrogens(atom.element)) return 0;
    // A formal charge changes how many bonds the atom wants: a drawn
    // carbocation (C⁺, two ring bonds) fills ONE hydrogen, not two —
    // without this the local path silently neutralizes the ion while
    // PubChem/CIR (explicit Hs in their SDFs) respect it.
    const target = usualBondCount(atom.element, atom.charge ?? 0);
    // each dot keeps one of those bonding electrons nonbonding: the drawn CH•
    // of a cyclohexadienyl radical gets one hydrogen, not two; methylcarbene's
    // drawn C•• one, not three
    return Math.max(0, target - (atom.radical ?? 0) - bondOrderSum[i]);
  });
}

const BOND_LENGTH = 1.0;

/**
 * Place missing hydrogens using ideal VSEPR geometry.
 *
 * For tetrahedral centers (4 σ bonds total), the four ideal tetrahedral
 * vertices are rotated so the existing bonds align with their matching
 * vertices; the remaining vertices point to the H positions. This gives
 * a proper 3D starting geometry instead of the old planar 120° fallback.
 *
 * For other coordination numbers (linear, trigonal, etc.), the same
 * ideal-vector matching applies. When the existing bonds are degenerate
 * (collinear), the rotation is skipped and H's land on whatever ideal
 * vertices remain.
 */
export function fillMissingHydrogens(molecule: Molecule): Molecule {
  const atoms = [...molecule.atoms];
  const bonds = [...molecule.bonds];
  let nextIndex = atoms.length;
  let hAdded = 0;

  const missingHydrogens = implicitHydrogenCounts(molecule);
  for (let i = 0; i < missingHydrogens.length; i++) {
    const atom = atoms[i];
    const missing = missingHydrogens[i];
    if (missing === 0) continue;

    // Existing bond directions from this atom.
    const existingDirs: [number, number, number][] = [];
    for (const bond of bonds) {
      const ni = bond.atom1Index === i ? bond.atom2Index :
                 bond.atom2Index === i ? bond.atom1Index : -1;
      if (ni >= 0) {
        const n = atoms[ni];
        existingDirs.push([n.x - atom.x, n.y - atom.y, n.z - atom.z]);
      }
    }

    const totalCoordination = existingDirs.length + missing;
    const idealDirs = idealVseprVectors(totalCoordination);

    // Match each existing bond to its closest ideal vertex, then use
    // the remaining vertices for H placement.
    const used = new Set<number>();
    for (const dir of existingDirs) {
      const d = vecNormalize(dir);
      let bestDot = -Infinity;
      let bestIdx = -1;
      for (let k = 0; k < idealDirs.length; k++) {
        if (used.has(k)) continue;
        const dot = d[0] * idealDirs[k][0] + d[1] * idealDirs[k][1] + d[2] * idealDirs[k][2];
        if (dot > bestDot) {
          bestDot = dot;
          bestIdx = k;
        }
      }
      if (bestIdx >= 0) used.add(bestIdx);
    }

    const hVerts = idealDirs.filter((_, k) => !used.has(k));

    // If the existing bonds span a non-degenerate axis, rotate the ideal
    // frame so the first existing bond aligns with its matched vertex.
    // This orients the H's in 3D rather than leaving them in the xy-plane.
    let rotationAxis: [number, number, number] | null = null;
    let cosA = 1, sinA = 0;
    if (existingDirs.length > 0 && hVerts.length > 0) {
      const d = vecNormalize(existingDirs[0]);
      const target = idealDirs[used.size > 0 ? [...used][0] : 0];
      const dot = d[0] * target[0] + d[1] * target[1] + d[2] * target[2];
      if (dot < 0.999 && dot > -0.999) {
        rotationAxis = vecNormalize(crossProduct(target, d));
        cosA = dot;
        sinA = Math.sqrt(1 - dot * dot);
      }
    }

    for (let j = 0; j < missing; j++) {
      let v = hVerts[j % hVerts.length];
      if (rotationAxis && (existingDirs.length > 0)) {
        v = rotateRodrigues(v, rotationAxis, cosA, sinA);
      }
      const len = Math.hypot(v[0], v[1], v[2]) || 1;
      const ux = v[0] / len, uy = v[1] / len, uz = v[2] / len;

      atoms.push({
        element: 'H',
        x: atom.x + BOND_LENGTH * ux,
        y: atom.y + BOND_LENGTH * uy,
        z: atom.z + BOND_LENGTH * uz,
      });

      bonds.push({
        atom1Index: i,
        atom2Index: nextIndex + hAdded,
        order: 1,
      });

      hAdded++;
    }
  }

  return { ...molecule, atoms, bonds }; // the multiplicity rides along
}
