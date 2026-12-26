/**
 * Every stereocentre a sketch draws is in the start the embedder builds from
 * it. The reader is OpenChemLib on both sides, so neither the drawing nor the
 * structure is judged by the code that honours the wedges
 * (geometry/stereo-wedge.ts): its R and S of the flat drawing against its R and
 * S of the 3D start, atom by atom.
 *
 * Until 2026-12-26 a centre with no hydrogen or other lone atom on it kept
 * whatever the embedder gave it: right or wrong by luck, and nothing said so.
 */
import * as OCL from 'openchemlib';
import { describe, expect, it } from 'vitest';
import { parseMolBlock } from '../src/mol-parser';
import { stereodescriptors } from '../src/chem/stereodescriptors';
import { isMoleculeDrawn } from '../src/geometry/bond-integrity';
import { honourWedges } from '../src/geometry/embed';
import { startOf } from './helpers/local-geometry';
import * as SKETCHES from './references/sketches';

/** The drawing's stereocentres as "C9S", by OpenChemLib. */
function drawn(molfile: string): string[] {
  const molecule = OCL.Molecule.fromMolfile(molfile);
  molecule.ensureHelperArrays(OCL.Molecule.cHelperCIP);
  return Array.from({ length: molecule.getAllAtoms() }, (_, i) => i).flatMap((i) => {
    const parity = molecule.getAtomCIPParity(i);
    return parity === 1 || parity === 2 ? [`${molecule.getAtomLabel(i)}${i + 1}${parity === 1 ? 'R' : 'S'}`] : [];
  });
}

function built(molfile: string): { centres: string[]; warnings: string[] } {
  const { sketch, separated } = startOf(parseMolBlock(molfile));
  const { molecule, warnings } = honourWedges(sketch, separated);
  expect(isMoleculeDrawn(molecule)).toBe(true);
  const centres = (stereodescriptors(molecule)?.centres ?? []).map((c) => `${molecule.atoms[c.atom].element}${c.atom + 1}${c.descriptor}`);
  return { centres, warnings };
}

/** A molecule from its SMILES, drawn with its wedges by OpenChemLib. */
function drawingOf(smiles: string): string {
  const molecule = OCL.Molecule.fromSmiles(smiles);
  molecule.inventCoordinates();
  return molecule.toMolfile();
}

/** Molecules the embedder built with a centre inverted, and two of the hardest
 *  ring systems it had right. Isomeric SMILES as PubChem gives them. */
const MOLECULES: [string, number, string][] = [
  ['linalool, a tertiary alcohol', 1, 'CC(=CCC[C@](C)(C=C)O)C'],
  ['citramalic acid', 1, 'C[C@](CC(=O)O)(C(=O)O)O'],
  ['fructose, its anomeric carbon', 4, 'OC[C@@]1(O)OC[C@@H](O)[C@@H](O)[C@@H]1O'],
  ['biotin, a ring fusion', 3, 'C1[C@H]2[C@@H]([C@@H](S1)CCCCC(=O)O)NC(=O)N2'],
  ['cholesterol', 8, 'C[C@H](CCCC(C)C)[C@H]1CC[C@@H]2[C@@]1(CC[C@H]3[C@H]2CC=C4[C@@]3(CC[C@@H](C4)O)C)C'],
  ['cortisol', 7, 'C[C@]12CCC(=O)C=C1CC[C@@H]3[C@@H]2[C@H](C[C@]4([C@H]3CC[C@@]4(C(=O)CO)O)C)O'],
  ['tetracycline', 5, 'C[C@]1(c2cccc(c2C(=O)C3=C([C@]4([C@@H](C[C@@H]31)[C@@H](C(=C(C4=O)C(=O)N)O)N(C)C)O)O)O)O'],
  ['raffinose, three rings', 14, 'C([C@@H]1[C@@H]([C@@H]([C@H]([C@H](O1)OC[C@@H]2[C@H]([C@@H]([C@H]([C@H](O2)O[C@]3([C@H]([C@@H]([C@H](O3)CO)O)O)CO)O)O)O)O)O)O)O'],
  ['strychnine', 6, 'C1CN2CC3=CCO[C@H]4CC(=O)N5[C@H]6[C@H]4[C@H]3C[C@H]2[C@@]61C7=CC=CC=C75'],
  ['morphine', 5, 'CN1CC[C@]23[C@@H]4[C@H]1CC5=C2C(=C(C=C5)O)O[C@H]3[C@H](C=C4)O'],
  ['galantamine, a quaternary carbon in three rings', 3, 'CN1CC[C@@]23C=C[C@@H](C[C@@H]2OC4=C(C=CC(=C34)C1)OC)O'],
  ['ginkgolide B, six rings', 11, 'C[C@@H]1C(=O)O[C@@H]2[C@]1([C@@]34C(=O)O[C@H]5[C@]3([C@H]2O)[C@@]6([C@H](C5)C(C)(C)C)[C@H](C(=O)O[C@H]6O4)O)O'],
  ['thebaine', 3, 'CN1CC[C@]23[C@@H]4C(=CC=C2[C@H]1CC5=C3C(=C(C=C5)OC)O4)OC'],
  ['quinine', 4, 'COC1=CC2=C(C=CN=C2C=C1)[C@H]([C@@H]3C[C@@H]4CCN3C[C@@H]4C=C)O'],
];

