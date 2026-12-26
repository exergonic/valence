/**
 * ωB97X-D/def2-SVP (Chai and Head-Gordon, 2008) in the vendored engine against
 * Gaussian 09's on the same geometries (tests/references/g09-wb97xd.json).
 * The engine gives the Kohn–Sham energy alone, so Gaussian's empirical
 * dispersion is taken out of its total first. What is left between them is the
 * two programs' integration grids: tens of microhartrees at most.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { atomicNumber } from '../src/chem/elements';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const references = (JSON.parse(readFileSync(here('./references/g09-wb97xd.json'), 'utf-8')) as {
  molecules: Record<string, { atoms: { element: string; x: number; y: number; z: number }[]; energy: number; dispersion: number }>;
}).molecules;

describe('ωB97X-D/def2-SVP against Gaussian 09', () => {
  for (const [name, { atoms, energy, dispersion }] of Object.entries(references)) {
    it(`${name}: the energy without its dispersion`, async () => {
      const { loadOcc } = await import('../src/geometry/load-occ');
      const M = await loadOcc((file) => here(`../vendor/occ-wasm/${file}`));
      const positions = M.Mat3N.create(atoms.length);
      atoms.forEach((a, i) => { positions.set(0, i, a.x); positions.set(1, i, a.y); positions.set(2, i, a.z); });
      const molecule = new M.Molecule(M.IVec.fromArray(atoms.map((a) => atomicNumber(a.element))), positions);
      const basis = M.AOBasis.load(molecule.atoms(), 'def2-svp');
      basis.setPure(true); // def2's d shells are five functions, not six
      const scf = new M.KohnShamSCF(new M.DFT('wb97x-d', basis), M.SpinorbitalKind.Restricted);
      scf.setChargeMultiplicity(0, 1);
      expect(Math.abs(scf.run() - (energy - dispersion))).toBeLessThan(5e-5);
    }, 180_000);
  }
});
