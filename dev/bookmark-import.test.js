import { expect, it, vi } from "vitest";
import { createHost } from "./host.js";
import { memory } from "./library.js";
import { parseBookmarks, readBookmarkFile } from "./bookmark-import.js";

const html = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
  <DT><H3>资料 &amp; 示例</H3>
  <DL><p>
    <DT><A HREF="https://DOCS.example:443/?x=1&amp;y=2" ICON="ignored">A &lt; B</A>
    <DT><H3>空目录</H3>
    <DL><p></DL><p>
    <DT><A HREF="https://reading.example/">阅读</A>
  </DL><p>
  <DT><A HREF="https://studio.example/">Studio</A>
</DL><p>`;

it("reads UTF-8 Netscape HTML in mixed order using fresh local IDs", async () => {
  const file = { name: "bookmarks.HTM", size: html.length, arrayBuffer: async () => new TextEncoder().encode(html) };
  const { folders, bookmarks, skipped } = await readBookmarkFile(file);
  expect(skipped).toBe(0);
  expect(folders).toMatchObject([
    { title: "资料 & 示例", parentId: null, position: 0 },
    { title: "空目录", parentId: folders[0].id, position: 1 },
  ]);
  expect(bookmarks).toMatchObject([
    { title: "A < B", url: "https://DOCS.example:443/?x=1&y=2", folderId: folders[0].id, position: 0 },
    { title: "阅读", folderId: folders[0].id, position: 2 },
    { title: "Studio", folderId: null, position: 1 },
  ]);
  expect(folders[0].id).not.toBe(parseBookmarks(html).folders[0].id);
  expect(JSON.stringify(bookmarks)).not.toContain("ignored");
});

it("does not resolve against a base URL or use embedded content, credentials or non-web links", () => {
  const result = parseBookmarks(`<base href="https://docs.example/"><dl>
    <dt><a href="relative">Relative</a>
    <dt><a href="https://demo@docs.example/">User</a>
    <dt><a href="data:,demo">Data</a>
    <dt><a href="file:///demo">File</a>
    <dt><a>Missing URL</a>
    <dt><a href="https://docs.example/"><img src="https://images.example/"></a>
    <dd><a href="https://outside.example/">Description</a>
  </dl>`);
  expect(result.skipped).toBe(5);
  expect(result.bookmarks).toHaveLength(1);
  expect(result.bookmarks[0].title).toBe("https://docs.example/");
  expect(document.querySelector("base, img, dl")).toBeNull();
});

it("rejects oversized files before reading, invalid encoding, invalid trees and excessive nesting", async () => {
  const file = { name: "test.html", size: 32 * 1024 * 1024 + 1, arrayBuffer: vi.fn() };
  await expect(readBookmarkFile(file)).rejects.toThrow("too large");
  await expect(readBookmarkFile({ ...file, name: "test.txt" })).rejects.toThrow("HTML");
  expect(file.arrayBuffer).not.toHaveBeenCalled();
  await expect(readBookmarkFile({ ...file, size: 1, arrayBuffer: async () => Uint8Array.of(255) })).rejects.toThrow("UTF-8");
  expect(() => parseBookmarks("<h1>Other document</h1>")).toThrow("HTML");
  expect(() => parseBookmarks("<dl><dt><dl></dl></dl>")).toThrow("Invalid");
  expect(() => parseBookmarks("<dl><dt><h3> </h3></dl>")).toThrow("folder name");
  expect(() => parseBookmarks("<dl>" + "<dt><h3>x</h3><dl>".repeat(65))).toThrow("nested");
  expect(() => parseBookmarks("<dl>" + "<dt><h3>x</h3>".repeat(1000))).toThrow("entries");
});

it("cancels the picker or reads a single file without calling the library", async () => {
  const library = vi.fn();
  const { invoke } = createHost(library, vi.fn(), vi.fn());
  const choose = () => invoke("browser_bookmark_file", { request: { kind: "import" } });
  const click = vi.spyOn(HTMLInputElement.prototype, "click");
  try {
    click.mockImplementationOnce(function () { this.dispatchEvent(new Event("cancel")); });
    expect(await choose()).toBeNull();
    click.mockImplementationOnce(function () {
      Object.defineProperty(this, "files", { value: [
        { name: "bookmarks.html", size: html.length, arrayBuffer: async () => new TextEncoder().encode(html) },
      ] });
      this.dispatchEvent(new Event("change"));
    });
    expect((await choose()).bookmarks).toHaveLength(3);
    expect(library).not.toHaveBeenCalled();
  } finally { click.mockRestore(); }
});

it("leaves the sandbox intact when a combined library exceeds the write limits", async () => {
  const { invoke } = createHost(memory(), vi.fn(), vi.fn());
  const save = (folders, bookmarks) => invoke("browser_bookmarks", {
    request: { kind: "save", expectedRevision: 0, folders, bookmarks },
  });
  await expect(save(Array(1001).fill({}), [])).rejects.toThrow("Too many bookmark folders");
  await expect(save([], Array(1100).fill({ title: "书".repeat(1300) }))).rejects.toThrow("storage limit");
  expect((await save([], [])).revision).toBe(1);
});
