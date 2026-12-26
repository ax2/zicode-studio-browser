import { expect, it, vi } from "vitest";
import { parseBookmarks } from "./bookmark-import.js";
import { bookmarkHtml } from "./bookmark-export.js";
import { createHost } from "./host.js";

const library = {
  revision: 7,
  folders: [
    { id: "parent-id", title: "Unselected parent", parentId: null, position: 0 },
    { id: "selected-id", title: "示例 & 文档", parentId: "parent-id", position: 0 },
    { id: "empty-id", title: "Empty", parentId: "selected-id", position: 1 },
    { id: "other-id", title: "Other", parentId: "parent-id", position: 1 },
  ],
  bookmarks: [
    { id: "root-id", title: "Root", url: "https://root.example/", folderId: null, position: 1 },
    { id: "last-id", title: "Last", url: "https://last.example/", folderId: "selected-id", position: 2 },
    { id: "first-id", title: 'First <img src="example">', url: "https://docs.example/?a=1&b=2", folderId: "selected-id", position: 0, shortcut: true },
    { id: "other-link", title: "Other link", url: "https://other.example/", folderId: "other-id", position: 0 },
  ],
};
const selected = { kind: "exportFolders", expectedRevision: 7, folderIds: ["empty-id", "selected-id"] };
const all = { kind: "export", expectedRevision: 7 };

it("exports only the selected subtree once, escaping markup and preserving mixed positions", () => {
  const original = structuredClone(library);
  const html = bookmarkHtml(library, selected);
  expect(html).not.toMatch(/Unselected|Other|Root|other\.example|root\.example|<img|shortcut|-id/);
  expect(html).toContain("?a=1&amp;b=2");
  const tree = parseBookmarks(html);
  expect(tree.folders).toMatchObject([
    { title: "示例 & 文档", parentId: null, position: 0 },
    { title: "Empty", parentId: tree.folders[0].id, position: 1 },
  ]);
  expect(tree.bookmarks).toMatchObject([
    { title: library.bookmarks[2].title, url: library.bookmarks[2].url, folderId: tree.folders[0].id, position: 0 },
    { title: "Last", folderId: tree.folders[0].id, position: 2 },
  ]);
  expect(library).toEqual(original);
});

it("round trips the full tree, a single empty folder and root-only bookmarks", () => {
  const tree = parseBookmarks(bookmarkHtml(library, all));
  expect(tree.folders.map(row => row.title)).toEqual(library.folders.map(row => row.title));
  expect(tree.bookmarks.map(row => row.title)).toEqual([library.bookmarks[2].title, "Last", "Other link", "Root"]);
  const empty = parseBookmarks(bookmarkHtml(library, { ...selected, folderIds: ["empty-id"] }));
  expect(empty.folders).toMatchObject([{ title: "Empty", parentId: null }]);
  expect(empty.bookmarks).toHaveLength(0);
  expect(parseBookmarks(bookmarkHtml({ revision: 7, folders: [], bookmarks: [library.bookmarks[0]] }, all))
    .bookmarks[0].title).toBe("Root");
});

it("rereads the host and rejects stale or missing selections before creating a download", async () => {
  const read = vi.fn(async () => library);
  const { invoke } = createHost(read, vi.fn(), vi.fn());
  const write = request => invoke("browser_bookmark_file", { request });
  await expect(write({ ...all, expectedRevision: 6 })).rejects.toThrow("Bookmarks changed");
  for (const folderIds of [[], [null], ["missing"], ["empty-id", "missing"], undefined]) {
    await expect(write({ ...selected, folderIds })).rejects.toThrow("Choose bookmark folders again");
  }
  expect(read).toHaveBeenCalledTimes(6);
  expect(read.mock.calls.every(([req]) => req.kind === "bookmarks" && req.request.kind === "list")).toBe(true);
  const unsafe = { ...library, bookmarks: [{ id: "broken", title: "Bad", folderId: null, url: "data:,demo" }] };
  expect(() => bookmarkHtml(unsafe, all)).toThrow("Invalid bookmark URL");
});
