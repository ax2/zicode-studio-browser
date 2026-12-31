import { readableAddress } from "./browser-readable-address.js";

// Use the complete loaded search, even when showing only its checked rows.
// These numbers are presentation only. Actions still target the original visit.
export function repeatedVisitPositions(entries) {
  const first = new Map();
  const positions = new Map();
  for (const [index, visit] of entries.entries()) {
    const title = (visit.title || visit.url).trim().replace(/\s+/gu, " ").normalize();
    const key = JSON.stringify([title, readableAddress(visit.url).normalize()]);
    const prior = first.get(key);
    if (prior === undefined) {
      first.set(key, index);
    } else {
      positions.set(entries[prior].id, prior + 1);
      positions.set(visit.id, index + 1);
    }
  }
  return positions;
}
