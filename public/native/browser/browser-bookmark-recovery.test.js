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

const original = { id: "first", title: "First", url: "https://one.example/", folderId: "a", position: 1 };
const folders = [
  { id: "a", title: "Source", parentId: null },
  { id: "b", title: "Destination", parentId: null },
  { id: "c", title: "Child", parentId: "b" },
];
const other = { id: "second", title: "Other window", url: "https://two.example/", folderId: null, position: 3 };
const base = { revision: 3, folders, bookmarks: [original] };
const newer = { revision: 4, folders, bookmarks: [other, { ...original, position: 5 }] };
const conflict = "Bookmarks changed; reload before saving";

async function open({ add = false, error = conflict } = {}) {
  const invoke = vi.fn().mockResolvedValueOnce(base).mockRejectedValueOnce(error);
  const onClose = vi.fn();
  const dialog = showBrowserBookmarks({ invoke, current: add ? other : original, editCurrent: true, onClose });
  const ready = () => waitFor(() => expect(dialog.querySelector("fieldset").disabled).toBe(false));
  await ready();
  const form = dialog.querySelector("form");
  const [title, url, shortcut] = form.querySelectorAll("input");
  const folder = form.querySelector("select");
  const save = form.querySelector('[type="submit"]');
  const reload = () => getByRole(form, "button", { name: t("Reload and keep edits") });
  const submit = async () => { save.click(); await ready(); };
  const request = () => invoke.mock.lastCall[1].request;
  const read = async result => {
    invoke.mockResolvedValueOnce(result);
    reload().click();
    await ready();
    expect(request()).toEqual({ kind: "list" });
  };
  title.value = "My draft";
  url.value = "https://draft.example/";
  shortcut.checked = true;
  return { dialog, form, title, url, folder, shortcut, save, submit, invoke, onClose, ready, read, reload, request };
}

it("reloads only on request and keeps the original dirty baseline, latest order and unrelated edits", async () => {
  const h = await open();
  await h.submit();
  expect(h.invoke).toHaveBeenCalledTimes(2);
  expect(h.save.disabled).toBe(true);
  fireEvent.submit(h.form);
  await h.ready();
  expect(h.invoke).toHaveBeenCalledTimes(2);
  await h.read({ ...newer, folders: [...folders, { id: "d", title: "Added", parentId: null }] });
  expect(h.save.disabled).toBe(false);
  expect(h.invoke).toHaveBeenCalledTimes(3);
  expect(h.folder.value).toBe("a");
  expect(h.folder.querySelector('[value="d"]')).toBeTruthy();
  expect(h.dialog.querySelector('[data-bookmark-id="second"]')).toBeTruthy();
  getByRole(h.form, "button", { name: t("Cancel") }).click();
  getByRole(document.body, "button", { name: t("Keep editing") }).click();
  await h.ready();
  expect(document.activeElement).toBe(h.title);
  h.invoke.mockImplementationOnce(async (_, { request }) => ({ ...request, revision: 5 }));
  await h.submit();
  expect(h.request()).toMatchObject({ kind: "save", expectedRevision: 4, bookmarks: [
    other, { ...original, title: "My draft", url: "https://draft.example/", shortcut: true, position: 5 },
  ] });
  expect(h.request().folders).toHaveLength(4);
  expect(h.form.isConnected).toBe(false);
});

it("rechecks each new conflict before appending a new draft to the latest destination", async () => {
  const h = await open({ add: true, error: new Error("stale_bookmarks") });
  h.folder.value = "c";
  await h.submit();
  await h.read(newer);
  expect(h.folder.value).toBe("c");
  h.invoke.mockRejectedValueOnce(new Error(conflict));
  await h.submit();
  expect(h.request().expectedRevision).toBe(4);
  const moved = { ...other, folderId: "c", position: 8 };
  await h.read({ ...newer, revision: 5, bookmarks: [original, moved] });
  h.invoke.mockImplementationOnce(async (_, { request }) => ({ ...request, revision: 6 }));
  await h.submit();
  expect(h.request()).toMatchObject({ expectedRevision: 5, bookmarks: [
    original, moved, { title: "My draft", url: "https://draft.example/", shortcut: true, folderId: "c", position: 9 },
  ] });
  expect(h.request().bookmarks[2].id).not.toBe(moved.id);
});

