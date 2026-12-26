/**
 * Joined and large rings through the local pipeline: the least strained of the
 * shapes OpenChemLib makes (ring-shapes.ts, ring-shape-search.ts), relaxed by
 * GFN2-xTB.
 *
 * Until 2026-12-26 their start was the flat drawing with a pucker: strychnine
 * closed a new bond and was shown held together, 45 kcal/mol up, and triptycene
 * and hexahelicene found no geometry at all. The energies are the Fortran xtb
 * 6.7.1 oracle's (`--gfn 2 --ohess vtight`), re-optimised from the app's result,
 * each confirmed a minimum with no imaginary mode; PubChem's own conformer,
 * optimised with GFN2-xTB, reaches the same one.
 */
import * as OCL from 'openchemlib';
import { describe, expect, it } from 'vitest';
import { parseMolBlock, type Molecule } from '../src/mol-parser';
import { fillMissingHydrogens } from '../src/chem/fill-hydrogens';
import { isMoleculeDrawn } from '../src/geometry/bond-integrity';
import { ringsToShape } from '../src/geometry/place3d';
import { findRingShapes } from '../src/geometry/ring-shape-search';
import type { RingShape } from '../src/geometry/ring-shapes';
import { localGeometry, onCpuClock } from './helpers/local-geometry';

function drawing(smiles: string): Molecule {
  const molecule = OCL.Molecule.fromSmiles(smiles);
  molecule.inventCoordinates();
  return parseMolBlock(molecule.toMolfile());
}

describe('joined and large rings reach xtb’s minimum', () => {
  it.each([
    ['strychnine', 'C1CN2CC3=CCO[C@H]4CC(=O)N5[C@H]6[C@H]4[C@H]3C[C@H]2[C@@]61C7=CC=CC=C75', -70.249747464215],
    ['artemisinin', 'C[C@@H]1CC[C@H]2[C@H](C(=O)O[C@H]3[C@@]24[C@H]1CC[C@](O3)(OO4)C)C', -63.684565171160],
    ['triptycene', 'C1=CC=C2C(=C1)C3C4=CC=CC=C4C2C5=CC=CC=C35', -49.979292494785],
    ['S₈, a crown', 'S1SSSSSSS1', -26.121139414074],
  ])('%s', async (_, smiles, energy) => {
    const local = (await onCpuClock(() => localGeometry(drawing(smiles))))!;
    expect(local.engine).toBe('gfn2');
    expect(local.gfn2!.converged).toBe(true);
    expect(isMoleculeDrawn(local.molecule)).toBe(true);
    expect(Math.abs(local.gfn2!.energyHartree - energy)).toBeLessThan(1e-4);
  }, 120_000);
});

describe('which rings are given a shape', () => {
  const systems = (smiles: string) => ringsToShape(fillMissingHydrogens(drawing(smiles))).map((s) => s.length);
  it.each([
    ['decalin', 'C1CCC2CCCCC2C1', [10]],
    ['cyclodecane', 'C1CCCCCCCCC1', [10]],
    ['cyclohexane: its chair is chosen by the groups on it', 'C1CCCCC1', []],
    ['a lactone with a group on it', 'CC1CCCC(=O)O1', [6]],
    ['the same, bare: one shape and its mirror image', 'C1CCC(=O)OC1', []],
    ['methylcyclopentane: a ring of five finds its own pucker', 'CC1CCCC1', []],
    ['methylcycloheptane', 'CC1CCCCCC1', [7]],
    ['toluene', 'Cc1ccccc1', []],
    ['naphthalene: flat, and drawn so', 'c1ccc2ccccc2c1', []],
    ['biphenyl: two rings, not joined', 'c1ccccc1-c1ccccc1', []],
  ])('%s', (_, smiles, sizes) => expect(systems(smiles)).toEqual(sizes));
});

describe('the search', () => {
  const shape = (strain: number): RingShape => ({ system: [0], strain, atoms: [], carried: new Map() });
  const molecule: Molecule = { atoms: [], bonds: [] };

  it('stops once the lowest strain has been met three times and nothing is rare', async () => {
    let asked = 0;
    const [best] = await findRingShapes(molecule, [[0]], (_, __, seeds) => {
      asked += seeds.length;
      return seeds.map((seed) => shape(seed % 10 === 0 ? 5 : 9));
    });
    expect(best.strain).toBe(5);
    expect(asked).toBe(48); // twice in the first 24
  });

  it('goes on while shapes met only once say there are more to come', async () => {
    let asked = 0;
    const [best] = await findRingShapes(molecule, [[0]], (_, __, seeds) => {
      asked += seeds.length;
      // two common shapes, a few near them met once, and the best one late
      return seeds.map((seed) => shape([60, 65, 70].includes(seed) ? 1 : seed < 48 && seed % 8 === 0 ? 5.5 + seed / 20 : seed % 2 ? 5 : 9));
    });
    expect(best.strain).toBe(1);
    expect(asked).toBeLessThan(240);
  });

  it('does not go on for rare shapes far too strained to matter', async () => {
    let asked = 0;
    await findRingShapes(molecule, [[0]], (_, __, seeds) => {
      asked += seeds.length;
      return seeds.map((seed) => shape(seed % 2 ? 5 : 50 + seed));
    });
    expect(asked).toBe(24);
  });

  it('goes on while the lowest is a rare one, and no further than 240', async () => {
    let asked = 0;
    const [best] = await findRingShapes(molecule, [[0]], (_, __, seeds) => {
      asked += seeds.length;
      return seeds.map((seed) => shape(seed === 200 ? 1 : 100 - seed / 4));
    });
    expect(best.strain).toBe(1);
    expect(asked).toBe(240);
  });

  it('leaves out rings that cannot be built', async () => {
    expect(await findRingShapes(molecule, [[0]], () => [])).toEqual([]);
  });
});
