/**
 * The Thermo view's choice of electronic energy: a single point by ωB97X-D or
 * Hartree–Fock at GFN2-xTB's minimum, under GFN2-xTB's thermal correction.
 * What it is for is isomers, whose bonds differ: held to the differences of
 * NIST's gas-phase heats of formation (webbook.nist.gov: ethanol −56.0,
 * dimethyl ether −43.99; propene 4.88, cyclopropane 12.74 kcal/mol). What the
 * readout says of each method is what is pinned here.
 */
import { fileURLToPath } from 'node:url';
import * as OCL from 'openchemlib';
import { describe, expect, it } from 'vitest';
import { parseMolBlock, type Molecule } from '../src/mol-parser';
import { thermochemistryOf } from '../src/render/vibration';
import { localGeometry, onCpuClock } from './helpers/local-geometry';

const KCAL_PER_HARTREE = 627.5094740631;
const vendorFile = (name: string) => fileURLToPath(new URL(`../vendor/occ-wasm/${name.split('/').pop()}`, import.meta.url));

function sketch(smiles: string): Molecule {
  const molecule = OCL.Molecule.fromSmiles(smiles);
  molecule.inventCoordinates();
  return parseMolBlock(molecule.toMolfile());
}

/** The molecule at its GFN2-xTB minimum, and its thermochemistry on GFN2-xTB's
 *  energy and on ωB97X-D's. */
async function thermo(smiles: string) {
  const { propertiesAt } = await import('../src/geometry/gfn2-refine.worker');
  const { def2SinglePoint } = await import('../src/geometry/def2-single-point.worker');
  const { molecule, gfn2 } = (await onCpuClock(() => localGeometry(sketch(smiles))))!;
  const properties = await propertiesAt(molecule, vendorFile);
  const better = (await def2SinglePoint('wb97xd', molecule, vendorFile))!.energy;
  return {
    gfn2: thermochemistryOf(molecule, gfn2!.vibrations, properties)!,
    wb97xd: thermochemistryOf(molecule, gfn2!.vibrations, properties, better)!,
    better,
  };
}

describe('ωB97X-D’s energy on GFN2-xTB’s minimum', () => {
  it.each([
    ['ethanol to dimethyl ether', 'CCO', 'COC', 56.0 - 43.99],
    ['propene to cyclopropane', 'CC=C', 'C1CC1', 12.74 - 4.88],
  ])('%s: within a few kcal/mol of experiment, where GFN2-xTB’s is some 10 off', async (_, from, to, experiment) => {
    const [a, b] = [await thermo(from), await thermo(to)];
    const difference = (method: 'gfn2' | 'wb97xd') => (b[method].enthalpy - a[method].enthalpy) * KCAL_PER_HARTREE;
    expect(Math.abs(difference('gfn2') - experiment)).toBeGreaterThan(9);
    expect(Math.abs(difference('wb97xd') - experiment)).toBeLessThan(4.5);
  }, 120_000);

  it('changes the absolute energies and no step above E', async () => {
    const { gfn2, wb97xd, better } = await thermo('CO');
    expect(wb97xd.energy).toBe(better);
    for (const quantity of ['internalEnergy', 'enthalpy', 'freeEnergy'] as const) {
      expect(wb97xd[quantity] - wb97xd.energy).toBeCloseTo(gfn2[quantity] - gfn2.energy, 10);
    }
    expect(wb97xd.entropy).toBe(gfn2.entropy);
    expect(wb97xd.zeroPoint).toBe(gfn2.zeroPoint);
  }, 60_000);
});
