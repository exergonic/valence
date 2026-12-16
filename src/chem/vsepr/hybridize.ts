import { VALENCE_ELECTRONS } from '../valence-electrons';

export type Hybridization = 's' | 'sp' | 'sp2' | 'sp3' | 'sp3d' | 'sp3d2' | 'p';

export type Geometry = 'linear' | 'trigonal_planar' | 'tetrahedral' | 'trigonal_bipyramidal' | 'octahedral';

export interface HybridizationResult {
  hybridization: Hybridization;
  geometry: Geometry;
}

// VSEPR: steric number = (σ bonds) + (lone pairs), and an odd electron that
// has a hybrid to itself.
// 1 = s (hydrogen, no hybridization), 2 = sp, 3 = sp², 4 = sp³, 5 = sp³d, 6 = sp³d².
function assignBySteric(steric: number): HybridizationResult {
  switch (steric) {
    case 1: return { hybridization: 's', geometry: 'linear' };
    case 2: return { hybridization: 'sp', geometry: 'linear' };
    case 3: return { hybridization: 'sp2', geometry: 'trigonal_planar' };
    case 4: return { hybridization: 'sp3', geometry: 'tetrahedral' };
    case 5: return { hybridization: 'sp3d', geometry: 'trigonal_bipyramidal' };
    case 6: return { hybridization: 'sp3d2', geometry: 'octahedral' };
    default: return { hybridization: 'sp3', geometry: 'tetrahedral' };
  }
}

// Hybridization is an electron-domain count: how many σ bonds and lone
// pairs surround the atom. Both are discrete properties of the bond graph
// (elements + bond orders), so the count never needs 3D coordinates.
//
// The earlier version measured bond angles and thresholded them (2
// neighbors: >165° linear, >115° sp², else sp³). Measured angles are the
// OUTPUT of geometry refinement, not an identity of the atom: the MMFF94
// C–O–C equilibrium of dimethyl ether is 111.7°, and the old 110° cut
// classified every refined ether oxygen as sp² with a pure p orbital
// instead of two equivalent sp³ lone pairs. No threshold can separate the
// continuous sp³ range (104–113°) from sp²'s ~120°, but the topology can:
// an ether O has 2 σ bonds → 2 lone pairs → 4 domains → sp³ at any angle,
// while a carbonyl O (1 σ + 1 π) has 3 domains → sp². Ring compression
// works the same way: a cyclopropane carbon is CH₂ — 4 σ bonds — and
// reads sp³ whatever the 60° ring angle.
//
// A radical's odd electron counts when it is in a hybrid orbital
// (`oddElectronInHybrid`, decided in assign-orbitals.ts), and not when it is
// in a p: the methyl radical is sp² and flat, the vinyl radical sp² and bent.
export function assignHybridization(
  element: string,
  sigmaBonds: number,
  piCount: number = 0,
  charge: number = 0,
  oddElectronInHybrid: boolean = false,
): HybridizationResult {
  const valence = VALENCE_ELECTRONS[element] || 4;

  // Lone pairs from the valence-electron bookkeeping: what the σ and π
  // bonds leave of the valence shell, plus or minus the formal charge.
  // The charge term is what makes an anion's extra electron pair
  // visible: a methyl anion (C, 3 σ, charge −1) has 4 + 1 − 3 = 2
  // nonbonding electrons → 1 lone pair → 4 domains → sp³. Without it
  // the count is 0.5 → floor → 0 lone pairs → sp², and the renderer
  // draws a p orbital on the normal of a two-bond plane instead of the
  // lone pair on the C₃ᵥ axis (isoelectronic with ammonia, which reads
  // 5 − 3 = 2 → 1 lone pair → sp³ and is correct).
  //
  // floor() still resolves the half-electron remainders that charge
  // does not: a nitro N (5 − 3 σ − 1 π = 1 → 0.5) keeps 0 lone pairs
  // (sp²), where round() would inflate it by one. A carboxylate O⁻ is
  // exact (6 + 1 − 1 = 6 → 3 lone pairs → sp³) and keeps its sp²
  // resonance look through the classifier's conjugation promotion,
  // which turns one lone pair back into a p orbital.
  const lonePairs = Math.floor(Math.max(0, (valence - charge - sigmaBonds - piCount) / 2));

  // Steric number = σ bonds + lone pairs. Hydrogen (1 σ bond, 0 lone
  // pairs) reads as 1 → pure s orbital. The upper clamp keeps hypervalent
  // atoms honest: PCl₅ (5 σ bonds, 0 lone pairs) reads as sp³d, SF₆ as sp³d².
  const steric = Math.min(6, sigmaBonds + lonePairs + (oddElectronInHybrid ? 1 : 0));
  return assignBySteric(steric);
}
