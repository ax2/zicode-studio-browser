import { fireEvent, getByRole, waitFor } from "@testing-library/dom";
import { afterEach, expect, it, vi } from "vitest";
import { getLocale, setLocale, t } from "../../i18n.js";
import { showBrowserBookmarks } from "./browser-bookmarks.js";

const locale = getLocale();
const modal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "showModal");

afterEach(() => {
  document.body.replaceChildren();
  setLocale(locale);
  if (modal) Object.defineProperty(HTMLDialogElement.prototype, "showModal", modal);
  else delete HTMLDialogElement.prototype.showModal;
});

async function library() {
  setLocale("en");
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value() { this.open = true; } });
  const data = {
    revision: 5,
    folders: [
      { id: "a", parentId: null, title: "Open" },
      { id: "b", parentId: null, title: "打开" },
      { id: "c", parentId: "a", title: "New folder" },
    ],
    bookmarks: [
      { id: "one", folderId: "a", title: "Close", url: "https://docs.example/", shortcut: true },
      { id: "two", folderId: "b", title: "关闭", url: "https://reading.example/" },
      { id: "three", folderId: null, title: "Bookmarks", url: "https://pages.example/" },
    ],
  };
  const invoke = vi.fn(async (_, { request }) => request.kind === "list" ? structuredClone(data) : null);
  const dialog = showBrowserBookmarks({ invoke });
  await waitFor(() => expect(dialog.querySelector("[data-bookmark-id]")).not.toBeNull());
  const click = label => getByRole(dialog, "button", { name: t(label) }).click();
  const text = selector => Array.from(dialog.querySelectorAll(selector), node => node.textContent);
  return { dialog, invoke, click, text };
}

it("keeps searchable bookmark names distinct from labels and relocalizes the built-in locations", async () => {
  const { dialog, text, invoke } = await library();
  setLocale("zh-CN");
  const row = dialog.querySelector('[data-bookmark-id="one"]');
  expect(row.querySelector(".browser-bookmark-details button").textContent).toBe("Close");
  expect(row.querySelector(".browser-bookmark-mark").textContent).toBe("网站快捷入口");
  expect(row.querySelector(".browser-bookmark-path").title).toBe("Open");
  expect(text("[data-folder-id] .browser-bookmark-details button")).toEqual(["Open", "打开", "New folder"]);
  expect(text("select:first-of-type option")).toEqual(expect.arrayContaining(["全部书签", "书签根目录", "Open", "打开"]));
  fireEvent.input(getByRole(dialog, "searchbox"), { target: { value: "Close" } });
  setLocale("en");
  setLocale("zh-CN");
  expect(text("[data-bookmark-id] .browser-bookmark-details button")).toEqual(["Close"]);
  expect(invoke).toHaveBeenCalledTimes(1);
});

it("preserves the current folder and its clickable ancestors, including their tooltips", async () => {
  const { dialog } = await library();
  const show = getByRole(dialog, "combobox", { name: "Show folder" });
  fireEvent.change(show, { target: { value: "a" } });
  setLocale("zh-CN");
  const current = () => dialog.querySelector('[aria-current="location"]');
  expect(current().title).toBe("Open");
  expect(current().textContent).toBe("Open");
  fireEvent.change(show, { target: { value: "c" } });
  setLocale("zh-CN");
  const parent = getByRole(dialog.querySelector("nav.browser-bookmark-location"), "button", { name: "Open" });
  expect(parent.title).toBe("Open");
  expect(current().textContent).toBe("New folder");
  parent.click();
  expect(show.value).toBe("a");
});

it("keeps titles in the arrange view separate from the translated folder type", async () => {
  const { dialog, click, text } = await library();
  fireEvent.change(getByRole(dialog, "combobox", { name: "Show folder" }), { target: { value: "a" } });
  click("Arrange folder");
  setLocale("zh-CN");
  expect(text(".browser-bookmark-move-title")).toEqual(["New folder", "Close"]);
  expect(text(".browser-bookmark-url")).toContain(t("Folder"));
});

it("retains names in the move picker and its confirmation without freezing the root label", async () => {
  const { dialog, click, text, invoke } = await library();
  click("Move bookmarks");
  setLocale("zh-CN");
  expect(text("option")).toEqual(expect.arrayContaining(["书签根目录", "Open", "打开"]));
  expect(text(".browser-bookmark-path")).toEqual(["Open", "打开", "书签根目录"]);
  expect(text(".browser-bookmark-move-title")).toEqual(["Close", "关闭", "Bookmarks"]);
  dialog.querySelector("input[type=checkbox]").click();
  click("Review move");
  setLocale("zh-CN");
  expect(text(".browser-bookmark-path")).toEqual(["Open"]);
  expect(text(".browser-bookmark-move-title")).toEqual(["Close"]);
  expect(invoke).toHaveBeenCalledTimes(1);
});

it("uses the original destination with one or several selected bookmarks", async () => {
  const { dialog, click } = await library();
  click("Move bookmarks");
  fireEvent.change(getByRole(dialog, "combobox"), { target: { value: "b" } });
  const summary = dialog.querySelector(".browser-bookmark-move-summary");
  const [first, second] = dialog.querySelectorAll("input[type=checkbox]:enabled");
  first.click();
  expect(summary.textContent).toBe("Move 1 bookmark to 打开");
  second.click();
  expect(summary.textContent).toBe("Move 2 bookmarks to 打开");
  setLocale("zh-CN");
  second.click();
  expect(summary.textContent).toBe("将 1 条书签移至「打开」");
});

it("preserves the shortcut's folder link and selected destination in the editor", async () => {
  const { dialog } = await library();
  fireEvent.change(getByRole(dialog, "combobox", { name: "Bookmark view" }), { target: { value: "shortcuts" } });
  setLocale("zh-CN");
  const path = dialog.querySelector("button.browser-bookmark-path");
  expect(path.textContent).toBe("Open");
  expect(path.title).toBe("Open");
  path.click();
  getByRole(dialog, "button", { name: `${t("Edit bookmark")}: Close` }).click();
  await waitFor(() => expect(dialog.querySelector(".browser-bookmark-editor")).not.toBeNull());
  setLocale("zh-CN");
  const destination = getByRole(dialog, "combobox", { name: t("Bookmark folder") });
  expect(destination.value).toBe("a");
  expect(destination.selectedOptions[0].textContent).toBe("Open");
});

it("exports exactly the named folder even when a second folder is its UI translation", async () => {
  const { dialog, click, invoke } = await library();
  click("Export HTML…");
  await waitFor(() => expect(dialog.querySelector("fieldset").disabled).toBe(false));
  setLocale("zh-CN");
  const choices = dialog.querySelector(".browser-bookmark-export-folders");
  const english = getByRole(choices, "checkbox", { name: "Open" });
  english.click();
  expect(getByRole(choices, "checkbox", { name: "打开" }).checked).toBe(false);
  expect(getByRole(choices, "checkbox", { name: "Open / New folder" }).checked).toBe(true);
  click("Export selected folders");
  expect(invoke).toHaveBeenLastCalledWith("browser_bookmark_file", {
    request: { kind: "exportFolders", expectedRevision: 5, folderIds: ["a"] },
  });
});
