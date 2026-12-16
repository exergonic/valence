// Per-atom orbital assignment: for every atom of a molecule with 3D
// coordinates, decide which orbitals it shows and where they point —
// hybridization (hybridize.ts), σ lone pairs, the conjugation promotion,
// and the p-orbital direction(s) (orient-pi.ts).  The renderer consumes
// this to draw lobes and labels.

import type { Molecule } from '../../mol-parser';
import { assignHybridization } from './hybridize';
import { VALENCE_ELECTRONS } from '../valence-electrons';
import { isAlkaliMetal, showsOnlyValenceS, valenceSOrbital } from '../elements';
import { computePiDirection, getPiDirectionFromNeighbor, perpendicularToAllBonds } from './orient-pi';
import { vecDot, crossProduct, vecNormalize } from '../../utils/vec3';
import * as THREE from 'three';

// One atom's assigned orbitals — what the renderer draws and labels.
export interface AtomOrbitals {
  element: string;
  hybridization: string;   // display label: 'sp', 'sp²', 'sp³'
  lonePairs: number;       // σ lone pairs (lobes drawn in σ positions)
  /** A radical's odd electron has a hybrid orbital of its own, drawn where a
   *  lone pair would be. False when it is in a p orbital (CH₃•), which is
   *  drawn as one. */
  oddElectronInHybrid: boolean;
  hasPi: boolean;          // whether a p orbital should be rendered
  piDirection: [number, number, number] | null;  // primary p-orbital direction
  piDirection2: [number, number, number] | null; // second p-orbital direction (sp only)
  /** False for an element this electron-domain model does not describe — a
   *  transition metal or an alkali metal. Such an atom gets no hybrids and
   *  counts as no neighbour for the atoms bonded to it: a haptic Fe–C contact
   *  is not a VSEPR domain, and counting it made every cyclopentadienyl carbon
   *  read sp³ instead of sp². */
  described: boolean;
  /** For an undescribed metal, its valence s orbital ("4s" on Ni) — drawn as
   *  a sphere and labelled, because a bare atom said less than the truth: the
   *  metal does have a valence s. Null for every described atom. */
  valenceS: string | null;
}

/**
 * Does the electron-domain model describe this element? The main group does,
 * metals and noble gases included — BeCl₂ is linear, SnCl₂ bent, BiCl₃
 * pyramidal, XeF₄ square planar, all by counting σ pairs and lone pairs. A
 * transition metal does not: its bonding is d-based and often haptic, so
 * ferrocene's iron would be labelled "sp³d²" by clamping ten contacts into
 * the six-domain ceiling; nor does an alkali metal, whose one electron makes
 * a mostly ionic contact (`showsOnlyValenceS`). An element needs a valence
 * count to be counted at all.
 */
export function isVseprElement(element: string): boolean {
  return !showsOnlyValenceS(element) && element in VALENCE_ELECTRONS;
}

/**
 * Each atom's σ neighbours — the bonds that are electron domains. Between two
 * main-group atoms every bond is one. A bond to a metal is one for the ligand
 * atom when it is a donor bond: Cl⁻ in NiCl₄²⁻ or the cyanide C in
 * Ni(CN)₄²⁻ gives the metal a lone pair, and that pair still points somewhere —
 * at the metal. Dropping the bond left each chloride with four lone pairs and
 * no bond to orient them by, so none were drawn. A haptic contact is not a
 * domain: when the metal is also bonded to one of the atom's own neighbours
 * (a cyclopentadienyl ring, an η² alkene), the atom shares the metal with its
 * ring rather than donating a pair, and counting it made every ferrocene
 * carbon read sp³. Nor is a bond to an alkali metal: that contact is ionic
 * (ionicContacts). The metal itself has no neighbours here: the model does
 * not describe it.
 */
