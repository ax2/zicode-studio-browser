import { fireEvent, getByRole, waitFor } from "@testing-library/dom";
import { afterEach, expect, it, vi } from "vitest";
import { t } from "../../i18n.js";
import { showWindowBookmarks } from "./browser-bookmark-window.js";

const prototype = HTMLDialogElement.prototype;
const methods = ["showModal", "close"].map(name => [name, Object.getOwnPropertyDescriptor(prototype, name)]);
afterEach(() => {
  for (const [name, descriptor] of methods) {
    if (descriptor) Object.defineProperty(prototype, name, descriptor);
    else delete prototype[name];
  }
  document.body.replaceChildren();
});

const entry = (id, path, title = "Reference") => ({ id, title, url: new URL(path, "https://guide.example/").href });
const original = [entry("a", "设计/指南"), entry("b", "设计/手册"), entry("c", "api", "API")];
const submit = "Create folder and save selected tabs";

async function open(items = original) {
  Object.defineProperty(prototype, "showModal", { configurable: true, value() { this.open = true; } });
  Object.defineProperty(prototype, "close", { configurable: true, value() {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  } });
  const owner = document.createElement("dialog");
  document.body.append(owner);
  owner.showModal();
  const save = vi.fn(), readWindow = vi.fn(async () => items);
  const library = { folders: [], bookmarks: [], revision: 1 };
  const readLibrary = vi.fn(async () => ({ folders: [], bookmarks: [], revision: 2 }));
  const acceptLibrary = vi.fn();
  await showWindowBookmarks({ owner, library, save, readWindow, readLibrary, acceptLibrary, run: action => action() });
  const dialog = owner.querySelector(".browser-bookmark-window");
  const control = name => getByRole(dialog, "button", { name: t(name) });
  const search = getByRole(dialog, "searchbox", { name: t("Search tabs") });
  const filter = value => fireEvent.input(search, { target: { value } });
  const boxes = () => [...dialog.querySelectorAll("li input[type=checkbox]")];
  const click = name => control(name).click();
  fireEvent.input(getByRole(dialog, "textbox"), { target: { value: " Reading " } });
  return { dialog, control, click, search, filter, boxes, save, readWindow, readLibrary, acceptLibrary };
}

it("finds readable and encoded paths, preserving the URL and window order across searches", async () => {
  const { dialog, click, filter, boxes, save } = await open();
  expect(dialog.querySelector(".browser-bookmark-url").textContent).toBe(decodeURI(original[0].url));
  expect(dialog.querySelector(".browser-bookmark-url").title).toBe(original[0].url);
  filter(" api ");
  boxes()[0].click();
  filter("指南");
  expect(boxes()).toHaveLength(1);
  click("Select matches");
  filter(original[1].url.toLowerCase());
  expect(boxes()).toHaveLength(1);
  expect(boxes()[0].checked).toBe(false);
  expect(getByRole(dialog, "status").textContent).toContain("2 / 3");
  expect(save).not.toHaveBeenCalled();
  click(submit);
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  const [folders, bookmarks] = save.mock.calls[0];
  expect(folders).toMatchObject([{ title: "Reading" }]);
  expect(bookmarks.map(item => item.url)).toEqual([original[0].url, original[2].url]);
  expect(bookmarks.map(item => item.position)).toEqual([0, 1]);
});

it("clears only visible matches and reviews hidden checks even with zero matches", async () => {
  const { dialog, filter, boxes, search, click, control, save } = await open();
  click("Select all tabs");
  filter("REFERENCE");
  expect(boxes()).toHaveLength(2);
  click("Clear matches");
  filter("not here");
  expect(boxes()).toHaveLength(0);
  expect(control("Select matches").disabled).toBe(true);
  expect(dialog.textContent).toContain(t("No matching tabs"));
  click("Review selected tabs");
  expect(boxes()).toHaveLength(1);
  expect(boxes()[0].checked).toBe(true);
  expect(document.activeElement).toBe(boxes()[0]);
  boxes()[0].click();
  expect(control(submit).disabled).toBe(true);
  expect(document.activeElement).toBe(search);
  expect(search.value).toBe("not here");
  filter("");
  expect(boxes().every(box => !box.checked)).toBe(true);
  expect(save).not.toHaveBeenCalled();
});

it("preserves duplicate tabs and keyboard focus when removing an item from review", async () => {
  const { boxes, filter, click, search, save } = await open([...original, { ...original[0], id: "copy" }]);
  filter("设计");
  click("Select matches");
  click("Review selected tabs");
  expect(boxes()).toHaveLength(3);
  const [first, second, third] = boxes();
  first.click();
  expect(document.activeElement).toBe(second);
  third.focus();
  third.click();
  expect(document.activeElement).toBe(second);
  click("Back to results");
  expect(document.activeElement).toBe(search);
  expect(search.value).toBe("设计");
  expect(boxes().map(box => box.checked)).toEqual([false, true, false]);
  fireEvent.keyDown(search, { key: "Escape" });
  expect(search.value).toBe("");
  expect(boxes()).toHaveLength(4);
  click("Cancel");
  expect(save).not.toHaveBeenCalled();
});

