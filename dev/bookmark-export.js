import { bookmarkUrlError, orderBookmarkRows } from "../public/native/browser/browser-bookmarks-data.js";

function escapeHtml(text) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

export function bookmarkHtml(library, request) {
  if (request.expectedRevision !== library.revision) throw Error("Bookmarks changed; reload before saving");
  const all = request.kind === "export";
  const selected = new Set(Array.isArray(request.folderIds) ? request.folderIds : []);
  const children = new Map([[null, []]]);
  for (const folder of library.folders) children.set(folder.id, []);
  if (!all && (request.kind !== "exportFolders" || !selected.size ||
    [...selected].some(id => !id || !children.has(id)))) {
    throw Error("Choose bookmark folders again");
  }
  for (const folder of library.folders) children.get(folder.parentId).push(folder);
  for (const link of library.bookmarks) children.get(link.folderId).push(link);

  const lines = [
    "<!DOCTYPE NETSCAPE-Bookmark-file-1>",
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    "<TITLE>Bookmarks</TITLE>", "<H1>Bookmarks</H1>", "<DL><p>",
  ];
  // Walk in library order, promoting selected subtrees without leaking ancestors.
  // Each row is visited once, including when both parent and child are selected.
  function visit(parent, included) {
    for (const row of children.get(parent).sort(orderBookmarkRows)) {
      if (children.has(row.id)) {
        const emit = included || selected.has(row.id);
        if (emit) lines.push("<DT><H3>" + escapeHtml(row.title) + "</H3>", "<DL><p>");
        visit(row.id, emit);
        if (emit) lines.push("</DL><p>");
      } else if (included) {
        if (bookmarkUrlError(row.url)) throw Error("Invalid bookmark URL");
        lines.push('<DT><A HREF="' + escapeHtml(row.url) + '">' + escapeHtml(row.title) + "</A>");
      }
    }
  }
  visit(null, all);
  lines.push("</DL><p>", "");
  return lines.join("\n");
}

export async function downloadBookmarks(library, request) {
  const current = await library({ kind: "bookmarks", request: { kind: "list" } });
  const html = bookmarkHtml(current, request);
  const link = document.createElement("a");
  link.download = "bookmarks.html";
  const url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
  try {
    link.href = url;
    link.click();
    return { name: link.download, downloadStarted: true };
  } finally {
    // Give the browser time to acquire the Blob before releasing our reference.
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
}
