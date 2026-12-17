/**
 * GFN2-xTB, pinned against the Fortran xTB oracle.
 *
 * PLAN.md's house rule for every phase: ship with a test that pins a value a
 * chemist knows, so a regression reads as a number. For this tier the numbers
 * are the oracle's, measured on identical geometries:
 *
 *   water, single point at the geometry below   -5.070325081194 Eh
 *   PCl5, after optimisation                    axial 2.1556 A, equatorial 2.0271 A
 *
 * The PCl5 assertion is the one that matters most: the axial bonds of a
 * trigonal bipyramid are the LONGER pair. MMFF94 with no phosphorus parameter
 * gets that backwards (measured: 138° angles, axial shortest), which is
 * precisely why this tier exists.
 *
 * The engine is loaded from `vendor/occ-wasm` on disk rather than through the
 * worker's `?url` assets, so this runs under Vitest in Node.
 */
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Molecule } from '../src/mol-parser';
import { parseMolBlock } from '../src/mol-parser';
import { SADDLE_FREQUENCY_THRESHOLD } from '../src/geometry/gfn2-refine';
import { EXAMPLES } from '../src/ui/examples';
import { gfn2Ladders } from '../src/chem/gfn2-xtb/orbital-ladder';
import { atomicNumber } from '../src/chem/elements';

beforeAll(() => {
  // The worker module registers `self.onmessage` at import time.
  const globals = globalThis as unknown as Record<string, unknown>;
  if (typeof globals.self === 'undefined') globals.self = globalThis;
});

const vendorFile = (name: string) =>
  fileURLToPath(new URL(`../vendor/occ-wasm/${name}`, import.meta.url));

const atom = (element: string, x: number, y: number, z: number) => ({ element, x, y, z });
const bond = (a: number, b: number) => ({ atom1Index: a, atom2Index: b, order: 1 });

const water: Molecule = {
  atoms: [
    atom('O', 0, 0, 0.11779),
    atom('H', 0, 0.75545, -0.47116),
    atom('H', 0, -0.75545, -0.47116),
  ],
  bonds: [bond(0, 1), bond(0, 2)],
};

const pcl5: Molecule = {
  atoms: [
    atom('P', 0, 0, 0),
    atom('Cl', 1.6, 0, 0),
    atom('Cl', -0.8, 1.4, 0),
    atom('Cl', -0.8, -1.4, 0),
    atom('Cl', 0, 0, 1.6),
    atom('Cl', 0, 0, -1.6),
  ],
  bonds: [bond(0, 1), bond(0, 2), bond(0, 3), bond(0, 4), bond(0, 5)],
};

async function refine(molecule: Molecule) {
  const { optimizeWithGfn2 } = await import('../src/geometry/gfn2-refine.worker');
  return optimizeWithGfn2(molecule, vendorFile);
}

