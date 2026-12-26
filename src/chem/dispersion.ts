/**
 * The dispersion energy of ωB97X-D: the attraction between induced dipoles
 * that a density functional misses, added back as a sum over pairs of atoms
 * (Chai & Head-Gordon, Phys. Chem. Chem. Phys. 2008, 10, 6615),
 *
 *     E = −Σ C₆ / R⁶ · 1 / (1 + 6 (R/R₀)⁻¹²)
 *
 * with C₆ = √(C₆ᵢ C₆ⱼ) and R₀ = R₀ᵢ + R₀ⱼ. The second factor takes the term
 * away at bonding distances, where the functional already has it.
 *
 * It depends on the nuclei alone, so it moves no electron: the orbitals, the
 * charges and E(2) are the same without it. OCC has the functional and not
 * this term; D3 and D4 are fitted to other functionals, and are not to be put
 * in its place.
 */
import type { Molecule } from '../mol-parser';

/**
 * Each element's C₆ (J nm⁶/mol) and van der Waals radius R₀ (Å): Grimme's DFT-D2
 * set (J. Comput. Chem. 2006, 27, 1787) for H–Xe, and his later extension of
 * it for Cs–Rn. Gaussian 09's values, all 86 (tests/dispersion.test.ts).
 */
const DISPERSION: Record<string, [c6: number, r0: number]> = {
  H: [0.14, 1.001], He: [0.08, 1.012],
  Li: [1.61, 0.825], Be: [1.61, 1.408], B: [3.13, 1.485], C: [1.75, 1.452], N: [1.23, 1.397], O: [0.7, 1.342],
  F: [0.75, 1.287], Ne: [0.63, 1.243],
  Na: [5.71, 1.144], Mg: [5.71, 1.364], Al: [10.79, 1.639], Si: [9.23, 1.716], P: [7.84, 1.705],
  S: [5.57, 1.683], Cl: [5.07, 1.639], Ar: [4.61, 1.595],
  K: [10.8, 1.485], Ca: [10.8, 1.474],
  Sc: [10.8, 1.562], Ti: [10.8, 1.562], V: [10.8, 1.562], Cr: [10.8, 1.562], Mn: [10.8, 1.562],
  Fe: [10.8, 1.562], Co: [10.8, 1.562], Ni: [10.8, 1.562], Cu: [10.8, 1.562], Zn: [10.8, 1.562],
  Ga: [16.99, 1.65], Ge: [17.1, 1.727], As: [16.37, 1.76], Se: [12.64, 1.771], Br: [12.47, 1.749],
  Kr: [12.01, 1.727],
  Rb: [24.67, 1.628], Sr: [24.67, 1.606],
  Y: [24.67, 1.639], Zr: [24.67, 1.639], Nb: [24.67, 1.639], Mo: [24.67, 1.639], Tc: [24.67, 1.639],
  Ru: [24.67, 1.639], Rh: [24.67, 1.639], Pd: [24.67, 1.639], Ag: [24.67, 1.639], Cd: [24.67, 1.639],
  In: [37.32, 1.672], Sn: [38.71, 1.804], Sb: [38.44, 1.881], Te: [31.74, 1.892], I: [31.5, 1.892],
  Xe: [29.99, 1.881],
  Cs: [315.275, 1.8018], Ba: [226.994, 1.7622], La: [176.252, 1.7204],
  Ce: [140.68, 1.7534], Pr: [140.68, 1.7534], Nd: [140.68, 1.7534], Pm: [140.68, 1.7534], Sm: [140.68, 1.7534],
  Eu: [140.68, 1.7534], Gd: [140.68, 1.7534], Tb: [140.68, 1.7534], Dy: [140.68, 1.7534], Ho: [140.68, 1.7534],
  Er: [140.68, 1.7534], Tm: [140.68, 1.7534], Yb: [140.68, 1.7534], Lu: [140.68, 1.7534],
  Hf: [105.112, 1.7875], Ta: [81.24, 1.7721], W: [81.24, 1.7721], Re: [81.24, 1.7721], Os: [81.24, 1.7721],
  Ir: [81.24, 1.7721], Pt: [81.24, 1.7721], Au: [81.24, 1.7721], Hg: [57.364, 1.7578],
  Tl: [57.254, 1.9855], Pb: [63.162, 1.9437], Bi: [63.54, 1.8975], Po: [55.283, 2.0053], At: [57.171, 1.991],
  Rn: [56.64, 1.9239],
};

const EH_PER_J_NM6_PER_MOL = 1e6 / 2625499.6394798; // with R in Å

/** The dispersion energy, Eh; the coordinates are in Å. */
export function dispersionEnergy(atoms: Molecule['atoms']): number {
  let energy = 0;
  for (let i = 0; i < atoms.length; i++) {
    for (let j = 0; j < i; j++) {
      const [a, b] = [atoms[i], atoms[j]];
      const [c6a, r0a] = DISPERSION[a.element];
      const [c6b, r0b] = DISPERSION[b.element];
      const r = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
      const damping = 1 / (1 + 6 * (r / (r0a + r0b)) ** -12);
      energy -= EH_PER_J_NM6_PER_MOL * Math.sqrt(c6a * c6b) / r ** 6 * damping;
    }
  }
  return energy;
}
