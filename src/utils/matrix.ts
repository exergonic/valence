/** Small dense matrices as arrays of rows. */

/** A B. */
export function multiply(A: number[][], B: number[][]): number[][] {
  const n = A.length;
  const m = B[0].length;
  const C = Array.from({ length: n }, () => new Array<number>(m).fill(0));
  for (let i = 0; i < n; i++) {
    const row = A[i];
    for (let k = 0; k < row.length; k++) {
      const a = row[k];
      if (a === 0) continue;
      const Bk = B[k];
      for (let j = 0; j < m; j++) C[i][j] += a * Bk[j];
    }
  }
  return C;
}

/** A v. */
export function multiplyVector(A: number[][], v: number[]): number[] {
  return A.map((row) => row.reduce((s, a, k) => s + a * v[k], 0));
}

/** uᵀ M v. */
export function quadratic(M: number[][], u: number[], v: number[]): number {
  let sum = 0;
  for (let i = 0; i < u.length; i++) {
    if (u[i] === 0) continue;
    const row = M[i];
    let inner = 0;
    for (let j = 0; j < v.length; j++) inner += row[j] * v[j];
    sum += u[i] * inner;
  }
  return sum;
}
