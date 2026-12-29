/** A current as it is written wherever the editor shows one: the card of a
 *  circuit, the table, "fed from" and the list before an export. */

/** To one decimal. Over `limit` it never reads as if it fitted: 200.04 A over a
 *  200 A switch is 200.1. */
export function ampsRounded(n: number, limit?: number): number {
  const near = Math.round(n * 10) / 10;
  if (limit === undefined || n <= limit * (1 + 1e-9) || near > limit) return near;
  return Math.ceil(n * 10 - 1e-6) / 10;
}
