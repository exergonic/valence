/**
 * The ¹H and ¹³C environments, on 3D structures as the app holds them:
 * PubChem's conformers (parsed as the app parses a fetch) and the app's own
 * GFN2-xTB examples. The answers are a chemist's: the number of signals,
 * and which atoms give each.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Molecule } from '../src/mol-parser';
import { parseMolBlock } from '../src/mol-parser';
import { nmrEnvironments, type NmrEnvironment } from '../src/chem/nmr-environments';
import { exampleGeometry } from './helpers/local-geometry';

const pubchem = (file: string): Molecule => parseMolBlock(readFileSync(new URL(`./references/${file}.sdf`, import.meta.url), 'utf8'));

/** Each environment's size, largest first: what an integration reads. */
const sizes = (environments: NmrEnvironment[]) => environments.map((e) => e.atoms.length).sort((a, b) => b - a);

describe('the ¹H and ¹³C environments', () => {
  it('splits the diastereotopic CH₂ beside a stereocentre, read from the 3D structure', () => {
    for (const file of ['stereo/pc-R-2bromobutane-3d', 'stereo/pc-S-2bromobutane-3d']) {
      const molecule = pubchem(file);
      const found = nmrEnvironments(molecule)!;
      expect(sizes(found.proton)).toEqual([3, 3, 1, 1, 1]);
      expect(sizes(found.carbon)).toEqual([1, 1, 1, 1]);
      // the two single-H environments that share a carbon are its CH₂
      const singles = found.proton.filter((e) => e.atoms.length === 1);
      const carbons = singles.map((e) => e.on[0]);
      expect(carbons.filter((c, k) => carbons.indexOf(c) !== k).length).toBe(1);
    }
  });

  it('gives each environment the atoms it holds, every H and C exactly once', () => {
    const molecule = pubchem('pubchem/hexane');
    const found = nmrEnvironments(molecule)!;
    expect(sizes(found.proton)).toEqual([6, 4, 4]); // CH₃, C2, C3
    expect(sizes(found.carbon)).toEqual([2, 2, 2]);
    const everyH = found.proton.flatMap((e) => e.atoms).sort((a, b) => a - b);
    expect(everyH).toEqual(molecule.atoms.flatMap((a, i) => (a.element === 'H' ? [i] : [])));
    for (const e of found.proton) for (const i of e.atoms) expect(molecule.atoms[i].element).toBe('H');
    for (const e of found.proton) for (const c of e.on) expect(molecule.atoms[c].element).toBe('C');
  });

  it('maps back by position, whatever order the atoms are listed in', () => {
    // OpenChemLib moves hydrogens to the end of its own table: list them first
    const molecule = pubchem('stereo/pc-R-2bromobutane-3d');
    const order = molecule.atoms.map((_, i) => i).reverse();
    const newIndex = new Map(order.map((old, k) => [old, k]));
    const reversed: Molecule = {
      atoms: order.map((old) => molecule.atoms[old]),
      bonds: molecule.bonds.map((b) => ({ ...b, atom1Index: newIndex.get(b.atom1Index)!, atom2Index: newIndex.get(b.atom2Index)! })),
    };
    const before = nmrEnvironments(molecule)!;
    const after = nmrEnvironments(reversed)!;
    const asOld = (e: NmrEnvironment) => e.atoms.map((k) => order[k]).sort((a, b) => a - b).join(',');
    expect(after.proton.map(asOld).sort()).toEqual(before.proton.map((e) => e.atoms.join(',')).sort());
  });

  it('reads the graph, not the frozen conformer', async () => {
    // phenol's O–H breaks its ring's mirror in 3D, but the O–H turns fast:
    // the two ortho H are one signal, and the two meta
    const phenol = nmrEnvironments(await exampleGeometry('Phenol'))!;
    expect(sizes(phenol.proton)).toEqual([2, 2, 1, 1]);
    expect(sizes(phenol.carbon)).toEqual([2, 2, 1, 1]);
    const benzene = nmrEnvironments(await exampleGeometry('Benzene'))!;
    expect(sizes(benzene.proton)).toEqual([6]);
    expect(sizes(benzene.carbon)).toEqual([6]);
    const pyridine = nmrEnvironments(await exampleGeometry('Pyridine'))!;
    expect(sizes(pyridine.proton)).toEqual([2, 2, 1]);
    expect(sizes(pyridine.carbon)).toEqual([2, 2, 1]);
  }, 120_000);
});
