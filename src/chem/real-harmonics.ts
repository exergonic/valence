/**
 * How a shell's functions turn. The 2l + 1 functions of a shell — s; p along
 * x, y, z; the five d; the seven f — go into mixtures of one another when the
 * molecule or its axes are turned, and the mixture is the same for every shell
 * of that l. The Hartree–Fock and ωB97X-D orbitals need it twice: to be written
 * along the molecule's principal axes, and to be named by symmetry.
 *
 * The order is the engine's, m = −l … l: y, z, x; then xy, yz, z², xz, x²−y²;
 * then the seven f. Each function is scaled so that its square averages
 * 1/(2l + 1) over the sphere, whatever its l.
 */
import type { Vec3 } from '../utils/vec3';

/** The functions of one shell in a direction (a unit vector). */
export function realHarmonics(l: number, [x, y, z]: Vec3): number[] {
  if (l === 0) return [1];
  if (l === 1) return [y, z, x];
  const r3 = Math.sqrt(3);
  if (l === 2) return [r3 * x * y, r3 * y * z, (3 * z * z - 1) / 2, r3 * x * z, (r3 / 2) * (x * x - y * y)];
  if (l === 3) {
    const [a, b] = [Math.sqrt(5 / 8), Math.sqrt(3 / 8)];
    return [
      a * y * (3 * x * x - y * y), Math.sqrt(15) * x * y * z, b * y * (5 * z * z - 1),
      (z * (5 * z * z - 3)) / 2,
      b * x * (5 * z * z - 1), (Math.sqrt(15) / 2) * z * (x * x - y * y), a * x * (x * x - 3 * y * y),
    ];
  }
  throw new Error(`no functions of l = ${l} here: def2-SVP stops at f`);
}

/** Directions and weights that average a polynomial of degree 7 or less over
 *  the sphere exactly: four Gauss–Legendre heights, eight points round each.
 *  A product of two f functions is of degree 6. */
const SPHERE: { u: Vec3; weight: number }[] = [
  [0.3399810435848563, 0.6521451548625461], [0.8611363115940526, 0.3478548451374538],
].flatMap(([height, weight]) => [height, -height].flatMap((z) => Array.from({ length: 8 }, (_, k) => {
  const angle = (k + 0.5) * Math.PI / 4;
  const across = Math.sqrt(1 - z * z);
  return { u: [across * Math.cos(angle), across * Math.sin(angle), z] as Vec3, weight: weight / 16 };
})));

/**
 * The shell of angular momentum l carried along by `turn` (a rotation, or one
 * with a reflection): column m holds the turned function m in terms of the
 * unturned ones.
 */
export function turnedShell(l: number, turn: number[][]): number[][] {
  const out = Array.from({ length: 2 * l + 1 }, () => new Array<number>(2 * l + 1).fill(0));
  for (const { u, weight } of SPHERE) {
    // the turned function here is the unturned one where this point came from
    const from = [0, 1, 2].map((c) => turn[0][c] * u[0] + turn[1][c] * u[1] + turn[2][c] * u[2]) as Vec3;
    const here = realHarmonics(l, u);
    const carried = realHarmonics(l, from);
    for (let i = 0; i <= 2 * l; i++) for (let j = 0; j <= 2 * l; j++) out[i][j] += (2 * l + 1) * weight * here[i] * carried[j];
  }
  return out;
}
