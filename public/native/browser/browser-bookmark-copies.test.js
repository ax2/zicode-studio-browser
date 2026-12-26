import { fireEvent, getByRole, waitFor } from "@testing-library/dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { t } from "../../i18n.js";
import { showBrowserBookmarks } from "./browser-bookmarks.js";

const prototype = HTMLDialogElement.prototype;
const methods = ["showModal", "close"].map(name => [name, Object.getOwnPropertyDescriptor(prototype, name)]);
beforeEach(() => {
  Object.defineProperty(prototype, "showModal", { configurable: true, value() { this.open = true; } });
  Object.defineProperty(prototype, "close", { configurable: true, value() { this.open = false; this.dispatchEvent(new Event("close")); } });
});
afterEach(() => {
  document.body.replaceChildren();
  for (const [name, original] of methods) {
    if (original) Object.defineProperty(prototype, name, original);
    else delete prototype[name];
  }
});

const url = "https://guides.example/notes?page=1#read";
const original = url.replace("guides.example", "GUIDES.example:443");
const first = { id: "first", title: "One", url, folderId: "a", shortcut: true };
const second = { id: "second", title: "<b>Two</b>", url: original, folderId: "b" };
const unrelated = [
  url + "2", url.replace("1", "2"), url.replace("notes", "Notes"), url.replace(".example", ".example:444"),
].map((address, i) => ({ id: "other" + i, title: "Other", url: address, folderId: null }));
const folders = ["a", "b"].map((id, position) => ({ id, parentId: null, title: "Docs", position }));

async function open(bookmarks = [first, second, ...unrelated], options = {}) {
  const invoke = vi.fn(async (_, { request }) => request.kind === "list"
    ? { revision: 8, bookmarks, folders } : { ...request, revision: 9 });
  const onClose = vi.fn();
  const dialog = showBrowserBookmarks({ invoke, current: { url, title: "New" }, editCurrent: true, onClose, ...options });
  const ready = () => waitFor(() => expect(dialog.querySelector("fieldset").disabled).toBe(false));
  const choices = () => [...dialog.querySelectorAll(".browser-bookmark-copy")];
  const click = name => getByRole(dialog, "button", { name: t(name) }).click();
  const title = () => getByRole(dialog, "textbox", { name: t("Bookmark name") });
  await ready();
  return { dialog, choices, click, title, invoke, onClose, ready };
}

it("asks which copy before editing, preserving the selected ID, original URL and the other shortcut", async () => {
  const h = await open();
  const choices = h.choices();
  expect(choices).toHaveLength(2);
  expect(h.dialog.querySelector("form")).toBeNull();
  expect(choices[0].textContent).toContain("Docs [1]");
  expect(choices[0].textContent).toContain(t("Website shortcut"));
  expect(choices[1].textContent).toContain("Docs [2]");
  expect(choices[1].textContent).toContain(second.title);
  expect(choices[1].textContent).toContain(original);
  expect(choices[1].querySelector("b")).toBeNull();
  expect(h.invoke).toHaveBeenCalledOnce();
  choices[1].click();
  await h.ready();
  expect(h.title().value).toBe(second.title);
  expect(document.activeElement).toBe(h.title());
  expect(h.dialog.querySelector('input[type="url"]').value).toBe(original);
  expect(h.dialog.querySelector('input[type="checkbox"]').checked).toBe(false);
  fireEvent.input(h.title(), { target: { value: "Revised" } });
  h.click("Save");
  await h.ready();
  expect(h.invoke.mock.calls[1][1].request).toMatchObject({
    kind: "save", expectedRevision: 8, folders, bookmarks: [first, { ...second, title: "Revised" }, ...unrelated],
  });
});

it("cancels a direct current-page choice without writing or opening an editor", async () => {
  const h = await open();
  expect(h.choices()).toHaveLength(2);
  fireEvent(h.dialog, new Event("cancel", { cancelable: true }));
  expect(h.onClose).toHaveBeenCalledWith(null);
  expect(h.invoke).toHaveBeenCalledOnce();
});

it("keeps prior manager edits on Cancel and when declining to discard after choosing", async () => {
  const h = await open(undefined, { editCurrent: false });
  h.click("New bookmark");
  await h.ready();
  const field = h.title();
  fireEvent.input(field, { target: { value: "Keep my draft" } });
  h.click("Bookmark this page");
  await h.ready();
  expect(h.choices()).toHaveLength(2);
  h.click("Cancel");
  expect(h.title()).toBe(field);
  expect(field.value).toBe("Keep my draft");
  expect(document.activeElement).toBe(getByRole(h.dialog, "button", { name: t("Bookmark this page") }));
  h.click("Bookmark this page");
  await h.ready();
  h.choices()[0].click();
  getByRole(document.body, "button", { name: t("Keep editing") }).click();
  await h.ready();
  expect(document.activeElement).toBe(field);
  expect(field.value).toBe("Keep my draft");
  expect(h.invoke).toHaveBeenCalledOnce();
});

it("selects a later page for shortcut editing and removes only that ID", async () => {
  const copies = Array.from({ length: 51 }, (_, i) => ({ ...first, id: String(i), title: "Same", folderId: null, shortcut: false }));
  const h = await open(copies, { editCurrent: false, editShortcut: true });
  expect(h.choices()).toHaveLength(50);
  h.click("Next page");
  expect(h.choices()).toHaveLength(1);
  expect(h.choices()[0].textContent).toContain(t("Bookmarks root"));
  h.choices()[0].click();
  await h.ready();
  expect(h.dialog.querySelector('input[type="checkbox"]').checked).toBe(true);
  h.click("Delete bookmark");
  await h.ready();
  expect(h.invoke.mock.calls[1][1].request.bookmarks).toEqual(copies.slice(0, 50));
});

it("keeps direct add and single normalized match behavior without rewriting a URL", async () => {
  const empty = await open(unrelated);
  expect(empty.choices()).toHaveLength(0);
  expect(empty.title().value).toBe("New");
  empty.click("Close");
  const single = await open([second, ...unrelated]);
  expect(single.choices()).toHaveLength(0);
  expect(single.title().value).toBe(second.title);
  expect(single.dialog.querySelector('input[type="url"]').value).toBe(original);
});

it("does not replace an existing draft if its current page has gone away", async () => {
  let current = true;
  const currentSource = { isCurrent: () => current, read: async () => ({ url }) };
  const h = await open(undefined, { editCurrent: false, currentSource });
  h.click("New bookmark");
  await h.ready();
  fireEvent.input(h.title(), { target: { value: "Unfinished" } });
  h.click("Bookmark this page");
  await h.ready();
  current = false;
  h.choices()[1].click();
  expect(h.title().value).toBe("Unfinished");
  expect(getByRole(h.dialog, "button", { name: t("Bookmark this page") }).disabled).toBe(true);
  expect(document.activeElement).toBe(h.title());
  expect(h.invoke).toHaveBeenCalledOnce();
});
