import { t } from "../studio-browser-sdk.js";

export function bookmarkUrlKey(bookmark) {
  return new URL(bookmark.url).href;
}

export function bookmarkResults(library, index, filter, term, view) {
  const inView = parent => filter === "*" || (parent ?? "") === filter ||
    Boolean(term && (filter === "" || index.path(parent).some(folder => folder.id === filter)));
  const matches = b => inView(b.folderId) && (!term || `${b.title} ${b.url}`.toLocaleLowerCase().includes(term));
  if (view === "duplicates") {
    // A matching entry brings its whole group into view, including other folders.
    const groups = new Map();
    for (const bookmark of library.bookmarks) {
      const key = bookmarkUrlKey(bookmark);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(bookmark);
    }
    return Array.from(groups.values()).filter(group => group.length > 1 && group.some(matches)).flat();
  }
  const rows = library.folders
    .filter(f => inView(f.parentId) && f.title.toLocaleLowerCase().includes(term))
    .concat(library.bookmarks.filter(matches));
  // Positions are relative to one folder, not a flat search across the library.
  if (filter !== "*" && !term) rows.sort(orderBookmarkRows);
  if (view === "url" || view === "title") {
    const collator = new Intl.Collator(document.documentElement.lang || undefined, { numeric: true });
    rows.sort((a, b) => collator.compare(a[view] ?? "", b[view] ?? ""));
  }
  return rows;
}

// A literal folder name must not look like a path, a built-in location or a sibling number.
export function bookmarkFolderLabel(title) {
  return title === t("Bookmarks root") || title === t("All bookmarks") ||
    /[›/"\\\r\n\t]|^\s|\s$| \[\d+\]$/.test(title) ? JSON.stringify(title) : title;
}

export function createBookmarkFolderIndex(folders) {
  const byId = new Map(folders.map(folder => [folder.id, folder]));
  const paths = new Map();
  const siblings = new Map(), labels = new Map();
  for (const folder of folders) {
    const key = JSON.stringify([folder.parentId, folder.title]);
    if (!siblings.has(key)) siblings.set(key, []);
    siblings.get(key).push(folder);
  }
  for (const group of siblings.values()) {
    const label = bookmarkFolderLabel(group[0].title);
    group.sort(orderBookmarkRows).forEach((folder, index) => {
      labels.set(folder.id, group.length === 1 ? label : label + " [" + (index + 1) + "]");
    });
  }
  const name = folder => labels.get(folder.id);
  return {
    name,
    describe(id) {
      return this.path(id).map(name).join(" / ") || t("Bookmarks root");
    },
    path(id) {
      if (!id) return [];
      if (paths.has(id)) return paths.get(id);
      const path = [], seen = new Set();
      let cursor = id;
      while (cursor) {
        const folder = byId.get(cursor);
        if (!folder || seen.has(cursor)) return [];
        path.push(folder);
        seen.add(cursor);
        cursor = folder.parentId;
      }
      path.reverse();
      paths.set(id, path);
      return path;
    },
  };
}
export function folderOptions(folders, excludedId = null) {
  const index = createBookmarkFolderIndex(folders);
  const collator = new Intl.Collator(undefined, { numeric: true });
  return folders.flatMap(folder => {
    const path = index.path(folder.id);
    if (!path.length || path.some(item => item.id === excludedId)) return [];
    return [{ id: folder.id, title: index.describe(folder.id) }];
  }).sort((a, b) => collator.compare(a.title, b.title));
}
export function orderBookmarkRows(left, right) {
  return (left.position ?? -1) - (right.position ?? -1);
}

export function nextBookmarkPosition(library, parentId) {
  let position = 0;
  for (const folder of library.folders) {
    if (folder.parentId === parentId) position = Math.max(position, (folder.position ?? -1) + 1);
  }
  for (const bookmark of library.bookmarks) {
    if (bookmark.folderId === parentId) position = Math.max(position, (bookmark.position ?? -1) + 1);
  }
  return position;
}

export function removeBookmarkFolder(library, id) {
  const folder = library.folders.find(entry => entry.id === id);
  if (!folder) throw Error("Bookmark folder is unavailable");
  const moved = [
    ...library.folders.filter(entry => entry.parentId === id),
    ...library.bookmarks.filter(entry => entry.folderId === id),
  ].sort(orderBookmarkRows);
  const first = nextBookmarkPosition(library, folder.parentId);
  const positions = new Map(moved.map((entry, index) => [entry.id, first + index]));
  return {
    folders: library.folders.filter(entry => entry.id !== id).map(entry => (
      entry.parentId === id ? { ...entry, parentId: folder.parentId, position: positions.get(entry.id) } : entry
    )),
    bookmarks: library.bookmarks.map(entry => (
      entry.folderId === id ? { ...entry, folderId: folder.parentId, position: positions.get(entry.id) } : entry
    )),
  };
}
