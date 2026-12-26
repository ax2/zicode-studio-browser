export async function native(request) {
  const response = await fetch("/__studio/browser", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request),
  });
  if (!response.ok) throw Error("Browser sandbox unavailable");
  const reply = await response.json();
  if (reply.error) throw Error(reply.error);
  return reply.data;
}

// Match the SQLite store's JSON comparison: array order matters, object key order does not.
function sameTabData(left, right) {
  if (left === right) return true;
  if (!left || !right || typeof left !== "object" || typeof right !== "object" ||
      Array.isArray(left) !== Array.isArray(right)) return false;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length &&
    keys.every(key => Object.hasOwn(right, key) && sameTabData(left[key], right[key]));
}

export function memory() {
  let session = { revision: 0, tabs: [], activeTab: null, closedTabs: [] };
  let bookmarks = { revision: 0, folders: [], bookmarks: [] };
  let entries = [], latestId = 0;
  return async ({ kind, request, ...args }) => {
    if (kind === "state") return structuredClone({ profileId: "sandbox", session });
    if (kind === "save") {
      if (args.expectedRevision !== session.revision) throw Error("stale_session");
      const live = new Set(args.tabs.map(tab => tab.id));
      if (live.size !== args.tabs.length) throw Error("invalid_tab");
      if (session.revision > 0 && session.activeTab === args.activeTab && sameTabData(session.tabs, args.tabs)) {
        return structuredClone(session);
      }
      const closed = session.closedTabs.filter(({ tab }) => !live.has(tab.id));
      session.tabs.forEach((tab, index) => {
        if (!live.has(tab.id)) closed.push({ tab, index });
      });
      session = structuredClone({
        revision: session.revision + 1, tabs: args.tabs, activeTab: args.activeTab, closedTabs: closed.slice(-50),
      });
      return structuredClone(session);
    }
    if (kind === "bookmarks") {
      if (request.kind === "save") {
        if (request.expectedRevision !== bookmarks.revision) throw Error("stale_bookmarks");
        bookmarks = structuredClone({ revision: bookmarks.revision + 1, folders: request.folders, bookmarks: request.bookmarks });
      } else if (request.kind !== "list") throw Error("unsupported");
      return structuredClone(bookmarks);
    }
    if (kind === "visit") {
      entries.unshift({ id: ++latestId, url: args.url, title: args.title, visitedAt: new Date().toISOString() });
      return latestId;
    }
    if (kind === "history") {
      if (request.kind === "remove") entries = entries.filter(row => row.id !== request.id);
      else if (request.kind === "clear") entries = entries.filter(row => row.id > request.throughId);
      else if (request.kind !== "list") throw Error("unsupported");
      const { query = "", before, filters } = request;
      const rows = entries.filter(row => {
        const date = new Date(row.visitedAt);
        const day = new Date(+date - date.getTimezoneOffset() * 60000).toISOString().slice(0,10);
        return (!before || row.id < before) && (!filters?.host || new URL(row.url).hostname === filters.host) &&
          (!filters?.from || day >= filters.from) && (!filters?.to || day <= filters.to) &&
          (row.title + " " + row.url).toLowerCase().includes(query.toLowerCase());
      });
      return structuredClone({ entries: rows.slice(0,50), latestId, nextBefore: rows.length > 50 ? rows[49].id : null });
    }
    throw Error("unsupported");
  };
}
