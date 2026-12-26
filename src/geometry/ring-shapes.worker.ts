/** The worker side of ring-shape-search.ts: one share of a round's seeds. */
import * as OCL from 'openchemlib';
import type { Molecule } from '../mol-parser';
import { sampleRingShapes } from './ring-shapes';

// 1.4 MB, from the library's own file
const tables = OCL.Resources.registerFromUrl();

self.onmessage = async (e: MessageEvent<{ id: number; molecule: Molecule; system: number[]; seeds: number[] }>) => {
  const { id, molecule, system, seeds } = e.data;
  try {
    await tables;
    self.postMessage({ id, result: sampleRingShapes(molecule, system, seeds) });
  } catch (error) {
    self.postMessage({ id, error: String(error) }); // the tables could not be fetched
  }
};