describe('GFN2-xTB', () => {
  it('optimises water to a lower energy than the oracle single point', async () => {
    const result = await refine(water);
    expect(result).not.toBeNull();
    // The oracle's single point at the starting geometry is -5.070325081194 Eh,
    // so the optimised energy must sit just below it.
    expect(result!.energyHartree).toBeLessThan(-5.07033);
    expect(result!.converged).toBe(true);
  }, 180_000);

  it('optimises PCl5 to a trigonal bipyramid, axial bonds the longer pair', async () => {
    // with the kick the app gives every start (embed.ts): OCC 0.10.1's optimiser
    // refuses this one, squeezed to 1.6 Å, while it is exactly symmetric
    const { breakSymmetry } = await import('../src/geometry/embed');
    const result = await refine(breakSymmetry(pcl5));
    expect(result).not.toBeNull();
    expect(result!.converged).toBe(true);
    const atoms = result!.molecule.atoms;
    const distance = (i: number, j: number) =>
      Math.hypot(atoms[i].x - atoms[j].x, atoms[i].y - atoms[j].y, atoms[i].z - atoms[j].z);

    const axial = [distance(0, 4), distance(0, 5)];
    const equatorial = [distance(0, 1), distance(0, 2), distance(0, 3)];

    // Five equal bonds would be wrong: a trigonal bipyramid has two long
    // (axial) and three short (equatorial) bonds.
    expect(Math.min(...axial)).toBeGreaterThan(Math.max(...equatorial));
    for (const d of axial) expect(d).toBeCloseTo(2.156, 2);
    for (const d of equatorial) expect(d).toBeCloseTo(2.027, 2);

    // The charges see the same split, which is the point of offering them next
    // to MMFF94's: BCI types all five chlorines alike (generic parameters for
    // a 5-coordinate phosphorus), GFN2 distinguishes the axial pair.
    const charges = result!.charges;
    expect(charges).not.toBeNull();
    expect(charges!.length).toBe(atoms.length);
    const axialQ = [charges![4], charges![5]];
    const equatorialQ = [charges![1], charges![2], charges![3]];
    expect(Math.max(...axialQ)).toBeLessThan(Math.min(...equatorialQ));
  }, 180_000);

  // The charges ride back with the geometry: the display offers them next to
  // the MMFF94 model, and they are only usable if they describe the returned
  // structure — a wrong length, or an array left over from a rejected
  // line-search trial, would be silently wrong on screen.
  it('returns per-atom charges for the geometry it returns', async () => {
    const result = await refine(water);
    expect(result).not.toBeNull();
    const charges = result!.charges;
    expect(charges).not.toBeNull();
    expect(charges!.length).toBe(result!.molecule.atoms.length);
    // A neutral molecule sums to zero, oxygen is the negative end (GFN2's
    // Mulliken charges for water sit near O −0.56, H +0.28), and the two
    // hydrogens of the optimised, symmetric water carry the same charge.
    expect(charges!.reduce((sum, q) => sum + q, 0)).toBeCloseTo(0, 6);
    expect(charges![0]).toBeLessThan(-0.4);
    expect(charges![1]).toBeGreaterThan(0.2);
    expect(charges![1]).toBeCloseTo(charges![2], 3);
  }, 180_000);

  // The Hessian verdict: a gradient-based stop cannot tell a minimum from a
  // saddle — both have zero gradient — so a converged run reports its
  // curvature, and the app says which one is on screen.
  it('reports a curvature verdict for a converged run', async () => {
    const result = await refine(water);
    expect(result!.lowestFrequency).not.toBeNull();
    expect(result!.lowestFrequency!).toBeGreaterThan(SADDLE_FREQUENCY_THRESHOLD);
  }, 180_000);

  // The default charge model is GFN2's for every structure on screen, so a
  // structure the engine did not produce (a PubChem conformer, an example)
  // gets a single point at its own geometry. At the optimiser's geometry that
  // single point must be the optimiser's charges — one model, not two.
  it("gives the optimiser's own charges as a single point at its geometry", async () => {
    const { propertiesAt } = await import('../src/geometry/gfn2-refine.worker');
    const result = await refine(water);
    const charges = (await propertiesAt(result!.molecule, vendorFile))?.charges ?? null;
    expect(charges).not.toBeNull();
    charges!.forEach((q, i) => expect(q).toBeCloseTo(result!.charges![i], 4));
  }, 180_000);

  // An ion's drawn charge reaches the engine: the charges sum to it.
  it("carries an ion's net charge into the single point — [Ni(CN)₄]²⁻", async () => {
    const { propertiesAt } = await import('../src/geometry/gfn2-refine.worker');
    const example = EXAMPLES.find((e) => e.name.startsWith('Tetracyanonickelate'));
    const nicn4 = parseMolBlock(example!.mol);
    const charges = (await propertiesAt(nicn4, vendorFile))?.charges ?? null;
    expect(charges).not.toBeNull();
    expect(charges!.length).toBe(nicn4.atoms.length);
    expect(charges!.reduce((sum, q) => sum + q, 0)).toBeCloseTo(-2, 6);
  }, 180_000);

  // The vibrations that come with the Hessian check, against the oracle at
  // its own minimum (xtb 6.7.1 --gfn 2 --ohess): 1540.8, 3637.3, 3645.4 cm⁻¹ —
  // the bend, then the symmetric and antisymmetric O–H stretches.
  it("gives water's three vibrations — bend and two stretches — against the oracle", async () => {
    const result = await refine(water);
    const modes = result!.vibrations!;
    expect(modes.map((m) => m.frequency).length).toBe(3);
    // within 10 cm⁻¹: our minimum and finite-difference step are not xtb's
    // to the last digit (measured 2026-10-09: 5.3 cm⁻¹ on the symmetric stretch)
    [1540.8, 3637.3, 3645.4].forEach((oracle, i) => expect(Math.abs(modes[i].frequency - oracle)).toBeLessThan(10));
    // the bend moves the hydrogens most, the oxygen little
    const [o, h1] = modes[0].displacements.map((d) => Math.hypot(...d));
    expect(h1).toBeGreaterThan(o * 4);
  }, 180_000);

  // What one single point knows beyond the charges, pinned against the
  // Fortran xTB oracle at the same water geometry (xtb 6.7.1 --gfn 2):
  // full dipole 2.278 D (point charges alone 1.59 D), Wiberg O–H 0.920,
  // HOMO −12.1801 eV, LUMO 2.4658 eV.
  it('gives the full dipole, the Wiberg bond orders and the orbital ladder — water, against the oracle', async () => {
    const { propertiesAt } = await import('../src/geometry/gfn2-refine.worker');
    const p = await propertiesAt(water, vendorFile);
    expect(p).not.toBeNull();
    const [mx, my, mz] = p!.dipole!;
    expect(Math.hypot(mx, my, mz)).toBeCloseTo(2.278, 2);
    expect(p!.bondOrders[0]).toBeCloseTo(0.920, 3);
    expect(p!.bondOrders[1]).toBeCloseTo(0.920, 3);
    const homo = p!.alpha.occupations.filter((o) => o > 0.5).length - 1;
    expect(homo).toBe(3); // four occupied valence orbitals: 8 electrons
    expect(p!.alpha.energies[homo]).toBeCloseTo(-12.18, 1);
    expect(p!.alpha.energies[homo + 1]).toBeCloseTo(2.47, 1);
    // the HOMO is oxygen's lone pair: nearly all of it on O
    expect(gfn2Ladders(water, p!)!.alpha.atomShares[homo][0]).toBeGreaterThan(0.9);
    expect(p!.spin).toBeNull();
    expect(p!.beta).toBeNull();
  }, 180_000);

  // The atomic dipoles, in the molecule's axes and e·Å, rebuild the full
  // dipole with the charges, and they make the lone-pair side of water's
  // surface more negative than its point charges alone do.
  it("gives each atom's own dipole: with the charges they make the full dipole, and they deepen water's lone-pair side", async () => {
    const { propertiesAt } = await import('../src/geometry/gfn2-refine.worker');
    const { espPotentialAt } = await import('../src/chem/charge-model/esp');
    const p = (await propertiesAt(water, vendorFile))!;
    const mu = [0, 1, 2].map((k) => water.atoms.reduce((sum, a, i) =>
      sum + p.charges[i] * [a.x, a.y, a.z][k] + p.atomicDipoles![i][k], 0));
    const debye = Math.hypot(mu[0], mu[1], mu[2]) * 4.80320;
    expect(debye).toBeCloseTo(Math.hypot(...p.dipole!), 2);
    // 1.6 Å beyond the oxygen, on the side away from the hydrogens
    const [x, y, z] = [0, 0, water.atoms[0].z + 1.6];
    const charges = espPotentialAt(x, y, z, water.atoms, p.charges);
    const full = espPotentialAt(x, y, z, water.atoms, p.charges, { dipoles: p.atomicDipoles!, quadrupoles: null });
    expect(full).toBeLessThan(charges);
  }, 180_000);

  // The atomic quadrupoles, turned back from the principal-axis frame: with
  // the charges' quadrupole and the atomic dipoles' they rebuild the oracle's
  // "full" molecular quadrupole (xtb prints it about the coordinate origin, in
  // e·bohr², Buckingham's ½(3xᵢxⱼ − r²δ)): −1.249, 0, 1.405, 0, 0, −0.156.
  it("gives each atom's quadrupole: with the rest they rebuild water's full molecular quadrupole, against the oracle", async () => {
    const { propertiesAt } = await import('../src/geometry/gfn2-refine.worker');
    const p = (await propertiesAt(water, vendorFile))!;
    const order: Array<[number, number]> = [[0, 0], [0, 1], [1, 1], [0, 2], [1, 2], [2, 2]];
    const toBohr2 = 1 / 0.529177210903 ** 2;
    const total = order.map(([i, j], c) => water.atoms.reduce((sum, a, n) => {
      const r = [a.x, a.y, a.z];
      const mu = p.atomicDipoles![n];
      const r2 = r[0] ** 2 + r[1] ** 2 + r[2] ** 2;
      const charge = p.charges[n] * (1.5 * r[i] * r[j] - (i === j ? 0.5 * r2 : 0));
      const dipole = 1.5 * (r[i] * mu[j] + r[j] * mu[i]) - (i === j ? r[0] * mu[0] + r[1] * mu[1] + r[2] * mu[2] : 0);
      return sum + charge + dipole + p.atomicQuadrupoles![n][c];
    }, 0) * toBohr2);
    [-1.249, 0, 1.405, 0, 0, -0.156].forEach((oracle, c) => expect(Math.abs(total[c] - oracle)).toBeLessThan(0.01));
  }, 180_000);

  // The exact potential and the density, straight from the engine: the density
  // holds water's eight valence electrons, and far from the molecule the exact
  // potential is GFN2's multipole sum (charges, dipoles, quadrupoles) — the two
  // can only part where the electron clouds still overlap.
  it("integrates water's density to its 8 valence electrons, and matches the multipoles far away", async () => {
    const { propertiesAt } = await import('../src/geometry/gfn2-refine.worker');
    const { espPotentialAt } = await import('../src/chem/charge-model/esp');
    const createOccModule = (await import('../vendor/occ-wasm/occjs.js')).default as any;
    const M = await createOccModule({ locateFile: vendorFile });
    const p = (await propertiesAt(water, vendorFile))!;
    const positions = M.Mat3N.create(3);
    water.atoms.forEach((a, i) => { positions.set(0, i, a.x); positions.set(1, i, a.y); positions.set(2, i, a.z); });
    const calc = M.XtbCalculator.fromMolecule(new M.Molecule(M.IVec.fromArray([8, 1, 1]), positions));
    calc.singlePointEnergy();
    const BOHR = 0.529177210903;
    const h = 0.25, reach = 8;
    const grid: number[] = [];
    for (let x = -reach; x <= reach; x += h) for (let y = -reach; y <= reach; y += h) for (let z = -reach; z <= reach; z += h) grid.push(x, y, z);
    const points = M.Mat3N.create(grid.length / 3);
    for (let i = 0; i < grid.length / 3; i++) for (let c = 0; c < 3; c++) points.set(c, i, grid[3 * i + c]);
    const rho = calc.densityValues(points);
    let electrons = 0;
    for (let i = 0; i < grid.length / 3; i++) electrons += rho.get(i) * h ** 3;
    expect(electrons).toBeCloseTo(8, 2);
    // 8 Å out along each axis
    const far = [[8, 0, 0], [0, 8, 0], [0, 0, 8], [0, 0, -8]];
    const at = M.Mat3N.create(far.length);
    far.forEach((pt, i) => pt.forEach((v, c) => at.set(c, i, v / BOHR)));
    const exact = calc.electrostaticPotential(at);
    far.forEach((pt, i) => {
      const multipoles = espPotentialAt(pt[0], pt[1], pt[2], water.atoms, p.charges,
        { dipoles: p.atomicDipoles!, quadrupoles: p.atomicQuadrupoles });
      expect(exact.get(i) / BOHR).toBeCloseTo(multipoles, 4);
    });
  }, 180_000);

  // The ESP as the app draws it under GFN2: water's 0.001 au density surface,
  // coloured by the exact potential — most negative over the lone pairs, most
  // positive over the hydrogens.
  it("draws water's ESP on its 0.001 au density surface, negative over the lone pairs", async () => {
    const { propertiesAt, espSurface } = await import('../src/geometry/gfn2-refine.worker');
    const p = (await propertiesAt(water, vendorFile))!;
    const surface = (await espSurface(p.key))!;
    expect(surface.vertexCount).toBeGreaterThan(1000);
    // every vertex sits a van der Waals-like distance from the nearest nucleus
    for (let v = 0; v < surface.vertexCount; v += 97) {
      const d = Math.min(...water.atoms.map((a) => Math.hypot(
        surface.positions[3 * v] - a.x, surface.positions[3 * v + 1] - a.y, surface.positions[3 * v + 2] - a.z)));
      expect(d).toBeGreaterThan(0.8);
      expect(d).toBeLessThan(3);
    }
    let lowest = 0, highest = 0;
    for (let v = 1; v < surface.vertexCount; v++) {
      if (surface.potentials[v] < surface.potentials[lowest]) lowest = v;
      if (surface.potentials[v] > surface.potentials[highest]) highest = v;
    }
    // the lowest point is on the oxygen's far side (+z, away from the
    // hydrogens at −z); the highest beyond a hydrogen
    expect(surface.positions[3 * lowest + 2]).toBeGreaterThan(water.atoms[0].z);
    expect(surface.positions[3 * highest + 2]).toBeLessThan(water.atoms[0].z);
    expect(surface.potentials[lowest]).toBeLessThan(0);
    expect(surface.potentials[highest]).toBeGreaterThan(0);
  }, 180_000);

  // The charge sets beyond Mulliken, three ways of dividing the same density.
  // ESP-fitted charges are fitted to the potential outside, so they give back
  // the full dipole; Hirshfeld's real-space shares are famously small, and
  // CM5's bond correction roughly doubles them (DFT water: about −0.33 and
  // −0.66 on the O). The Hirshfeld grid must hold the net charge by itself.
  it("divides water's density three ways: ESP-fitted, Hirshfeld, CM5", async () => {
    const { propertiesAt, chargeSets } = await import('../src/geometry/gfn2-refine.worker');
    const p = (await propertiesAt(water, vendorFile))!;
    const sets = (await chargeSets(p.key))!;
    const esp = sets.espFitted!, hirshfeld = sets.hirshfeld!, cm5 = sets.cm5!;
    for (const q of [esp, hirshfeld, cm5]) expect(q.reduce((a, b) => a + b, 0)).toBeCloseTo(0, 6);
    expect(Math.abs(sets.hirshfeldResidual!)).toBeLessThan(2e-3);
    const debye = Math.hypot(...[0, 1, 2].map((c) =>
      esp.reduce((sum, q, i) => sum + q * [water.atoms[i].x, water.atoms[i].y, water.atoms[i].z][c], 0) * 4.80320));
    expect(debye).toBeCloseTo(Math.hypot(...p.dipole!), 1);
    expect(hirshfeld[0]).toBeGreaterThan(-0.45);
    expect(hirshfeld[0]).toBeLessThan(-0.25);
    expect(cm5[0]).toBeGreaterThan(-0.8);
    expect(cm5[0]).toBeLessThan(-0.6);
    expect(cm5[1]).toBeCloseTo(cm5[2], 3); // the golden-spiral grid is not symmetric
  }, 180_000);

  // The inductive effect, on the conformers PubChem returns: a chlorine on the
  // far carbon leaves the oxygen less negative under every charge set, and
  // CM5 shows it on the oxygen's own carbon as well (Mulliken barely moves
  // that carbon: its hydrogens carry the change).
  it('shows the chlorine’s pull on 2-chloroethanolate against ethoxide', async () => {
    const { propertiesAt, chargeSets } = await import('../src/geometry/gfn2-refine.worker');
    const { PUBCHEM_ETHOXIDE_SDF, PUBCHEM_CHLOROETHOXIDE_SDF } = await import('./fixtures');
    const run = async (sdf: string) => {
      const molecule = parseMolBlock(sdf);
      const p = (await propertiesAt(molecule, vendorFile))!;
      const sets = (await chargeSets(p.key))!;
      const oxygen = molecule.atoms.findIndex((a) => a.element === 'O');
      const bonded = molecule.bonds.find((b) =>
        (b.atom1Index === oxygen || b.atom2Index === oxygen))!;
      const carbon = bonded.atom1Index === oxygen ? bonded.atom2Index : bonded.atom1Index;
      return { mulliken: p.charges, cm5: sets.cm5!, oxygen, carbon };
    };
    const plain = await run(PUBCHEM_ETHOXIDE_SDF);
    const chloro = await run(PUBCHEM_CHLOROETHOXIDE_SDF);
    expect(chloro.mulliken[chloro.oxygen]).toBeGreaterThan(plain.mulliken[plain.oxygen] + 0.02);
    expect(chloro.cm5[chloro.oxygen]).toBeGreaterThan(plain.cm5[plain.oxygen] + 0.02);
    expect(chloro.cm5[chloro.carbon]).toBeGreaterThan(plain.cm5[plain.carbon] + 0.005);
  }, 180_000);

  // An odd electron count runs as a doublet, and the spin it carries is one
  // electron's worth, shared out over the atoms (H₃Si–Ni as CIR built it).
  it('runs an odd electron count as a doublet and reports where the spin sits — H₃Si–Ni', async () => {
    const { propertiesAt } = await import('../src/geometry/gfn2-refine.worker');
    const sini = parseMolBlock(`H3NiSi
  cir

  5  4  0  0  0  0  0  0  0  0999 V2000
   -1.6773    0.0000    0.0000 Si  0  0  0  0  0  0  0  0  0  0  0  0
   -2.1723   -1.3998    0.0289 H   0  0  0  0  0  0  0  0  0  0  0  0
   -2.1723    0.6749   -1.2267 H   0  0  0  0  0  0  0  0  0  0  0  0
   -2.1723    0.7249    1.1978 H   0  0  0  0  0  0  0  0  0  0  0  0
    0.9147    0.0000    0.0000 Ni  0  0  0  0  0  0  0  0  0  0  0  0
  1  2  1  0  0  0  0
  1  3  1  0  0  0  0
  1  4  1  0  0  0  0
  1  5  1  0  0  0  0
M  END
`);
    const p = await propertiesAt(sini, vendorFile);
    expect(p).not.toBeNull();
    expect(p!.multiplicity).toBe(2);
    expect(p!.spin!.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 4);
    expect(p!.beta).not.toBeNull();
  }, 180_000);

  // The 3-ring planarity repair that used to run after this tier was removed
  // 2026-10-02 (the engines own the geometry). This pins the premise of that
  // removal: GFN2's own cyclopropenyl cation is planar — no correction needed.
  it('optimises the cyclopropenyl cation to a planar ring', async () => {
    const mol = parseMolBlock(`JME 2024-04-29 Mon Sep 28 09:40:17 GMT-400 2026

  3  3  0  0  0  0  0  0  0  0999 V2000
    1.4000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
    0.7000    1.2124    0.0000 C   0  3  0  0  0  0  0  0  0  0  0  0
    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
  1  2  1  0  0  0  0
  2  3  1  0  0  0  0
  3  1  2  0  0  0  0
M  CHG  1   2   1
M  END
`);
    const result = await refine(mol);
    expect(result).not.toBeNull();
    expect(result!.converged).toBe(true);

    // Ring = the three carbons; each exocyclic H must sit in the ring plane.
    const [c0, c1, c2] = [0, 1, 2].map((i) => result!.molecule.atoms[i]);
    const u = [c1.x - c0.x, c1.y - c0.y, c1.z - c0.z];
    const v = [c2.x - c0.x, c2.y - c0.y, c2.z - c0.z];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const len = Math.hypot(n[0], n[1], n[2]);
    for (let h = 3; h < 6; h++) {
      const p = result!.molecule.atoms[h];
      const outOfPlane = Math.abs(
        (n[0] * (p.x - c0.x) + n[1] * (p.y - c0.y) + n[2] * (p.z - c0.z)) / len,
      );
      expect(outOfPlane).toBeLessThan(0.01);
    }
  }, 180_000);

  // A drawn H-O-H reaches the engine exactly linear (the embedder's
  // LINEAR_VECTORS ±x), and linear water is a saddle the descent cannot
  // leave — the bend gradient is exactly zero by symmetry (measured:
  // start 180.0°, end 180.0°, converged, E -5.02063 Eh against the bent
  // minimum). The pipeline breaks the symmetry first (breakSymmetry — this
  // test composes exactly what the manager posts to the worker), so a linear
  // start must come back bent and below the saddle energy.
  it('bends a linear-start water instead of keeping it linear', async () => {
    const { breakSymmetry } = await import('../src/geometry/embed');
    const result = await refine(breakSymmetry(linearWater));
    expect(result).not.toBeNull();
    expect(result!.converged).toBe(true);
    expect(waterAngle(result!.molecule)).toBeGreaterThan(95);
    expect(waterAngle(result!.molecule)).toBeLessThan(115);
    expect(result!.energyHartree).toBeLessThan(-5.02063);
  }, 180_000);

  // Without the kick the optimiser does converge — onto the D∞h saddle, the
  // bend gradient being exactly zero by symmetry. The Hessian sees the
  // imaginary bend, the run pushes the structure down it and re-optimises,
  // and what comes back is the bent minimum, with the escape counted and a
  // verdict that is no longer a saddle.
  it('escapes a saddle it converged onto — linear water, no kick', async () => {
    const result = await refine(linearWater);
    expect(result).not.toBeNull();
    expect(result!.converged).toBe(true);
    expect(result!.saddleEscapes).toBeGreaterThanOrEqual(1);
    expect(result!.lowestFrequency!).toBeGreaterThan(SADDLE_FREQUENCY_THRESHOLD);
    expect(waterAngle(result!.molecule)).toBeGreaterThan(95);
    expect(waterAngle(result!.molecule)).toBeLessThan(115);
    expect(result!.energyHartree).toBeLessThan(-5.02063);
  }, 180_000);

  // A soft saddle. The embedder sets every single bond anti, so acetaldehyde's
  // methyl starts with a C–H anti to the oxygen — the staggered conformer, a
  // saddle (the minimum eclipses C=O with a C–H) — and the descent keeps that
  // mirror plane. Its imaginary torsion, 166i cm⁻¹, has a raw Hessian
  // eigenvalue of only −0.0018 Eh/bohr², which a verdict on the raw spectrum
  // called a minimum and listed "ν1 · 166i cm⁻¹" among the vibrations
  // (2026-10-20). Read from the vibrations, the run escapes it: one push,
  // 1.0 kcal/mol down (experiment's barrier 1.16), the torsion at 145 cm⁻¹
  // (experiment ~150).
  it('escapes the staggered methyl saddle — acetaldehyde, as sketched', async () => {
    const { localGeometry } = await import('./helpers/local-geometry');
    const sketch: Molecule = {
      atoms: [atom('C', 0, 0, 0), atom('C', 1.3, 0.75, 0), atom('O', 2.6, 0, 0)],
      bonds: [bond(0, 1), { ...bond(1, 2), order: 2 }],
    };
    const local = await localGeometry(sketch);
    const result = local!.gfn2!;
    expect(result.converged).toBe(true);
    expect(result.saddleEscapes).toBeGreaterThanOrEqual(1);
    expect(result.lowestFrequency!).toBeGreaterThan(SADDLE_FREQUENCY_THRESHOLD);
    expect(result.vibrations!.every((mode) => mode.frequency > 0)).toBe(true);
    // the staggered saddle sits at −10.355108 Eh, the eclipsed minimum at −10.356705
    expect(result.energyHartree).toBeLessThan(-10.3565);

    // one methyl C–H eclipses the C=O: an H–C–C=O torsion near 0°
    const atoms = local!.molecule.atoms;
    const methylH = local!.molecule.bonds
      .filter((b) => b.atom1Index === 0 || b.atom2Index === 0)
      .map((b) => (b.atom1Index === 0 ? b.atom2Index : b.atom1Index))
      .filter((i) => atoms[i].element === 'H');
    const torsion = (h: number) => {
      const [p, q, r, s] = [atoms[h], atoms[0], atoms[1], atoms[2]];
      const b1 = [q.x - p.x, q.y - p.y, q.z - p.z];
      const b2 = [r.x - q.x, r.y - q.y, r.z - q.z];
      const b3 = [s.x - r.x, s.y - r.y, s.z - r.z];
      const cross = (u: number[], v: number[]) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const dot = (u: number[], v: number[]) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
      const n1 = cross(b1, b2);
      const n2 = cross(b2, b3);
      const m = cross(n1, b2.map((x) => x / Math.hypot(b2[0], b2[1], b2[2])));
      return (Math.atan2(dot(m, n2), dot(n1, n2)) * 180) / Math.PI;
    };
    expect(Math.min(...methylH.map((h) => Math.abs(torsion(h))))).toBeLessThan(10);
  }, 180_000);
});