describe('a drawn stereocentre is built as drawn', () => {
  it.each(MOLECULES)('%s: %i', (_, count, smiles) => {
    const molfile = drawingOf(smiles);
    const wanted = drawn(molfile);
    expect(wanted).toHaveLength(count);
    const { centres, warnings } = built(molfile);
    expect(centres).toEqual(expect.arrayContaining(wanted));
    expect(warnings).toEqual([]);
  });

  it.each(Object.entries(SKETCHES).filter(([, mol]) => drawn(mol).length > 0))('the sketch %s', (_, mol) => {
    expect(built(mol).centres).toEqual(expect.arrayContaining(drawn(mol)));
  });

  // Read by RDKit in vitamin D₃'s result (2026-12-26): a C=C between two rings,
  // reached from its far end, came out E or Z by chance.
  it.each([
    ['vitamin D₃', 'C[C@H](CCCC(C)C)[C@H]1CC[C@@H]2[C@@]1(CCC/C2=C\\C=C/3\\C[C@H](CCC3=C)O)C'],
    ['its trans isomer', 'C[C@H](CCCC(C)C)[C@H]1CC[C@@H]2[C@@]1(CCC/C2=C\\C=C\\3/C[C@H](CCC3=C)O)C'],
    ['two decalins through a diene, Z', 'C1CC[C@H]2[C@@H](C1)CCC/C2=C/C=C3\\CCC[C@H]4CCCC[C@H]34'],
    ['two decalins through a diene, E', 'C1CC[C@H]2[C@@H](C1)CCC/C2=C/C=C3/CCC[C@H]4CCCC[C@H]34'],
  ])('a drawn double bond between rings: %s', (_, smiles) => {
    const molfile = drawingOf(smiles);
    const drawing = OCL.Molecule.fromMolfile(molfile);
    drawing.ensureHelperArrays(OCL.Molecule.cHelperCIP);
    const wanted = Array.from({ length: drawing.getAllBonds() }, (_, b) => b).flatMap((b) => {
      const parity = drawing.getBondCIPParity(b);
      const [i, j] = [drawing.getBondAtom(0, b), drawing.getBondAtom(1, b)].sort((x, y) => x - y);
      return parity === 1 || parity === 2 ? [`${i}=${j}${parity === 1 ? 'E' : 'Z'}`] : [];
    });
    expect(wanted).toHaveLength(2);
    const { sketch, separated } = startOf(parseMolBlock(molfile));
    const { molecule } = honourWedges(sketch, separated);
    const bonds = (stereodescriptors(molecule)?.bonds ?? []).map((b) => `${b.atoms[0]}=${b.atoms[1]}${b.descriptor}`);
    expect(bonds).toEqual(expect.arrayContaining(wanted));
  });

  // two rings and nothing else on the carbon: one ring is turned over
  it.each([
    ['1,6-dioxaspiro[4.5]decane', 'C1CC[C@]2(O1)CCCCO2', 'C1CC[C@@]2(O1)CCCCO2'],
    ['griseofulvin', 'C[C@@H]1CC(=O)C=C([C@]12C(=O)C3=C(O2)C(=C(C=C3OC)OC)Cl)OC', 'C[C@@H]1CC(=O)C=C([C@@]12C(=O)C3=C(O2)C(=C(C=C3OC)OC)Cl)OC'],
  ])('a spiro carbon, either way: %s', (_, one, other) => {
    const names = [one, other].map((smiles) => {
      const molfile = drawingOf(smiles);
      const { centres, warnings } = built(molfile);
      expect(centres).toEqual(expect.arrayContaining(drawn(molfile)));
      expect(warnings).toEqual([]);
      return drawn(molfile).join(' ');
    });
    expect(names[0]).not.toBe(names[1]);
  });
});