export function sigmaNeighbors(molecule: Molecule): number[][] {
  const { atoms } = molecule;
  const bonded = bondedAtoms(molecule);
  const described = (i: number) => isVseprElement(atoms[i].element);
  return bonded.map((list, i) => {
    if (!described(i)) return [];
    return list.filter((j) => described(j)
      || (!isAlkaliMetal(atoms[j].element) && !list.some((k) => k !== j && bonded[j].includes(k))));
  });
}

function bondedAtoms(molecule: Molecule): number[][] {
  const bonded: number[][] = molecule.atoms.map(() => []);
  for (const b of molecule.bonds) {
    bonded[b.atom1Index].push(b.atom2Index);
    bonded[b.atom2Index].push(b.atom1Index);
  }
  return bonded;
}

/**
 * Each atom's ionic contacts: the alkali metals bonded to it that gave it
 * their electron. A bond drawn to Li, Na or K is not a shared pair: the metal
 * gives its one valence electron to the atom it touches, so Na–O–H is Na⁺
 * and ⁻OH — the O has three lone pairs and one bond, and the Na⁺ sits in the
 * hollow between the lone pairs (asked for 2026-10-20: counted as a covalent
 * bond, the O read AX₂E₂ like water and its lone pairs pointed the wrong way).
 * The atom is counted one charge more negative for each. An alkali metal
 * drawn bonded to several atoms gives its electron to none of them — it
 * cannot go to all.
 */
export function ionicContacts(molecule: Molecule): number[][] {
  const bonded = bondedAtoms(molecule);
  const contacts: number[][] = molecule.atoms.map(() => []);
  molecule.atoms.forEach((atom, i) => {
    if (isAlkaliMetal(atom.element) && bonded[i].length === 1) contacts[bonded[i][0]].push(i);
  });
  return contacts;
}

/**
 * Count of π bonds touching each atom: a double bond = 1, a triple = 2. Only
 * bonds between described atoms — a metal's d-orbital π back-bonding is not a
 * p orbital this model draws.
 */
function piBondCounts(molecule: Molecule): number[] {
  const piBondsPerAtom: number[] = new Array(molecule.atoms.length).fill(0);
  for (const bond of molecule.bonds) {
    const a = molecule.atoms[bond.atom1Index].element;
    const b = molecule.atoms[bond.atom2Index].element;
    if (!isVseprElement(a) || !isVseprElement(b)) continue;
    const piCount = Math.max(0, bond.order - 1);
    piBondsPerAtom[bond.atom1Index] += piCount;
    piBondsPerAtom[bond.atom2Index] += piCount;
  }
  return piBondsPerAtom;
}

/**
 * How many of an atom's σ neighbours carry a π bond of their own — a π system
 * its lone pair can delocalize into: furan O, aniline N, amide N, and H₂SO₄'s
 * OH oxygen (its lone pair donates into S=O π*). Only C, N, O and S neighbours
 * count as π sources, and a π bond to the atom itself does not.
 */
function conjugatingNeighborCount(molecule: Molecule, atomIdx: number, neighborIndices: number[], piBondsPerAtom: number[]): number {
  const PI_SOURCE_ELEMENTS = new Set(['C', 'N', 'O', 'S']);
  return neighborIndices.filter((ni) => {
    if (!PI_SOURCE_ELEMENTS.has(molecule.atoms[ni].element)) return false;
    const sharedPi = molecule.bonds
      .filter((b) => (b.atom1Index === atomIdx && b.atom2Index === ni)
                   || (b.atom1Index === ni && b.atom2Index === atomIdx))
      .reduce((s, b) => s + Math.max(0, b.order - 1), 0);
    return (piBondsPerAtom[ni] - sharedPi) > 0;
  }).length;
}

/**
 * Where does a drawn radical's odd electron go — is it an electron domain? On
 * an atom with no π bond it takes the p orbital the hybrids leave free, and is
 * not: CH₃• is flat, NH₂•'s N is sp². On an atom whose p is already in a π
 * bond no p is left, and it takes a hybrid: the vinyl radical's C is sp² and
 * bent (138° by ωB97X-D3), as are formyl's and phenyl's. The count used to
 * drop the odd electron, and called all three sp.
 */