describe('the analytic gradient is the exact derivative', () => {
  // OCC 0.9.4's analytic GFN2 gradient was wrong for polar species: D4's charge
  // potential never entered the Hamiltonian, so the gradient missed a
  // charge-response term (peterspackman/occ#58) — 4.6e-4 Eh/bohr on the
  // cyclopropenyl anion — and Berny reported the anion converged at −7.899336
  // Eh, 4.7 kcal/mol above the minimum. The vendored build (5644eaf) makes D4
  // self-consistent and the app trusts the optimiser's answer outright, so this pins
  // what that trust rests on. The start is the user's planar wb97x-D3 geometry
  // (a saddle), as in hessian-verdict.test.ts.
  const coordinates = [
    [-0.38805807296094, -0.55379677203097, -0.00000516874794], [1.96428381555042, -0.33618719672166, 0.00000798989796],
    [-0.4817129625322, 0.79178857900362, -0.00000671254584], [0.90831673450787, -0.18163055167206, -0.00000886276546],
    [-1.01558024601627, -1.45147946730454, 0.00000575624305], [-0.98794926854887, 1.73130540872561, 0.00000699791823],
  ];
  const elements = ['C', 'H', 'C', 'C', 'H', 'H'];
  const anion: Molecule = {
    atoms: elements.map((element, i) => ({ ...atom(element, coordinates[i][0], coordinates[i][1], coordinates[i][2]), charge: i === 0 ? -1 : 0 })),
    bonds: [
      bond(0, 2), { ...bond(2, 3), order: 2 }, bond(3, 0), bond(3, 1), bond(0, 4), bond(2, 5),
    ],
  };

  it('matches the numerical gradient on the polar molecules 0.9.4 got wrong', async () => {
    const { PHENYLBUTENE_BROMONIUM, DIPHENYLETHYLENE_BROMONIUM } = await import('./references/bromonium-ions');
    const createOccModule = (await import('../vendor/occ-wasm/occjs.js')).default as any;
    const M = await createOccModule({ locateFile: vendorFile });
    const BOHR = 0.529177210903;
    // measured on 0.9.4: 4.6e-4, 2.0e-4, 1.7e-4 Eh/bohr; on 5644eaf ≤ 3e-7
    for (const molecule of [anion, PHENYLBUTENE_BROMONIUM, DIPHENYLETHYLENE_BROMONIUM]) {
      const n = molecule.atoms.length;
      const positions = M.Mat3N.create(n);
      molecule.atoms.forEach((a, i) => { positions.set(0, i, a.x); positions.set(1, i, a.y); positions.set(2, i, a.z); });
      const calc = M.XtbCalculator.fromMolecule(new M.Molecule(M.IVec.fromArray(molecule.atoms.map((a) => atomicNumber(a.element))), positions));
      calc.charge = molecule.atoms.reduce((s, a) => s + (a.charge ?? 0), 0);
      const bohr = M.Mat3N.create(n);
      molecule.atoms.forEach((a, i) => { bohr.set(0, i, a.x / BOHR); bohr.set(1, i, a.y / BOHR); bohr.set(2, i, a.z / BOHR); });
      calc.updateStructure(bohr);
      const analytic = calc.energyAndGradient(false, 0).gradient;
      const numerical = calc.energyAndGradient(true, 1e-3).gradient;
      let worst = 0;
      for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(analytic.get(c, i) - numerical.get(c, i)));
      expect(worst).toBeLessThan(5e-6);
      calc.delete();
    }
  }, 180_000);

  // Berny, OCC's optimiser before 0.10, tested convergence on its own internal
  // coordinates. On the 1,1-diphenylethylene bromonium it passed with the Cartesian gradient at
  // 8.5e-3 Eh/bohr, the C–Br at 2.63 Å, 8 kcal/mol above the open ion that the
  // Fortran xtb oracle finds (2.75 Å, −39.701396 Eh). Today's tests each
  // atom's Cartesian gradient.
  it('does not stop short on the diphenylethylene bromonium', async () => {
    const { DIPHENYLETHYLENE_BROMONIUM } = await import('./references/sketches');
    const { breakSymmetry, embed3D } = await import('../src/geometry/embed');
    const result = await refine(breakSymmetry(embed3D(parseMolBlock(DIPHENYLETHYLENE_BROMONIUM)).separated));
    expect(result?.converged).toBe(true);
    expect(result!.energyHartree).toBeLessThan(-39.7013);
    const [c, br] = [result!.molecule.atoms[2], result!.molecule.atoms[1]];
    expect(Math.hypot(c.x - br.x, c.y - br.y, c.z - br.z)).toBeGreaterThan(2.7);
  }, 120_000);

  it('so the optimiser alone reaches the cyclopropenyl anion\'s minimum', async () => {
    const result = await refine(anion);
    expect(result).not.toBeNull();
    expect(result!.converged).toBe(true);
    // the true minimum is −7.906790 Eh; on 0.9.4's gradient Berny stopped at −7.899336
    expect(result!.energyHartree).toBeLessThan(-7.9065);
    expect(result!.lowestFrequency!).toBeGreaterThan(SADDLE_FREQUENCY_THRESHOLD);
    // the gradient, not the saddle escape, gets it there
    expect(result!.saddleEscapes).toBe(0);
  }, 180_000);
});

