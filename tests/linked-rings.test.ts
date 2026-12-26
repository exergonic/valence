/**
 * Two rings joined through one atom, built locally: every disaccharide. The
 * second ring used to stay where it was drawn while the walk grew the first in
 * 3D, so the bond between them began at whatever length was left (3.16 Å in
 * sucrose), and GFN2 made new bonds of the start or ran out of time
 * (NOTES.md, 2026-12-26). That each starts as the molecule drawn is
 * tests/embedder.test.ts's; here, that GFN2 finds the molecule drawn from it.
 */
import { describe, expect, it } from 'vitest';
import { parseMolBlock } from '../src/mol-parser';
import { stereodescriptors } from '../src/chem/stereodescriptors';
import { localGeometry, onCpuClock } from './helpers/local-geometry';
import { BETA_LACTOSE, SUCROSE, SUCROSE_NO_WEDGES } from './references/sketches';

describe('a disaccharide, built locally', () => {
  it('sucrose without stereochemistry is optimised, not set aside', async () => {
    const built = await onCpuClock(() => localGeometry(parseMolBlock(SUCROSE_NO_WEDGES)));
    expect(built?.engine).toBe('gfn2');
    expect(built?.gfn2?.converged).toBe(true);
  }, 180_000);

  it.each([
    ['sucrose', 'nine', SUCROSE, 'RRRRSSSSS'],
    ['lactose', 'ten', BETA_LACTOSE, 'RRRRRRRSSS'],
  ])('%s keeps its %s stereocentres as drawn', async (_, _count, sketch, descriptors) => {
    const built = await onCpuClock(() => localGeometry(parseMolBlock(sketch)));
    expect(built?.engine).toBe('gfn2');
    expect(built?.gfn2?.converged).toBe(true);
    // OpenChemLib's descriptors for the SMILES the sketch was drawn from
    expect(stereodescriptors(built!.molecule)?.centres.map((c) => c.descriptor).sort().join('')).toBe(descriptors);
  }, 180_000);
});