it.each([
  ["removed", []], ["edited", [{ ...original, title: "Updated" }]],
  ["moved", [{ ...original, folderId: "b" }]], ["changed URL", [{ ...original, url: other.url }]],
  ["changed shortcut", [{ ...original, shortcut: true }]],
])("refuses to overwrite a bookmark that was %s", async (_, bookmarks) => {
  const h = await open();
  await h.submit();
  await h.read({ ...newer, bookmarks });
  expect(h.form.textContent).toContain(t("This bookmark changed or was deleted. Your edits are still here. Nothing was saved."));
  expect(h.title.value).toBe("My draft");
  expect(h.shortcut.checked).toBe(true);
  await h.submit();
  expect(h.invoke).toHaveBeenCalledTimes(3);
  expect(h.save.disabled).toBe(true);
});

it.each([
  ["deleted destination", folders.slice(0, 2)], ["renamed ancestor", [folders[0], { ...folders[1], title: "New" }, folders[2]]],
  ["moved destination", [...folders.slice(0, 2), { ...folders[2], parentId: "a" }]],
  ["renamed source", [{ ...folders[0], title: "New source" }, ...folders.slice(1)]],
])("keeps the draft and does not silently redirect a %s", async (_, changed) => {
  const h = await open();
  h.folder.value = "c";
  await h.submit();
  await h.read({ ...newer, folders: changed });
  expect(h.form.textContent).toContain(t("A bookmark folder changed or was deleted. Your edits are still here. Nothing was saved."));
  expect(h.folder.value).toBe("c");
  expect(h.save.disabled).toBe(true);
  expect(h.invoke).toHaveBeenCalledTimes(3);
});

it("allows a read retry after an error or an obsolete snapshot, without leaking details or writing", async () => {
  const h = await open();
  await h.submit();
  h.invoke.mockRejectedValueOnce(new Error("private read failure"));
  h.reload().click();
  await h.ready();
  expect(h.form.textContent).not.toContain("private read failure");
  expect(h.form.textContent).toContain(t("Could not reload bookmarks. Your edits are still here. Try again."));
  await h.read(base);
  expect(h.save.disabled).toBe(true);
  await h.read(newer);
  expect(h.save.disabled).toBe(false);
  expect(h.url.value).toBe("https://draft.example/");
  expect(h.invoke).toHaveBeenCalledTimes(5);
});

it("does not offer revision recovery for unrelated errors", async () => {
  const h = await open({ error: "Save failed" });
  await h.submit();
  expect(h.dialog.textContent).toContain(t("Save failed"));
  expect(h.form.querySelector(".browser-bookmark-recovery")).toBeNull();
  expect(h.save.disabled).toBe(false);
});

it("leaves folder saves on the original error path", async () => {
  const invoke = vi.fn().mockResolvedValueOnce(base).mockRejectedValueOnce(new Error(conflict));
  const dialog = showBrowserBookmarks({ invoke, onClose: vi.fn() });
  const ready = () => waitFor(() => expect(dialog.querySelector("fieldset").disabled).toBe(false));
  await ready();
  getByRole(dialog, "button", { name: t("New folder") }).click();
  await ready();
  const form = dialog.querySelector("form");
  form.querySelector("input").value = "Folder";
  form.querySelector('[type="submit"]').click();
  await ready();
  expect(dialog.textContent).toContain(t(conflict));
  expect(form.querySelector(".browser-bookmark-recovery")).toBeNull();
  expect(invoke).toHaveBeenCalledTimes(2);
});

it("ignores a late read after the user discards and closes", async () => {
  const h = await open();
  await h.submit();
  let finish;
  h.invoke.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  h.reload().click();
  getByRole(h.dialog, "button", { name: t("Close") }).click();
  getByRole(document.body, "button", { name: t("Discard changes") }).click();
  await waitFor(() => expect(h.onClose).toHaveBeenCalledWith(null));
  finish(newer);
  await h.ready();
  expect(h.invoke).toHaveBeenCalledTimes(3);
  expect(h.dialog.isConnected).toBe(false);
});
