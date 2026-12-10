/**
 * Kekulization of JSME's aromatic SMILES output → explicit single/double bonds.
 *
 * JSME's `smiles()` emits aromatic lower-case SMILES for rings it perceives
 * as aromatic — "c1ccc1" for a drawn cyclobutadiene. That encoding is
 * ambiguous for antiaromatic rings: PubChem and CIR both canonicalize the
 * aromatic 4-ring form to the SATURATED ring (cyclobutane, CID 9250) instead
 * of the drawn diene. Written in explicit Kekulé bonds, "C1=CC=C1", the SMILES
 * that reaches PubChem unambiguously encodes the drawn molecule.
 *
 * OpenChemLib does it (AGENTS.md: its one cheminformatics library, for
 * reading a structure): every aromatic system, fused (naphthalene, indole,
 * azulene), charged (pyridinium, the cyclopentadienyl anion) or heteroatomic.
 * This file hand-rolled it for single rings until 2026-12-09, and left the
 * rest aromatic for the fetch guard to sort out.
 *
 * Kept from then:
 * - SMILES with no aromatic atom pass through byte-for-byte, and OpenChemLib
 *   is not even loaded. That is the stereo safety of the online path: JSME
 *   writes a stereocentre with its bracketed hydrogen ([C@@H]), the form
 *   PubChem's identity search honours (NOTES.md, 2026-09-24). OpenChemLib's
 *   own writer keeps that form for the aromatic ones (tested).
 * - Anything OpenChemLib cannot read, or a result still aromatic, gives back
 *   the input unchanged — never a best-effort wrong molecule. The fetch guard
 *   (validate-structure.ts) still judges whatever comes back.
 */

/** True when the SMILES has an aromatic atom: a lower-case b, c, n, o, p or
 *  s outside brackets (where the only two-letter elements are Cl and Br), or
 *  a bracket atom whose symbol starts lower-case ([nH], [se]). */
function hasAromaticAtom(smiles: string): boolean {
  if (/\[\d*[a-z]/.test(smiles)) return true;
  return /[bcnops]/.test(smiles.replace(/\[[^\]]*\]/g, ''));
}

export async function kekulizeSmiles(smiles: string): Promise<string> {
  if (!smiles || !hasAromaticAtom(smiles)) return smiles;
  try {
    const OCL = await import('openchemlib');
    const kekule = OCL.Molecule.fromSmiles(smiles).toIsomericSmiles({ kekulizedOutput: true });
    // a delocalized bond OpenChemLib could not place is written ':' — no better
    // than the input, so the input stands
    return kekule && !hasAromaticAtom(kekule) && !kekule.includes(':') ? kekule : smiles;
  } catch {
    return smiles;
  }
}