function oddElectronNeedsHybrid(molecule: Molecule, atomIdx: number, piBondsPerAtom: number[]): boolean {
  return molecule.atoms[atomIdx].radical === 1 && piBondsPerAtom[atomIdx] > 0;
}

/**
 * The exception, for a structure with coordinates: beside another π system
 * the odd electron can delocalize into it, and the centre straightens to let
 * it — buta-1,3-dien-2-yl (CH₂=C•–CH=CH₂) and allenyl (HC•=C=CH₂) are linear
 * there, sp, the electron in a second p. The geometry decides, as it does for
 * a lone pair beside a π system: the two bonds must be nearer in line (180°)
 * than sp²'s 120°. Phenyl's neighbours have π bonds too, but its ring keeps
 * it bent.
 */
export function oddElectronDelocalized(molecule: Molecule, atomIdx: number): boolean {
  const piBondsPerAtom = piBondCounts(molecule);
  const neighbors = sigmaNeighbors(molecule)[atomIdx];
  if (!oddElectronNeedsHybrid(molecule, atomIdx, piBondsPerAtom) || neighbors.length !== 2) return false;
  if (conjugatingNeighborCount(molecule, atomIdx, neighbors, piBondsPerAtom) === 0) return false;
  const { x, y, z } = molecule.atoms[atomIdx];
  const [u, v] = neighbors.map((ni) => {
    const n = molecule.atoms[ni];
    return vecNormalize([n.x - x, n.y - y, n.z - z]);
  });
  return vecDot(u, v) < Math.cos((150 * Math.PI) / 180);
}

const STERIC_NUMBER: Record<string, number> = { s: 1, sp: 2, sp2: 3, sp3: 4, sp3d: 5, sp3d2: 6 };

/**
 * Each atom's electron-domain count — σ bonds plus lone pairs, plus a
 * radical's odd electron in a hybrid — from the bond graph alone, for the structure builder (place3d.ts), which has no geometry
 * yet. The same count the orbital picture makes, so the builder starts water
 * bent, NH₃ pyramidal, SF₄ a seesaw and XeF₄ square planar: the shapes the
 * VSEPR picture will name. A lone pair next to a π system is counted as the p
 * orbital it becomes (an amide N or an ester O starts trigonal, as it ends);
 * the picture's geometric veto on that promotion needs coordinates, and the
 * optimiser settles the few centres it catches (a pyramidal carbanion). A
 * radical that will straighten (oddElectronDelocalized) starts bent all the
 * same: GFN2 takes it straight from there, and from a straight start it
 * returned nothing for buta-1,3-dien-2-yl and for 1-methylvinyl. Zero
 * for an atom the model does not describe — a transition metal, whose shape
 * the builder takes from its neighbour count instead.
 */
export function electronDomainCounts(molecule: Molecule): number[] {
  const neighborsOf = sigmaNeighbors(molecule);
  const piBondsPerAtom = piBondCounts(molecule);
  const fromMetals = ionicContacts(molecule);
  return molecule.atoms.map((atom, atomIdx) => {
    if (!isVseprElement(atom.element)) return 0;
    const neighborIndices = neighborsOf[atomIdx];
    const charge = (atom.charge ?? 0) - fromMetals[atomIdx].length;
    const oddElectron = oddElectronNeedsHybrid(molecule, atomIdx, piBondsPerAtom);
    const hybrid = assignHybridization(atom.element, neighborIndices.length, piBondsPerAtom[atomIdx], charge, oddElectron);
    const steric = STERIC_NUMBER[hybrid.hybridization] ?? 4;
    const lonePairs = Math.max(0, steric - neighborIndices.length - (oddElectron ? 1 : 0));
    const conjugated = lonePairs > 0 && piBondsPerAtom[atomIdx] === 0
      && conjugatingNeighborCount(molecule, atomIdx, neighborIndices, piBondsPerAtom) > 0;
    return conjugated && steric === 4 ? 3 : steric;
  });
}

