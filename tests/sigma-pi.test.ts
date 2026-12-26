/**
 * Which canonical orbitals are σ and which π (chem/sigma-pi.ts), on GFN2-xTB's
 * orbitals. In a flat or a linear molecule the count of filled π orbitals is
 * the textbook's; in any other an orbital can be part of each.
 */
import { fileURLToPath } from 'node:url';
import * as OCL from 'openchemlib';
import { describe, expect, it } from 'vitest';
import { parseMolBlock, type Molecule } from '../src/mol-parser';
import { gfn2Ladders } from '../src/chem/gfn2-xtb/orbital-ladder';
import { canHavePi, piCharacter } from '../src/chem/sigma-pi';
import { assignOrbitals } from '../src/chem/vsepr/assign-orbitals';
import { EXAMPLES } from '../src/ui/examples';
import { localGeometry, onCpuClock } from './helpers/local-geometry';

const vendorFile = (name: string) => fileURLToPath(new URL(`../vendor/occ-wasm/${name.split('/').pop()}`, import.meta.url));

async function read(molecule: Molecule) {
  const { propertiesAt } = await import('../src/geometry/gfn2-refine.worker');
  const { alpha } = gfn2Ladders(molecule, (await propertiesAt(molecule, vendorFile))!)!;
  const atomOrbitals = assignOrbitals(molecule);
  const { exact, shares } = piCharacter(molecule, atomOrbitals, alpha);
  const filled = alpha.occupations.filter((o) => o > 0).length;
  return { exact, shares, filled: shares.slice(0, filled), empty: shares.slice(filled), labels: alpha.labels, can: canHavePi(molecule, atomOrbitals) };
}
const example = (name: string) => parseMolBlock(EXAMPLES.find((e) => e.name.startsWith(name))!.mol);
async function built(smiles: string): Promise<Molecule> {
  const drawing = OCL.Molecule.fromSmiles(smiles);
  drawing.inventCoordinates();
  return (await onCpuClock(() => localGeometry(parseMolBlock(drawing.toMolfile()))))!.molecule;
}
const count = (shares: number[]) => shares.filter((share) => share > 0.5).length;

describe('a flat or a linear molecule', () => {
  it.each([['Benzene', 3, 3], ['Formaldehyde', 1, 1], ['Pyrrole', 3, 2], ['Ethyne', 2, 2], ['Water', 1, 0], ['But-1-en-3-yne', 2, 2]])(
    '%s: %i filled π orbitals and %i empty', async (name, filled, empty) => {
      const orbitals = await read(example(name));
      expect(orbitals.exact).toBe(true);
      expect(orbitals.shares.every((s) => s === 0 || s === 1)).toBe(true);
      expect([count(orbitals.filled), count(orbitals.empty)]).toEqual([filled, empty]);
    });

  it('has its π orbitals where the symmetry labels say: formaldehyde’s are its b1', async () => {
    const { shares, labels } = await read(example('Formaldehyde'));
    expect(shares.map((s) => s === 1)).toEqual(labels.map((l) => l === 'b1'));
  });
});

describe('any other molecule', () => {
  it('toluene has benzene’s three π orbitals, its methyl’s bonds among the σ', async () => {
    const orbitals = await read(await built('Cc1ccccc1'));
    expect(orbitals.exact).toBe(false);
    expect([count(orbitals.filled), count(orbitals.empty)]).toEqual([3, 3]);
  }, 60_000);

  it('testosterone’s filled orbitals mix σ with π: the most π of them is the enone’s, and not mostly π', async () => {
    const { filled, empty } = await read(await built('CC12CCC3C(CCC4=CC(=O)CCC34C)C1CCC2O'));
    const most = Math.max(...filled);
    expect(most).toBeGreaterThan(0.3);
    expect(most).toBeLessThan(0.5);
    expect(filled.indexOf(most)).toBeGreaterThan(filled.length - 4); // at the frontier
    expect(empty[0]).toBeGreaterThan(0.5); // the LUMO, the enone's π*
  }, 120_000);

  it('cyclohexane has none to look for', async () => {
    const { can, shares } = await read(await built('C1CCCCC1'));
    expect(can).toBe(false);
    expect(Math.max(...shares)).toBe(0);
  }, 60_000);
});
