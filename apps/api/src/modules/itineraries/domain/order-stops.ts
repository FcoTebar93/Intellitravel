import { haversineMeters, type GeoPoint } from "./geo.js";

/**
 * Greedy nearest-neighbour ordering. Deterministic: ties keep input order.
 * Without a start point the first item stays first.
 */
export function orderStopsNearestNeighbor<T extends GeoPoint>(
  items: readonly T[],
  start: GeoPoint | null,
): T[] {
  const remaining = [...items];
  const ordered: T[] = [];
  if (remaining.length === 0) {
    return ordered;
  }

  let current: GeoPoint;
  if (start) {
    current = start;
  } else {
    const first = remaining.shift();
    if (first === undefined) {
      return ordered;
    }
    ordered.push(first);
    current = first;
  }

  while (remaining.length > 0) {
    let bestIndex = 0;
    let bestDistance = Number.POSITIVE_INFINITY;
    remaining.forEach((candidate, index) => {
      const distance = haversineMeters(current, candidate);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestIndex = index;
      }
    });
    const [next] = remaining.splice(bestIndex, 1);
    if (next === undefined) {
      break;
    }
    ordered.push(next);
    current = next;
  }

  return ordered;
}

/**
 * Splits an ordered list into `days` contiguous chunks whose sizes differ by
 * at most one. Earlier days receive the remainder.
 */
export function distributeAcrossDays<T>(
  items: readonly T[],
  days: number,
): T[][] {
  const base = Math.floor(items.length / days);
  const remainder = items.length % days;
  const chunks: T[][] = [];
  let offset = 0;
  for (let day = 0; day < days; day += 1) {
    const size = base + (day < remainder ? 1 : 0);
    chunks.push(items.slice(offset, offset + size));
    offset += size;
  }
  return chunks;
}
