/**
 * R/S and E/Z, read from 3D structures as the app holds them: PubChem's
 * conformers, and sketches drawn from SMILES by OpenChemLib and built by the
 * app's own local pipeline — the descriptor must be the geometry's, so a
 * double bond turned by hand changes its name.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as OCL from 'openchemlib';
import type { Molecule } from '../src/mol-parser';
import { parseMolBlock } from '../src/mol-parser';
import { stereodescriptors } from '../src/chem/stereodescriptors';
import { torsionAbout, turnTorsion } from '../src/geometry/torsion';
import { localGeometry } from './helpers/local-geometry';

const pubchem = (file: string): Molecule => parseMolBlock(readFileSync(new URL(`./references/stereo/${file}.sdf`, import.meta.url), 'utf8'));

/** A sketch from SMILES (OpenChemLib's 2D layout, wedges and all), built in 3D
 *  as the app builds one locally. */
async function built(smiles: string): Promise<Molecule> {
  const sketch = parseMolBlock(OCL.Molecule.fromSmiles(smiles).toMolfile());
  const local = await localGeometry(sketch);
  if (!local) throw new Error(`no geometry for ${smiles}`);
  return local.molecule;
}

const names = (molecule: Molecule) => {
  const found = stereodescriptors(molecule)!;
  return {
    centres: found.centres.map((c) => `${molecule.atoms[c.atom].element}:${c.descriptor}`),
    bonds: found.bonds.map((b) => b.descriptor),
  };
};

describe('the stereodescriptors', () => {
  it('names a stereocentre R or S from the 3D structure', () => {
    expect(names(pubchem('pc-R-2bromobutane-3d'))).toEqual({ centres: ['C:R'], bonds: [] });
    expect(names(pubchem('pc-S-2bromobutane-3d'))).toEqual({ centres: ['C:S'], bonds: [] });
    expect(names(pubchem('pc-L-alanine-3d'))).toEqual({ centres: ['C:S'], bonds: [] });
  });

  it('names a double bond E or Z, and renames it when it is turned', async () => {
    // (Z) is reached by turning, not drawn: OpenChemLib's own 2D layout of
    // C/C=C\C is a trans zigzag with the bond marked "either" (NOTES.md,
    // 2026-12-09), so it cannot stand for a cis sketch
    const trans = await built('C/C=C/C');
    expect(names(trans)).toEqual({ centres: [], bonds: ['E'] });
    // the C=C turned by hand to a 0° dihedral: the geometry is the cis one now
    const doubleBond = trans.bonds.findIndex((b) => b.order === 2);
    const about = torsionAbout(trans, doubleBond);
    if (!('torsion' in about)) throw new Error(about.refusal);
    const turned = turnTorsion(trans, about.torsion, 0);
    expect(names(turned)).toEqual({ centres: [], bonds: ['Z'] });
    // and its pick survives the turn: the key is the graph's, not the stereo's
    expect(stereodescriptors(turned)!.bonds[0].key).toBe(stereodescriptors(trans)!.bonds[0].key);
  }, 120_000);

  it('keeps two centres equivalent by symmetry apart', async () => {
    // (R,R)-tartaric acid: two centres with one graph code, each its own pick
    const tartaric = await built('O=C(O)[C@H](O)[C@@H](O)C(=O)O');
    const found = stereodescriptors(tartaric)!;
    expect(found.centres.map((c) => c.descriptor)).toEqual(['R', 'R']);
    expect(new Set(found.centres.map((c) => c.key)).size).toBe(2);
  }, 120_000);

  it('finds nothing in a molecule without stereochemistry', () => {
    const hexane = parseMolBlock(readFileSync(new URL('./references/pubchem/hexane.sdf', import.meta.url), 'utf8'));
    expect(names(hexane)).toEqual({ centres: [], bonds: [] });
  });
});
