import { readableAddress } from "../public/native/browser/browser-readable-address.js";

// Align the in-memory sandbox with the history store's SQLite LIKE query.
// Only ASCII letters fold by default. The two columns are separate matches.
function fold(value) {
  return value.replace(/[A-Z]/g, letter => letter.toLowerCase());
}

function matches(row, term, searchPaths) {
  if (!term || fold(row.title).includes(term) || fold(row.url).includes(term)) return true;
  return searchPaths && row.url.includes("%") && fold(readableAddress(row.url)).includes(term);
}

function localDay(visitedAt) {
  const date = new Date(visitedAt);
  return new Date(+date - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export function createVisitHistory() {
  let entries = [], sequence = 0;
  function record({ url, title }) {
    const id = ++sequence;
    entries.unshift({ id, url, title, visitedAt: new Date().toISOString() });
    return id;
  }
  function list({ query = "", filters, before } = {}) {
    const term = fold(query);
    const searchPaths = /\P{ASCII}/u.test(term);
    const host = filters?.host && fold(filters.host);
    const rows = [];
    for (const row of entries) {
      if (before != null && row.id >= before) continue;
      if (!matches(row, term, searchPaths)) continue;
      if (host && new URL(row.url).hostname !== host) continue;
      if (filters?.from || filters?.to) {
        const day = localDay(row.visitedAt);
        if ((filters.from && day < filters.from) || (filters.to && day > filters.to)) continue;
      }
      rows.push(row);
      if (rows.length === 51) break;
    }
    const latestId = entries[0]?.id ?? 0;
    const nextBefore = rows.length > 50 ? rows[49].id : null;
    return structuredClone({ entries: rows.slice(0, 50), latestId, nextBefore });
  }
  function request(change) {
    switch (change.kind) {
      case "list": return list(change);
      case "remove":
        if (!Number.isSafeInteger(change.id) || change.id <= 0) throw Error("Invalid history entry");
        entries = entries.filter(row => row.id !== change.id);
        break;
      case "removeSelected": {
        const { ids } = change;
        if (!Array.isArray(ids) || !ids.length || ids.some(id => !Number.isSafeInteger(id) || id <= 0)) {
          throw Error("Invalid history selection");
        }
        const selected = new Set(ids);
        if (selected.size !== ids.length) throw Error("Invalid history selection");
        const remaining = entries.filter(row => !selected.has(row.id));
        if (entries.length - remaining.length !== ids.length) {
          throw Error("Selected visits changed. Cancel and refresh history.");
        }
        entries = remaining;
        break;
      }
      case "clear":
        if (!Number.isSafeInteger(change.throughId) || change.throughId < 0) throw Error("Invalid history boundary");
        entries = entries.filter(row => row.id > change.throughId);
        break;
      default: throw Error("unsupported");
    }
    return list();
  }
  return { record, request };
}
