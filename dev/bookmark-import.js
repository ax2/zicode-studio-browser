import { bookmarkNameError, bookmarkUrlError } from "../public/native/browser/browser-bookmarks-data.js";

// The picker is created only on a user click. No path or file bytes go to the host.
export async function chooseBookmarkFile() {
  const file = await new Promise(resolve => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".html,.htm";
    input.onchange = () => resolve(input.files[0]);
    input.oncancel = () => resolve(null);
    input.click();
  });
  return file ? readBookmarkFile(file) : null;
}

export async function readBookmarkFile(file) {
  if (!/\.html?$/i.test(file.name)) throw Error("Choose a bookmarks HTML file");
  if (file.size > 32 * 1024 * 1024) throw Error("Bookmark file is too large");
  let bytes, html;
  try { bytes = await file.arrayBuffer(); }
  catch { throw Error("Could not read bookmark file"); }
  try { html = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { throw Error("Choose a UTF-8 bookmarks HTML file"); }
  return parseBookmarks(html);
}

// Netscape files use optional closing DT and P tags. Walk only list structure,
// never arbitrary descendants of descriptions, frames or embedded content.
function* entries(list) {
  for (let node = list.firstElementChild; node; node = node.nextElementSibling) {
    if (node.localName === "dt" || node.localName === "p") {
      for (let child = node.firstElementChild; child; child = child.nextElementSibling) yield child;
    } else yield node;
  }
}

export function parseBookmarks(html) {
  // Bound DOM creation even for short, repeated tags in a small file.
  let tags = 0;
  for (const _ of html.matchAll(/</g)) {
    if (++tags > 300000) throw Error("Bookmark file has too many entries");
  }
  // An inert template decodes HTML entities without loading images or scripts.
  // Never attach the input nodes to the page or use a resolved link property.
  const template = document.createElement("template");
  template.innerHTML = html;
  const roots = Array.from(template.content.childNodes).filter(node => node.localName === "dl");
  if (roots.length !== 1) throw Error("Choose a bookmarks HTML file");
  const folders = [], bookmarks = [];
  let skipped = 0;
  function visit(list, parentId, depth) {
    if (depth > 64) throw Error("Bookmark folders are nested too deeply");
    let position = 0, folder = null;
    for (const node of entries(list)) {
      if (node.localName === "h3") {
        if (folders.length >= 999) throw Error("Bookmark file has too many entries");
        const title = node.textContent.trim();
        if (bookmarkNameError(title, true)) throw Error("Invalid bookmark folder name");
        folder = crypto.randomUUID();
        folders.push({ id: folder, parentId, title, position: position++ });
      } else if (node.localName === "dl") {
        if (!folder) throw Error("Invalid bookmark file");
        visit(node, folder, depth + 1);
        folder = null;
      } else if (node.localName === "a") {
        folder = null;
        if (bookmarks.length + skipped >= 50000) throw Error("Bookmark file has too many links");
        const url = node.getAttribute("href")?.trim() ?? "";
        if (bookmarkUrlError(url)) { skipped++; continue; }
        const title = node.textContent.trim() || url;
        if (bookmarkNameError(title, false)) throw Error("Bookmark title is too long");
        bookmarks.push({ id: crypto.randomUUID(), folderId: parentId, title, url, position: position++ });
      }
    }
  }
  visit(roots[0], null, 0);
  if (!folders.length && !bookmarks.length) throw Error("No bookmarks found in this file");
  return { folders, bookmarks, skipped };
}
