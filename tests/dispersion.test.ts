/**
 * ωB97X-D's dispersion term (chem/dispersion.ts) against the one Gaussian 09
 * prints: two atoms of every element H–Rn at two separations, which fixes its
 * C₆ and its radius, and whole molecules, which fix how unlike atoms combine.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Molecule } from '../src/mol-parser';
import { dispersionEnergy } from '../src/chem/dispersion';
import { GFN2_ELEMENTS } from '../src/chem/elements';

const read = (file: string) => JSON.parse(readFileSync(fileURLToPath(new URL(`./references/${file}`, import.meta.url)), 'utf-8'));
const { separations, elements } = read('g09-dispersion.json') as { separations: number[]; elements: Record<string, number[]> };
const { molecules } = read('g09-wb97xd.json') as { molecules: Record<string, { atoms: Molecule['atoms']; dispersion: number }> };

describe('the dispersion term against Gaussian 09', () => {
  it('has every element def2-SVP does, H–Rn, to a microhartree’s hundredth', () => {
    expect(Object.keys(elements)).toEqual(GFN2_ELEMENTS);
    for (const [element, energies] of Object.entries(elements)) {
      separations.forEach((r, k) => {
        const pair = [{ element, x: 0, y: 0, z: 0 }, { element, x: 0, y: 0, z: r }];
        // the largest, two caesiums', is 0.011 Eh; the radii are kept to four decimals
        expect(Math.abs(dispersionEnergy(pair) - energies[k]), `${element} at ${r} Å`).toBeLessThan(1e-7);
      });
    }
  });

  for (const [name, { atoms, dispersion }] of Object.entries(molecules)) {
    it(`${name}`, () => {
      expect(Math.abs(dispersionEnergy(atoms) - dispersion)).toBeLessThan(1e-9);
    });
  }
});
