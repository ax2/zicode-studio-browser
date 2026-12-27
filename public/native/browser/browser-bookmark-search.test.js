import { fireEvent, getByLabelText, getByRole, waitFor } from "@testing-library/dom";
import { afterEach, expect, it, vi } from "vitest";
import { t } from "../../i18n.js";
import { showBrowserBookmarks } from "./browser-bookmarks.js";

const prototype = HTMLDialogElement.prototype;
const modal = Object.getOwnPropertyDescriptor(prototype, "showModal");
afterEach(() => {
  document.body.replaceChildren();
  if (modal) Object.defineProperty(prototype, "showModal", modal);
  else delete prototype.showModal;
});

const root = "https://guides.example/";
const guide = new URL("设计/指南", root).href;
const manual = new URL("设计/手册", root).href;
const entry = (id, url, folderId = "docs") => ({ id, url, title: "Guide", folderId });

async function open(extra = []) {
  Object.defineProperty(prototype, "showModal", { configurable: true, value() { this.open = true; } });
  const folders = [{ id: "docs", title: "References", parentId: null }];
  const bookmarks = [...extra, entry("guide", guide), entry("manual", manual)];
  const invoke = vi.fn(async (_, { request }) => request.kind === "list"
    ? { revision: 1, folders, bookmarks } : { ...request, revision: 2 });
  const onOpen = vi.fn();
  const dialog = showBrowserBookmarks({ invoke, onOpen, onClose: vi.fn() });
  dialog.close = () => { dialog.open = false; };
  await waitFor(() => expect(dialog.querySelector(".browser-bookmark-url")).not.toBeNull());
  const search = value => fireEvent.input(getByLabelText(dialog, t("Search bookmarks")), { target: { value } });
  const ids = () => Array.from(dialog.querySelectorAll("[data-bookmark-id]"), row => row.dataset.bookmarkId);
  const click = name => getByRole(dialog, "button", { name: t(name) }).click();
  return { dialog, invoke, onOpen, search, ids, click };
}

it("finds paths beyond the first page and opens the exact original URL", async () => {
  const other = Array.from({ length: 54 }, (_, i) => entry(String(i), root + i));
  const { dialog, ids, onOpen, search } = await open(other);
  expect(ids()).not.toContain("guide");
  search("设计");
  expect(ids()).toEqual(["guide", "manual"]);
  const manualButton = getByRole(dialog, "button", { name: `${t("Open bookmark")}: Guide`, description: `${root}设计/手册` });
  expect(manualButton.closest("[data-bookmark-id]").dataset.bookmarkId).toBe("manual");
  search("%e6%8c%87");
  expect(ids()).toEqual(["guide"]);
  search("设计/指南");
  expect(ids()).toEqual(["guide"]);
  const url = dialog.querySelector(".browser-bookmark-url");
  expect(url.textContent).toBe(`${root}设计/指南`);
  expect(url.title).toBe(guide);
  getByRole(dialog, "button", { name: `${t("Open bookmark")}: Guide` }).click();
  await waitFor(() => expect(onOpen).toHaveBeenCalledWith(entry("guide", guide)));
});

it("preserves duplicate identity, path boundaries and the editor value", async () => {
  const { dialog, ids, search } = await open([
    entry("copy", guide, null),
    entry("query", `${root}?next=${guide.slice(root.length)}`),
    entry("separator", root + encodeURIComponent("设计/指南")),
  ]);
  search("设计/指南");
  expect(ids()).toEqual(["copy", "guide"]);
  fireEvent.change(getByLabelText(dialog, t("Bookmark view")), { target: { value: "duplicates" } });
  fireEvent.change(getByLabelText(dialog, t("Show folder")), { target: { value: "docs" } });
  expect(ids()).toEqual(["copy", "guide"]);
  dialog.querySelector('[data-bookmark-id="guide"] .ui-toolbar button:last-child').click();
  await waitFor(() => expect(getByLabelText(dialog, t("Bookmark URL")).value).toBe(guide));
});

it("keeps folder searches, reviews readable paths and moves only the selected original", async () => {
  const { dialog, search, invoke, click } = await open();
  click("Move bookmarks");
  await waitFor(() => expect(dialog.querySelector(".browser-bookmark-move-filters")).not.toBeNull());
  const targets = () => Array.from(dialog.querySelectorAll(".browser-bookmark-url"), el => el.title);
  search("references");
  expect(targets()).toEqual([guide, manual]);
  search("手册");
  expect(targets()).toEqual([manual]);
  getByRole(dialog, "checkbox").click();
  search("指南");
  expect(targets()).toEqual([guide]);
  click("Review move");
  expect(targets()).toEqual([manual]);
  expect(dialog.querySelector(".browser-bookmark-url").textContent).toBe(`${root}设计/手册`);
  click("Confirm move");
  await waitFor(() => expect(invoke).toHaveBeenCalledTimes(2));
  expect(invoke.mock.calls[1][1].request.bookmarks).toMatchObject([entry("guide", guide), entry("manual", manual, null)]);
});