const linearWater: Molecule = {
  atoms: [atom('O', 0, 0, 0), atom('H', 0.97, 0, 0), atom('H', -0.97, 0, 0)],
  bonds: [bond(0, 1), bond(0, 2)],
};

function waterAngle(molecule: Molecule): number {
  const [o, h1, h2] = molecule.atoms;
  const u = [h1.x - o.x, h1.y - o.y, h1.z - o.z];
  const v = [h2.x - o.x, h2.y - o.y, h2.z - o.z];
  const cos = (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (Math.hypot(...u) * Math.hypot(...v));
  return (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
}

/**
 * The claims AGENTS.md makes of GFN2-xTB, held here, each against the Fortran
 * xtb oracle (6.7.1, `--gfn 2`, lenovo ~/claims and ~/naoh) at a geometry the
 * test names. AGENTS.md states the claim and points here; the figures live
 * only in this block. Experiment: water's dipole 1.85 D, angle 104.5°;
 * pyridine's dipole 2.19 D; NaOH linear.
 */
describe('the claims AGENTS.md makes of GFN2-xTB', () => {
  const debye = (molecule: Molecule, charges: number[]) => {
    const mu = [0, 0, 0];
    molecule.atoms.forEach((a, i) => { mu[0] += charges[i] * a.x; mu[1] += charges[i] * a.y; mu[2] += charges[i] * a.z; });
    return Math.hypot(mu[0], mu[1], mu[2]) * 4.80320471; // e·Å → D
  };

  // At the fixed water geometry above (O–H 0.958 Å, 104°): oracle full 2.278 D,
  // q only 1.594 D. The full dipole overshoots experiment; the point charges
  // alone undershoot it — so the labels need not add up to the arrow.
  it("water's full dipole overshoots experiment, its point charges alone undershoot it", async () => {
    const { propertiesAt } = await import('../src/geometry/gfn2-refine.worker');
    const p = (await propertiesAt(water, vendorFile))!;
    expect(Math.hypot(...p.dipole!)).toBeCloseTo(2.278, 2);
    expect(debye(water, p.charges)).toBeCloseTo(1.594, 2);
    expect(Math.hypot(...p.dipole!)).toBeGreaterThan(1.85);
    expect(debye(water, p.charges)).toBeLessThan(1.85);
  }, 180_000);

  // At GFN2's own minimum: oracle 107.22°, against experiment's 104.5°.
  it("opens water's angle past experiment's", async () => {
    const result = (await refine(water))!;
    const [o, h1, h2] = result.molecule.atoms;
    const u = [h1.x - o.x, h1.y - o.y, h1.z - o.z];
    const v = [h2.x - o.x, h2.y - o.y, h2.z - o.z];
    const angle = (Math.acos((u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (Math.hypot(...u) * Math.hypot(...v))) * 180) / Math.PI;
    expect(Math.abs(angle - 107.22)).toBeLessThan(0.2);
  }, 180_000);

  // At GFN2's own minimum (the app's example, optimised): oracle full 2.101 D,
  // q only 1.050 D. The full dipole lands near experiment's 2.19 D; the point
  // charges give half of it.
  it("puts pyridine's full dipole near experiment, its point charges at half", async () => {
    const { optimisedExample } = await import('./helpers/local-geometry');
    const { propertiesAt } = await import('../src/geometry/gfn2-refine.worker');
    const pyridine = await optimisedExample('Pyridine');
    const p = (await propertiesAt(pyridine, vendorFile))!;
    expect(Math.abs(Math.hypot(...p.dipole!) - 2.101)).toBeLessThan(0.02);
    expect(Math.abs(debye(pyridine, p.charges) - 1.050)).toBeLessThan(0.02);
  }, 180_000);

  // At GFN2's own minimum: oracle Mulliken C −0.029; MMFF94's BCI model puts
  // −0.15 on the same carbons. GFN2's charges are not comparable to BCI's in
  // magnitude.
  it("gives benzene's carbons a fifth of the BCI model's charge", async () => {
    const { optimisedExample } = await import('./helpers/local-geometry');
    const { propertiesAt } = await import('../src/geometry/gfn2-refine.worker');
    const { chargeModelResult } = await import('../src/chem/charge-model/bci-charges');
    const benzene = await optimisedExample('Benzene');
    const p = (await propertiesAt(benzene, vendorFile))!;
    const carbons = benzene.atoms.map((a, i) => (a.element === 'C' ? i : -1)).filter((i) => i >= 0);
    for (const c of carbons) expect(p.charges[c]).toBeCloseTo(-0.029, 2);
    const bci = chargeModelResult(benzene)!.charges;
    for (const c of carbons) expect(bci[c]).toBeCloseTo(-0.15, 2);
  }, 180_000);

  // From the oracle's minimum (154.6°, −4.7806745 Eh; linear 0.40 kcal/mol
  // higher): GFN2 keeps NaOH bent where experiment has it linear.
  it('bends NaOH, where experiment has it linear', async () => {
    const { NAOH } = await import('./references/oracle-minima');
    const { breakSymmetry } = await import('../src/geometry/embed');
    const result = (await refine(breakSymmetry(NAOH)))!;
    const [na, o, h] = result.molecule.atoms;
    const u = [na.x - o.x, na.y - o.y, na.z - o.z];
    const v = [h.x - o.x, h.y - o.y, h.z - o.z];
    const angle = (Math.acos((u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (Math.hypot(...u) * Math.hypot(...v))) * 180) / Math.PI;
    expect(Math.abs(angle - 154.6)).toBeLessThan(2);
    expect(result.energyHartree).toBeCloseTo(-4.7806745, 4);
  }, 180_000);

  // Br₂ as the app builds it (CIR, 2.26 Å, copied from "Copy as XYZ"): GFN2's
  // quadrupole along the bond is negative — negative ends, a positive belt —
  // where DFT's is positive, the σ-holes at both ends (ωB97X-D3/def2-TZVP,
  // +3.69 e·bohr² in the same convention; NOTES.md, 2026-11-10). The oracle,
  // xtb 6.7.1 on this geometry, prints "full" −4.503, 2.252, 2.252.
  it('reverses Br₂’s quadrupole: no σ-holes, against the oracle', async () => {
    const { propertiesAt } = await import('../src/geometry/gfn2-refine.worker');
    const br2: Molecule = { atoms: [atom('Br', -1.13, 0, 0), atom('Br', 1.13, 0, 0)], bonds: [bond(0, 1)] };
    const p = (await propertiesAt(br2, vendorFile))!;
    const order: Array<[number, number]> = [[0, 0], [0, 1], [1, 1], [0, 2], [1, 2], [2, 2]];
    const toBohr2 = 1 / 0.529177210903 ** 2;
    const total = order.map(([i, j], c) => br2.atoms.reduce((sum, a, n) => {
      const r = [a.x, a.y, a.z];
      const mu = p.atomicDipoles![n];
      const r2 = r[0] ** 2 + r[1] ** 2 + r[2] ** 2;
      const charge = p.charges[n] * (1.5 * r[i] * r[j] - (i === j ? 0.5 * r2 : 0));
      const dipole = 1.5 * (r[i] * mu[j] + r[j] * mu[i]) - (i === j ? r[0] * mu[0] + r[1] * mu[1] + r[2] * mu[2] : 0);
      return sum + charge + dipole + p.atomicQuadrupoles![n][c];
    }, 0) * toBohr2);
    [-4.503, 0, 2.252, 0, 0, 2.252].forEach((oracle, c) => expect(Math.abs(total[c] - oracle)).toBeLessThan(0.02));
  }, 180_000);
});

// A single atom is a point (a bare Li, Xe, Cl⁻): nothing to optimise, and
// The optimiser cannot be built for it — it threw a C++ exception the app once showed
// as "[object Object]" (ISSUES.md). The pipeline skips the optimiser; the
// single point every structure gets still gives the views what they read.
describe('a single atom', () => {
  it('skips the optimiser', async () => {
    const { computeLocalGeometry } = await import('../src/geometry/local-geometry');
    let asked = false;
    const local = await computeLocalGeometry({ atoms: [atom('Li', 0, 0, 0)], bonds: [] }, undefined,
      async () => { asked = true; return null; });
    expect(local?.engine).toBe('atom');
    expect(asked).toBe(false);
  });

  it('is refused by the optimiser in words', async () => {
    await expect(refine({ atoms: [atom('Xe', 0, 0, 0)], bonds: [] })).rejects.toThrow('a single atom has no geometry to optimise');
  });

  it('still gets its single point: charge, spin and orbitals', async () => {
    const { propertiesAt } = await import('../src/geometry/gfn2-refine.worker');
    const lithium = (await propertiesAt({ atoms: [atom('Li', 0, 0, 0)], bonds: [] }, vendorFile))!;
    expect(lithium.multiplicity).toBe(2); // one valence electron
    expect(lithium.charges[0]).toBeCloseTo(0, 3);
    expect(lithium.alpha.energies.length).toBeGreaterThan(0);
    const chloride = (await propertiesAt({ atoms: [{ ...atom('Cl', 0, 0, 0), charge: -1 }], bonds: [] }, vendorFile))!;
    expect(chloride.multiplicity).toBe(1);
    expect(chloride.charges[0]).toBeCloseTo(-1, 3);
  });
});
