// The dipole drawn: a density's own, moved from the coordinate origin to the
// centre of mass, as an arrow from the δ+ end to the δ− end. The figures
// themselves are the engines' (tests/gfn2.test.ts, tests/hartree-fock.test.ts).
import { describe, it, expect } from 'vitest';
import { dipoleAboutCentreOfMass } from '../src/chem/charge-model/dipole';

describe('dipoleAboutCentreOfMass', () => {
  it("moves an ion's dipole from the coordinate origin to its centre of mass", () => {
    // a lone cation 5 Å from the origin: about the origin p = Q·r = 5 e·Å, but
    // about its own centre of mass it has none — an ion's dipole depends on
    // the origin, and the app's is the centre of mass
    const ion = { atoms: [{ element: 'Na', x: 5, y: 0, z: 0, charge: 1 }], bonds: [] };
    const aboutOrigin: [number, number, number] = [5 * 4.80320, 0, 0];
    expect(dipoleAboutCentreOfMass(ion, aboutOrigin).debye).toBeCloseTo(0, 3);
  });

  it('leaves a neutral molecule as given, and points the arrow δ+ → δ−', () => {
    const water = { atoms: [
      { element: 'O', x: 0, y: 0, z: 0.118 }, { element: 'H', x: 0, y: 0.755, z: -0.471 }, { element: 'H', x: 0, y: -0.755, z: -0.471 },
    ], bonds: [] };
    // physics convention: p points from δ− (O) toward δ+ (the H side, −z)
    const result = dipoleAboutCentreOfMass(water, [0, 0, -2.28]);
    expect(result.debye).toBeCloseTo(2.28, 3);
    expect(result.vector[2]).toBeCloseTo(1, 6); // the chemistry arrow: toward O
  });
});