async function conflict() {
  const ui = await open();
  ui.filter("设计");
  ui.click("Select matches");
  ui.save.mockRejectedValueOnce("Bookmarks changed; reload before saving");
  ui.click(submit);
  const reload = await waitFor(() => ui.control("Reload and keep selected tabs"));
  return { ...ui, reload };
}

it("keeps the selection while a failed or non-advancing read is retried without writing", async () => {
  const { control, reload, search, boxes, readLibrary, acceptLibrary, save, click } = await conflict();
  readLibrary.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ revision: 1, folders: [], bookmarks: [] });
  for (let attempt = 1; attempt <= 2; attempt++) {
    reload.click();
    await waitFor(() => expect(readLibrary).toHaveBeenCalledTimes(attempt));
    await waitFor(() => expect(reload.disabled).toBe(false));
    expect(control(submit).disabled).toBe(true);
    expect(boxes().every(box => box.checked)).toBe(true);
    expect(search.value).toBe("设计");
    expect(acceptLibrary).not.toHaveBeenCalled();
  }
  reload.click();
  await waitFor(() => expect(acceptLibrary).toHaveBeenCalledTimes(1));
  expect(control(submit).disabled).toBe(false);
  expect(search.disabled).toBe(false);
  expect(boxes().every(box => box.checked && !box.disabled)).toBe(true);
  click("Cancel");
  expect(save).toHaveBeenCalledTimes(1);
});

it("rechecks the tab list after reading and ignores repeated requests", async () => {
  const { control, reload, readLibrary, acceptLibrary, readWindow, save, dialog } = await conflict();
  let resolve;
  readLibrary.mockReturnValueOnce(new Promise(done => { resolve = done; }));
  reload.click();
  reload.click();
  await waitFor(() => expect(readLibrary).toHaveBeenCalledTimes(1));
  readWindow.mockResolvedValueOnce(original.slice(1));
  resolve({ revision: 2, folders: [], bookmarks: [] });
  await waitFor(() => expect(dialog.textContent).toContain(t("Window tabs changed. Cancel and review them again.")));
  expect(control(submit).disabled).toBe(true);
  expect(acceptLibrary).not.toHaveBeenCalled();
  expect(save).toHaveBeenCalledTimes(1);
});

it("never treats a window check failure as a rejected bookmark save", async () => {
  const { control, readWindow, dialog, click, readLibrary, save } = await open();
  click("Select all tabs");
  readWindow.mockRejectedValueOnce(new Error("stale_bookmarks"));
  click(submit);
  await waitFor(() => expect(control("Cancel").disabled).toBe(false));
  expect(dialog.textContent).not.toContain(t("Reload and keep selected tabs"));
  expect(readLibrary).not.toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();
});

it("ignores a pending reload after cancellation", async () => {
  const { reload, dialog, click, readLibrary, acceptLibrary, readWindow, save } = await conflict();
  let resolve;
  readLibrary.mockReturnValueOnce(new Promise(done => { resolve = done; }));
  reload.click();
  await waitFor(() => expect(readLibrary).toHaveBeenCalledTimes(1));
  click("Cancel");
  expect(dialog.open).toBe(false);
  const checks = readWindow.mock.calls.length;
  resolve({ revision: 2, folders: [], bookmarks: [] });
  await readLibrary.mock.results[0].value;
  expect(readWindow).toHaveBeenCalledTimes(checks);
  expect(acceptLibrary).not.toHaveBeenCalled();
  expect(save).toHaveBeenCalledTimes(1);
});

it("checks the full window before saving and freezes selection while validating", async () => {
  const { filter, click, dialog, readWindow, control, boxes, search, save } = await open();
  filter("手册");
  click("Select matches");
  let resolve;
  readWindow.mockReturnValueOnce(new Promise(done => { resolve = done; }));
  click(submit);
  expect(search.disabled).toBe(true);
  expect(boxes()[0].disabled).toBe(true);
  expect(control("Review selected tabs").disabled).toBe(true);
  expect(control("Cancel").disabled).toBe(true);
  resolve(original.slice(1));
  await waitFor(() => expect(control("Cancel").disabled).toBe(false));
  expect(control(submit).disabled).toBe(true);
  expect(dialog.textContent).toContain(t("Window tabs changed. Cancel and review them again."));
  expect(save).not.toHaveBeenCalled();
});