// Takes a molecule with 3D coordinates and assigns the orbitals of every
// heavy atom.  Returns the same number of entries as molecule.atoms
// (hydrogen included: one σ bond and no lone pair is steric number 1, which
// reads 's' — no hybridization and no π system).
export function assignOrbitals(molecule: Molecule): AtomOrbitals[] {
  const atomCount = molecule.atoms.length;

  const neighborsOf = sigmaNeighbors(molecule);

  const piBondsPerAtom = piBondCounts(molecule);

  const fromMetals = ionicContacts(molecule);

  const result: AtomOrbitals[] = [];

  for (let atomIdx = 0; atomIdx < atomCount; atomIdx++) {
    const atom = molecule.atoms[atomIdx];
    if (!isVseprElement(atom.element)) {
      result.push({
        element: atom.element, hybridization: '', lonePairs: 0, oddElectronInHybrid: false, hasPi: false,
        piDirection: null, piDirection2: null, described: false,
        valenceS: showsOnlyValenceS(atom.element) ? valenceSOrbital(atom.element) : null,
      });
      continue;
    }
    const neighborIndices = neighborsOf[atomIdx];

    // Vectors from this atom to each of its neighbors (needed for angle measurement)
    const bondVectors: [number, number, number][] = neighborIndices.map((ni) => {
      const n = molecule.atoms[ni];
      return [n.x - atom.x, n.y - atom.y, n.z - atom.z];
    });

    // Step 1: hybridization from the bond graph — element, σ bonds,
    // π bonds, and the formal charge determine the electron-domain
    // count. No angle measurement: measured angles are the OUTPUT of
    // geometry refinement, and any threshold misclassifies part of the
    // continuous range (the refined ether oxygen at 111.7° vs sp²'s
    // ~120°). An ether O has 2 σ bonds → 2 lone pairs → 4 domains →
    // sp³ at any angle; a carbonyl O (1 σ + 1 π) has 3 domains → sp².
    // The charge matters because it changes the electron count: a
    // methyl anion (C, 3 σ, −1) is isoelectronic with ammonia — 1 lone
    // pair → sp³ — where a neutral 3-σ carbon (CH₃ radical/cation) has
    // none and reads sp². An electron taken from an alkali metal counts
    // the same way (ionicContacts): Na–OH's O is hydroxide's.
    const charge = (atom.charge ?? 0) - fromMetals[atomIdx].length;
    const oddElectronInHybrid = oddElectronNeedsHybrid(molecule, atomIdx, piBondsPerAtom)
      && !oddElectronDelocalized(molecule, atomIdx);
    const hybrid = assignHybridization(
      atom.element, neighborIndices.length, piBondsPerAtom[atomIdx], charge, oddElectronInHybrid,
    );

    // Step 2: count σ lone pairs from steric number − σ bonds, less the
    // hybrid an odd electron has to itself.
    const stericNumber = STERIC_NUMBER[hybrid.hybridization] ?? 4;
    const sigmaBonds = neighborIndices.length;
    let lonePairs = Math.max(0, stericNumber - sigmaBonds - (oddElectronInHybrid ? 1 : 0));

    // Step 3: conjugation detection — can a σ lone pair delocalize into
    // a neighbor's π system?
    const conjugatingNeighbors = conjugatingNeighborCount(molecule, atomIdx, neighborIndices, piBondsPerAtom);

    const atomPos: [number, number, number] = [atom.x, atom.y, atom.z];

    // Conjugation: promote one σ lone pair to a p orbital.
    // Only needed for sp³ atoms (they have all 4 orbitals hybridized).
    // sp² already has an unused p orbital, so no promotion is needed.
    let conjugated = lonePairs > 0 && conjugatingNeighbors > 0 && piBondsPerAtom[atomIdx] === 0;

    // Geometric veto on the promotion: a p orbital's node plane contains
    // the σ framework, so the borrowed π direction must be perpendicular
    // to EVERY σ bond — not just to the plane of two of them.  On a
    // three-bond atom that plane is whichever pair the bond list starts
    // with, and a pyramidal centre passes on one pair while another bond
    // sticks far out of the node plane (allyl anion: 0.999 on the first
    // pair, 0.815 on the third bond), promoting a σ lone pair that the
    // atom's own geometry says is not conjugated.  Planar phenol/furan O
    // passes, pyramidal carbanions and thioanisole S (methyl twisted ~60°
    // out of the ring plane) keep their σ lone pairs instead of drawing a
    // fake p lobe parallel to the ring.
    if (conjugated) {
      const borrowed = getPiDirectionFromNeighbor(atomIdx, neighborsOf, molecule, piBondsPerAtom, atomPos);
      if (borrowed && !perpendicularToAllBonds(borrowed, bondVectors)) {
        conjugated = false;
      }
    }

    if (conjugated && hybrid.hybridization === 'sp3') lonePairs -= 1;

    // Step 4: decide whether a p orbital exists (the "π system").
    // Sources: own π bonds, a promoted σ lone pair, or an inherently
    // unhybridized p orbital from sp²/sp geometry.
    const hasPi = piBondsPerAtom[atomIdx] > 0 || conjugated
      || (hybrid.hybridization === 'sp2' && piBondsPerAtom[atomIdx] === 0)
      || (hybrid.hybridization === 'sp' && bondVectors.length >= 1);

    // Step 5: compute which direction the p orbital points.
    const piDirection = computePiDirection(
      atomIdx, molecule, neighborsOf, piBondsPerAtom,
      atomPos, bondVectors, hybrid, conjugated,
    );

    // For sp atoms with π bonds, compute the second p-orbital direction
    // (perpendicular to the first and to the bond axis). Triple-bonded sp
    // atoms have two perpendicular π systems (ethyne, N₂).
    let piDirection2: [number, number, number] | null = null;
    if (piDirection && hybrid.hybridization === 'sp' && bondVectors.length >= 1 && piBondsPerAtom[atomIdx] >= 2) {
      const bondAxis = [
        bondVectors[0][0],
        bondVectors[0][1],
        bondVectors[0][2],
      ] as [number, number, number];
      const p2 = crossProduct(bondAxis, piDirection);
      const p2n = new THREE.Vector3(p2[0], p2[1], p2[2]).normalize();
      piDirection2 = [p2n.x, p2n.y, p2n.z];
    }

    // Step 6: pick the display label.
    // Conjugation turns sp³ into sp² (one σ lone pair became p).
    let hybridLabel = hybrid.hybridization === 's' ? 's'
      : hybrid.hybridization === 'sp2' ? 'sp²'
      : hybrid.hybridization === 'sp3' ? 'sp³'
      : hybrid.hybridization === 'sp3d' ? 'sp³d'
      : hybrid.hybridization === 'sp3d2' ? 'sp³d²'
      : hybrid.hybridization;
    if (conjugated && hybrid.hybridization === 'sp3') hybridLabel = 'sp²';

    result.push({
      element: atom.element,
      hybridization: hybridLabel,
      lonePairs,
      oddElectronInHybrid,
      hasPi,
      piDirection,
      piDirection2,
      described: true,
      valenceS: null,
    });
  }

  // Post-processing: synchronize piDirections across triple-bond sp pairs.
  // Both sp atoms in a triple bond must use the same p-orbital orientation
  // so their two π systems overlap correctly (one p from each atom forms
  // a π bond; the second pair of perpendicular p's forms the other π bond).
  for (const bond of molecule.bonds) {
    if (bond.order !== 3) continue;
    const a = result[bond.atom1Index];
    const b = result[bond.atom2Index];
    if (!a.piDirection || !b.piDirection) continue;
    if (Math.abs(vecDot(a.piDirection, b.piDirection)) >= 0.99) continue;
    // Unify: use the first atom's direction for both.
    b.piDirection = a.piDirection;
    b.piDirection2 = a.piDirection2;
  }

  return result;
}
