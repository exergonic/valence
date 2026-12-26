/**
 * MMFF94's bond-charge-increment charges (Halgren's; `assign_bci_charges` in
 * the vendored mmff94-ts), read for one question: can the force field that
 * built a fetched conformer represent the ion drawn? The guard on fetched
 * structures asks it (geometry/validate-structure.ts). No view shows them.
 */
import { assign_atom_types, assign_bci_charges } from 'mmff94-ts';
import type { Molecule } from '../../mol-parser';
import { toMMFFMol } from '../../geometry/mmff94-molecule';

/** The BCI charges of a molecule and how much of its drawn charge they
 *  account for. The BCI model puts a formal charge on a molecule only
 *  through atom TYPES with a primary q⁰ (ammonium N⁺ → 34, carboxylate O →
 *  32, ...). An ion with no such type — the carbanion C⁻ most notably;
 *  MMFF94 defines no carbon-anion type — comes back from the library
 *  neutral, its drawn charge silent: `residual` ends up nonzero.
  Null when
 *  the library cannot type or charge the molecule at all. */
export interface ChargeModelResult {
  /** BCI partial charges, full precision ({ round: false }). */
  charges: number[];
  /** Net formal charge of the molecule (sum of the drawn charges). */
  netFormal: number;
  /** netFormal − Σ q_BCI — the charge the type space could not represent
   *  (0 for every ion MMFF94 can type: N⁺, carboxylate O⁻, halides, ...). */
  residual: number;
}

export function chargeModelResult(molecule: Molecule): ChargeModelResult | null {
  const typed = assign_bci_charges(assign_atom_types(toMMFFMol(molecule)), { round: false });
  const charges = typed.partial_charges;
  if (!charges || charges.length !== molecule.atoms.length) return null;

  let netFormal = 0;
  for (const a of molecule.atoms) netFormal += a.charge ?? 0;
  let bciSum = 0;
  for (const q of charges) bciSum += q;
  return { charges, netFormal, residual: netFormal - bciSum };
}
