/**
 * Esters, acids and amides with one group on their nitrogen start Z, the group
 * on the side of the C=O, however they were drawn (place3d.ts, zAcylBond).
 * Decided with the user 2026-12-26: penicillin V, imatinib and baccatin III had
 * been built E from drawings that laid them so.
 */
import * as OCL from 'openchemlib';
import { describe, expect, it } from 'vitest';
import { parseMolBlock, type Molecule } from '../src/mol-parser';
import { isMoleculeDrawn } from '../src/geometry/bond-integrity';
import { dihedralAngle, type Vec3 } from '../src/utils/vec3';
import { localGeometry, onCpuClock, startOf } from './helpers/local-geometry';

function drawing(smiles: string): Molecule {
  const molecule = OCL.Molecule.fromSmiles(smiles);
  molecule.inventCoordinates();
  return parseMolBlock(molecule.toMolfile());
}

/** Every O=C–X–R torsion about an acyclic ester, acid or amide bond, degrees
 *  from 0 (Z) to 180 (E); an amide's R is its nitrogen's heavy group. */
function acylTorsions({ atoms, bonds }: Molecule): number[] {
  const at = (i: number): Vec3 => [atoms[i].x, atoms[i].y, atoms[i].z];
  const next = (i: number) => bonds.flatMap((b) => (b.atom1Index === i ? [b.atom2Index] : b.atom2Index === i ? [b.atom1Index] : []));
  const inRing = (i: number, j: number) => {
    const seen = new Set([i]);
    const queue = next(i).filter((k) => k !== j);
    for (const k of queue) { if (k === j) return true; if (seen.has(k)) continue; seen.add(k); queue.push(...next(k)); }
    return false;
  };
  return bonds.filter((b) => b.order === 2).flatMap((b) => [[b.atom1Index, b.atom2Index], [b.atom2Index, b.atom1Index]])
    .filter(([c, o]) => atoms[c].element === 'C' && atoms[o].element === 'O')
    .flatMap(([c, o]) => next(c).filter((x) => x !== o && ['O', 'N'].includes(atoms[x].element) && !inRing(c, x)).flatMap((x) => {
      const groups = next(x).filter((r) => r !== c && (atoms[x].element === 'O' || atoms[r].element !== 'H'));
      return groups.length === 1 ? [Math.abs(dihedralAngle(at(o), at(c), at(x), at(groups[0]))) * 180 / Math.PI] : [];
    }));
}

describe('a start has its esters, acids and amides Z', () => {
  it.each([
    ['methyl acetate', 'CC(=O)OC', 1],
    ['the same, written from the other end', 'COC(C)=O', 1],
    ['acetic acid', 'CC(=O)O', 1],
    ['N-methylacetamide', 'CC(=O)NC', 1],
    ['phenyl benzoate', 'O=C(Oc1ccccc1)c1ccccc1', 1],
    ['N,N-dimethylacetamide: a methyl on either side, nothing to choose', 'CC(=O)N(C)C', 0],
    ['aspirin', 'CC(=O)Oc1ccccc1C(=O)O', 2],
    ['a dipeptide', 'CC(=O)N[C@@H](C)C(=O)NC', 2],
    ['penicillin V', 'CC1([C@@H](N2[C@H](S1)[C@@H](C2=O)NC(=O)COC3=CC=CC=C3)C(=O)O)C', 2],
    ['imatinib', 'CC1=C(C=C(C=C1)NC(=O)C2=CC=C(C=C2)CN3CCN(CC3)C)NC4=NC=CC(=N4)C5=CN=CC=C5', 1],
    ['baccatin III', 'CC1=C2[C@H](C(=O)[C@@]3([C@H](C[C@@H]4[C@]([C@H]3[C@@H]([C@@](C2(C)C)(C[C@@H]1O)O)OC(=O)C5=CC=CC=C5)(CO4)OC(=O)C)O)C)OC(=O)C', 3],
  ])('%s', (_, smiles, count) => {
    const { separated } = startOf(drawing(smiles));
    const torsions = acylTorsions(separated);
    expect(torsions).toHaveLength(count);
    for (const torsion of torsions) expect(torsion).toBeLessThan(30);
    expect(isMoleculeDrawn(separated)).toBe(true);
  });

  it('a lactone in a small ring is E, as its ring makes it: not touched', () => {
    expect(acylTorsions(startOf(drawing('O=C1CCCO1')).separated)).toEqual([]);
  });
});

it('GFN2-xTB keeps methyl acetate Z', async () => {
  const local = (await onCpuClock(() => localGeometry(drawing('COC(C)=O'))))!;
  expect(local.gfn2!.converged).toBe(true);
  expect(acylTorsions(local.molecule)[0]).toBeLessThan(5);
}, 60_000);
