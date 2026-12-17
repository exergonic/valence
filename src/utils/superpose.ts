/**
 * The rotation that lays one set of points on another: the best least-squares
 * fit of `points` onto `targets`, both about their own origins, by Horn's
 * quaternion. A proper rotation always, never a reflection. `score` is the
 * overlap Σ target · (R point) it reaches, for comparing fits of the same
 * points.
 */
import { jacobiSymmetric } from './eigen';
import type { Vec3 } from './vec3';

export function bestRotation(points: Vec3[], targets: Vec3[], weights?: number[]): { rows: [Vec3, Vec3, Vec3]; score: number } {
  const s = [0, 1, 2].map((i) => [0, 1, 2].map((j) =>
    points.reduce((sum, p, k) => sum + (weights?.[k] ?? 1) * p[i] * targets[k][j], 0)));
  const { values, vectors } = jacobiSymmetric([
    [s[0][0] + s[1][1] + s[2][2], s[1][2] - s[2][1], s[2][0] - s[0][2], s[0][1] - s[1][0]],
    [s[1][2] - s[2][1], s[0][0] - s[1][1] - s[2][2], s[0][1] + s[1][0], s[2][0] + s[0][2]],
    [s[2][0] - s[0][2], s[0][1] + s[1][0], s[1][1] - s[0][0] - s[2][2], s[1][2] + s[2][1]],
    [s[0][1] - s[1][0], s[2][0] + s[0][2], s[1][2] + s[2][1], s[2][2] - s[0][0] - s[1][1]],
  ]); // ascending: the last is the best
  const [w, x, y, z] = vectors.map((row) => row[3]);
  return {
    rows: [
      [w * w + x * x - y * y - z * z, 2 * (x * y - w * z), 2 * (x * z + w * y)],
      [2 * (x * y + w * z), w * w - x * x + y * y - z * z, 2 * (y * z - w * x)],
      [2 * (x * z - w * y), 2 * (y * z + w * x), w * w - x * x - y * y + z * z],
    ],
    score: values[3],
  };
}
