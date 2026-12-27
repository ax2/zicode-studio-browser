import { fireEvent, getByLabelText, getByRole, waitFor } from "@testing-library/dom";
import { afterEach, expect, it, vi } from "vitest";
import { t } from "../../i18n.js";
import { showBrowserBookmarks } from "./browser-bookmarks.js";

const folders = [
  { id: "docs", title: "References", parentId: null },
  { id: "nested", title: "Manuals", parentId: "docs" },
];
const entry = (id, folderId, path, shortcut = true) => ({
  id, folderId, title: "Guide", url: new URL(path, "https://guides.example/").href, shortcut,
});
const guide = entry("guide", "nested", "设计/指南");
const copy = entry("copy", "nested", "设计/指南", false);
const manual = entry("manual", null, "设计/手册");
const prototype = HTMLDialogElement.prototype;
const modal = Object.getOwnPropertyDescriptor(prototype, "showModal");
afterEach(() => {
  document.body.replaceChildren();
  if (modal) Object.defineProperty(prototype, "showModal", modal);
  else delete prototype.showModal;
});

async function open(bookmarks = [copy, guide, manual]) {
  Object.defineProperty(prototype, "showModal", { configurable: true, value() { this.open = true; } });
  const invoke = vi.fn(async (_, { request }) => request.kind === "list"
    ? { revision: 7, folders, bookmarks } : { ...request, revision: 8 });
  const dialog = showBrowserBookmarks({ invoke, onOpen: vi.fn(), onClose: vi.fn() });
  const field = name => getByLabelText(dialog, t(name));
  const row = id => dialog.querySelector(`[data-bookmark-id="${id}"]`);
  const ids = () => [...dialog.querySelectorAll("[data-bookmark-id]")].map(node => node.dataset.bookmarkId);
  const select = (name, value) => fireEvent.change(field(name), { target: { value } });
  const view = value => select("Bookmark view", value);
  const search = value => fireEvent.input(field("Search bookmarks"), { target: { value } });
  const click = name => getByRole(dialog, "button", { name: t(name) }).click();
  await waitFor(() => expect(ids().length).toBeGreaterThan(0));
  return { dialog, invoke, field, row, ids, select, view, search, click };
}

it("identifies only the marked copy and describes its status alongside its URL", async () => {
  const { row, view, ids, invoke } = await open();
  for (const mode of ["original", "title", "url", "duplicates"]) {
    view(mode);
    expect(row("copy").textContent).not.toContain(t("Website shortcut"));
    expect(row("guide").textContent).toContain(t("Website shortcut"));
    for (const button of row("guide").querySelectorAll("button:not(.browser-bookmark-path)")) {
      const description = button.getAttribute("aria-describedby").split(" ")
        .map(id => document.getElementById(id).textContent);
      expect(description).toEqual(expect.arrayContaining([t("Website shortcut"), decodeURI(guide.url)]));
    }
  }
  view("shortcuts");
  expect(ids()).toEqual(["guide", "manual"]);
  expect(invoke).toHaveBeenCalledTimes(1);
});

it("searches nested shortcuts across pages and goes back to the exact entry in its folder", async () => {
  const filler = Array.from({ length: 50 }, (_, i) => entry(String(i), "nested", String(i)));
  const { dialog, row, view, ids, select, search, field, invoke } = await open([...filler, copy, guide, manual]);
  select("Show folder", "docs");
  view("shortcuts");
  expect(ids()).toHaveLength(50);
  expect(dialog.querySelector("[data-folder-id]")).toBeNull();
  select("Bookmark page", "2");
  expect(ids()).toEqual(["guide"]);
  search("手册");
  expect(ids()).toEqual([]);
  expect(dialog.textContent).toContain(t("No website shortcuts in this view"));
  search("指南");
  expect(ids()).toEqual(["guide"]);
  const folder = row("guide").querySelector("button.browser-bookmark-path");
  expect(folder.textContent).toContain("Manuals");
  folder.click();
  expect(field("Show folder").value).toBe("nested");
  expect(field("Bookmark view").value).toBe("original");
  expect(field("Search bookmarks").value).toBe("");
  expect(field("Bookmark page").value).toBe("2");
  expect(ids()).toEqual(["copy", "guide"]);
  expect(document.activeElement).toBe(row("guide").querySelector("button"));
  expect(invoke).toHaveBeenCalledTimes(1);
});

it("keeps a canceled mark and removes only the saved mark when the last page shrinks", async () => {
  const filler = Array.from({ length: 50 }, (_, i) => entry(String(i), "nested", String(i)));
  const { dialog, row, view, ids, select, field, click, invoke } = await open([...filler, copy, guide]);
  view("shortcuts");
  select("Bookmark page", "2");
  const edit = () => row("guide").querySelector(".ui-toolbar button:last-child").click();
  edit();
  await waitFor(() => expect(field("Show in website shortcuts").checked).toBe(true));
  click("Cancel");
  await waitFor(() => expect(dialog.querySelector("form.browser-bookmark-editor")).toBeNull());
  expect(ids()).toEqual(["guide"]);
  expect(invoke).toHaveBeenCalledTimes(1);
  edit();
  await waitFor(() => expect(field("Show in website shortcuts").checked).toBe(true));
  field("Show in website shortcuts").click();
  click("Save");
  await waitFor(() => expect(ids()).toHaveLength(50));
  expect(dialog.querySelector(".browser-bookmark-pages").hidden).toBe(true);
  expect(field("Bookmark view").value).toBe("shortcuts");
  expect(invoke).toHaveBeenCalledTimes(2);
  expect(invoke.mock.calls[1][1].request).toEqual({
    kind: "save", expectedRevision: 7, folders, bookmarks: [...filler, copy, {
      id: guide.id, title: guide.title, url: guide.url, folderId: guide.folderId,
    }],
  });
  view("original");
  select("Bookmark page", "2");
  expect(row("guide").textContent).not.toContain(t("Website shortcut"));
});

it("does not remove the persisted mark or silently retry a rejected update", async () => {
  const { dialog, row, view, field, click, invoke } = await open();
  view("shortcuts");
  row("guide").querySelector(".ui-toolbar button:last-child").click();
  await waitFor(() => expect(field("Show in website shortcuts").checked).toBe(true));
  field("Show in website shortcuts").click();
  invoke.mockRejectedValueOnce(new Error("Revision changed"));
  click("Save");
  await waitFor(() => expect(dialog.textContent).toContain("Revision changed"));
  expect(row("guide").textContent).toContain(t("Website shortcut"));
  expect(field("Show in website shortcuts").checked).toBe(false);
  expect(invoke).toHaveBeenCalledTimes(2);
});
