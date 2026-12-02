/**
 * The Donations table's rows, their order, and the text it copies — the
 * second-order (E(2)) donations of the Lewis-structure orbitals, as NBO's
 * table has them (asked for 2026-12-02, comparing a thiol's donations in
 * the axial and equatorial chairs).
 *
 *   - Which rows: every donation at NBO's print threshold, or, with atoms
 *     chosen (a click on an atom, a shift-click for a second), every one
 *     that involves them all — on the donor, the acceptor, or one on each —
 *     down to what the table can print. Below the threshold, a comparison
 *     between two conformers is not skewed by a row that one of them drops.
 *   - Their order: by donor, by acceptor (atom numbers in number order, C2
 *     before C10) or by E(2), either way round.
 *   - The copy: what is shown, tab-separated, for a spreadsheet — with
 *     NBO's other two columns, the gap E(j) − E(i) and the coupling F(i,j),
 *     in hartrees as NBO prints them, and the donor's occupancy q, so each
 *     row's E(2) = q·F²/ΔE can be checked by hand, or against another
 *     program's NBO.
 *
 * The drawing and the clicks are mo-diagram.ts's; this is what it draws.
 */
import type { Donation } from '../chem/localized-orbitals/lewis-orbitals';
import { rankDonations } from '../chem/localized-orbitals/lewis-orbitals';
import type { LocalizedOrbital } from '../chem/localized-orbitals/order-localized';
import { KCAL_PER_EV } from './units';

/** NBO's own print threshold, 0.5 kcal/mol, in eV. */
export const E2_SHOWN_EV = 0.5 / KCAL_PER_EV;
/** With atoms chosen, the smallest E(2) kept: the least the table prints
 *  (0.05 kcal/mol, "0.1" to its tenth), in eV. */
export const E2_FLOOR_EV = 0.05 / KCAL_PER_EV;

const EV_PER_HARTREE = 27.211386245988;

export type DonationColumn = 'donor' | 'acceptor' | 'e2';
export interface DonationOrder {
  column: DonationColumn;
  descending: boolean;
}
/** Strongest first, as NBO lists them. */
export const BY_E2: DonationOrder = { column: 'e2', descending: true };

/** Whether every chosen atom carries the donor or the acceptor. */
export function involvesAtoms(orbitals: LocalizedOrbital[], donation: Donation, atoms: number[]): boolean {
  const carried = new Set([...orbitals[donation.donor].atoms, ...orbitals[donation.acceptor].atoms]);
  return atoms.every((atom) => carried.has(atom));
}

/** The rows the table shows: every donation at the threshold, or, with
 *  atoms chosen, every one that involves them all, down to the floor. */
export function donationRows(orbitals: LocalizedOrbital[], donation: number[][], atoms: number[]): Donation[] {
  if (atoms.length === 0) return rankDonations(orbitals, donation, E2_SHOWN_EV);
  return rankDonations(orbitals, donation, E2_FLOOR_EV).filter((d) => involvesAtoms(orbitals, d, atoms));
}

/** The rows in the reader's order. Names compare with their numbers as
 *  numbers; a tie (two lone pairs on one atom) goes strongest first. */
export function orderDonations(rows: Donation[], order: DonationOrder, name: (orbital: number) => string): Donation[] {
  const sign = order.descending ? -1 : 1;
  const byName = (a: number, b: number) => name(a).localeCompare(name(b), undefined, { numeric: true });
  return [...rows].sort((a, b) => {
    const first = order.column === 'e2' ? a.e2 - b.e2
      : order.column === 'donor' ? byName(a.donor, b.donor) : byName(a.acceptor, b.acceptor);
    return first !== 0 ? sign * first : b.e2 - a.e2;
  });
}

/** The rows as tab-separated text: the heading lines, then a header row,
 *  then one row per donation. `names` must tell apart two orbitals of one
 *  name (mo-diagram.ts's orbitalNames: "S1(LP)", "S1(LP) 2"). */
export function donationsText(
  rows: Donation[],
  orbitals: LocalizedOrbital[],
  couplings: number[][],
  names: string[],
  heading: string[],
): string {
  const hartree = (eV: number) => (eV / EV_PER_HARTREE).toFixed(5);
  const header = ['Donor (i)', 'Acceptor (j)', 'E(2), kcal/mol', 'E(j) − E(i), Eh', 'F(i,j), Eh', 'q(i), e⁻'];
  const lines = rows.map(({ donor, acceptor, e2 }) => [
    names[donor],
    names[acceptor],
    (e2 * KCAL_PER_EV).toFixed(2),
    hartree(orbitals[acceptor].energy - orbitals[donor].energy),
    hartree(couplings[donor][acceptor]),
    (orbitals[donor].occupancy ?? 2).toFixed(4),
  ].join('\t'));
  return [...heading, '', header.join('\t'), ...lines].join('\n') + '\n';
}
