import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { getLocale, setLocale, t, translateDocument } from "../../i18n.js";
import { showBrowserHistory } from "./browser-history.js";

const prototype = HTMLDialogElement.prototype;
const original = Object.getOwnPropertyDescriptors(prototype);
const previous = getLocale();
const url = "https://guide.test/read";
const entries = ["Close", "关闭", "Bookmarks"].map((title, index) => ({
  title, id: 3 - index, url, visitedAt: "2026-12-31T03:12:00Z",
}));
const initial = { entries, latestId: 7, nextBefore: null };
let dialog;
beforeEach(() => {
  setLocale("zh-CN");
  Object.defineProperty(prototype, "showModal", { configurable: true, value() { this.open = true; } });
  Object.defineProperty(prototype, "close", { configurable: true, value() {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  } });
});
afterEach(() => {
  if (dialog?.open) dialog.close();
  for (const name of ["showModal", "close"]) {
    if (original[name]) Object.defineProperty(prototype, name, original[name]);
    else delete prototype[name];
  }
  document.body.replaceChildren();
  setLocale(previous);
});

async function open(handle = () => initial) {
  const calls = [];
  const invoke = async (command, { request }) => {
    expect(command).toBe("browser_history");
    calls.push(request);
    return handle(request);
  };
  const onOpen = vi.fn();
  dialog = showBrowserHistory({ invoke, onOpen });
  const view = within(dialog);
  const idle = () => waitFor(() => expect(dialog.querySelector("fieldset").disabled).toBe(false));
  await idle();
  const action = key => view.getByRole("button", { name: t(key) });
  const status = () => dialog.querySelector(':scope > [role="status"]').textContent;
  return { view, action, idle, calls, onOpen, status };
}

it("updates literal visit actions and the search form in place without navigating", async () => {
  const { view, action, calls, onOpen, idle, status } = await open();
  const search = view.getByRole("searchbox");
  search.value = "Close $&";
  search.setSelectionRange(1, 4);
  const date = view.getByLabelText(t("Visited from"));
  date.value = "2026-12-30";
  search.focus();
  setLocale("en");
  expect(dialog.getAttribute("aria-label")).toBe("Browsing history");
  expect(view.getByRole("searchbox", { name: "Search browsing history" })).toBe(search);
  expect(search.placeholder).toBe("Search browsing history");
  expect(search.value).toBe("Close $&");
  expect([search.selectionStart, search.selectionEnd]).toEqual([1, 4]);
  expect(document.activeElement).toBe(search);
  expect(view.getByLabelText("Visited from")).toBe(date);
  expect(date.value).toBe("2026-12-30");
  expect(view.getByRole("button", { name: "Open visited page: Close", description: url }).textContent).toBe("Close");
  expect(view.getByRole("button", { name: "Remove visit: 关闭" }).textContent).toBe("Remove visit");
  expect(view.getAllByRole("button", { name: "Same site: guide.test" })).toHaveLength(3);
  const background = view.getByRole("button", { name: "Open in background tab: Bookmarks" });
  expect(background.title).toBe("Open in background tab");
  expect(onOpen).not.toHaveBeenCalled();
  background.click();
  await idle();
  setLocale("zh-CN");
  translateDocument(dialog);
  expect(status()).toBe(t("Opened in a background tab"));
  expect(background.title).toBe(t("Open in background tab"));
  expect(view.getByRole("button", { name: `${t("Open in background tab")}: Bookmarks` })).toBe(background);
  expect(view.getByRole("button", { name: `${t("Open visited page")}: Close` }).textContent).toBe("Close");
  expect(action("Reset filters").disabled).toBe(false);
  expect(calls).toHaveLength(1);
  expect(onOpen).toHaveBeenCalledExactlyOnceWith(entries[2], { background: true });
});

it.each([1, 2])("preserves the exact %i reviewed visits, count, focus and receipt through both languages", async count => {
  const { action, view, idle, calls, status } = await open(request => request.kind === "removeSelected"
    ? { ...initial, entries: entries.filter(row => !request.ids.includes(row.id)) } : initial);
  action("Select visits").click();
  const checks = view.getAllByRole("checkbox");
  for (const field of checks.slice(0, count)) field.click();
  const list = view.getByRole("list");
  list.scrollTop = 125;
  checks[0].focus();
  setLocale("en");
  expect(document.activeElement).toBe(checks[0]);
  expect(checks[0].checked).toBe(true);
  expect(list.scrollTop).toBe(125);
  expect(dialog.textContent).toContain(`Selected ${count} of 3 loaded visits.`);
  action("Review removal").click();
  const back = action("Change selected visits");
  const description = "Remove " + (count === 1 ? "1 selected visit" : "2 selected visits") +
    "? Other visits, bookmarks and tabs will be kept.";
  const confirm = view.getByRole("button", { name: "Confirm removal", description });
  setLocale("zh-CN");
  expect(document.activeElement).toBe(back);
  const summary = t("Remove {count} selected visits? Other visits, bookmarks and tabs will be kept.").replace("{count}", String(count));
  expect(view.getByRole("button", { name: t("Confirm removal"), description: summary })).toBe(confirm);
  expect(view.getAllByRole("listitem").map(row => row.dataset.visitId)).toEqual(["3", "2"].slice(0, count));
  back.click();
  expect(view.getAllByRole("checkbox").map(input => input.checked)).toEqual([true, count === 2, false]);
  expect(view.getByRole("list").scrollTop).toBe(125);
  setLocale("en");
  action("Review removal").click();
  expect(calls).toHaveLength(1);
  action("Confirm removal").click();
  await idle();
  expect(status()).toBe(count === 1 ? "Removed 1 selected visit." : "Removed 2 selected visits.");
  setLocale("zh-CN");
  expect(status()).toBe(t("Removed {count} selected visits.").replace("{count}", String(count)));
  expect(calls.slice(1)).toEqual([{ kind: "removeSelected", ids: [3, 2].slice(0, count) }]);
  expect(document.activeElement).toBe(view.getByRole("searchbox", { name: t("Search browsing history") }));
});

it("keeps changed-visit rejection on the review and reattaches the earlier controls in the new locale", async () => {
  const stale = "Selected visits changed. Cancel and refresh history.";
  const { calls, view, idle, status, action } = await open(request => {
    if (request.kind === "removeSelected") throw Error(stale);
    return initial;
  });
  action("Select visits").click();
  action("Select all loaded visits").click();
  action("Review removal").click();
  action("Confirm removal").click();
  await idle();
  setLocale("en");
  expect(status()).toBe(stale);
  expect(document.activeElement).toBe(action("Change selected visits"));
  action("Change selected visits").click();
  expect(action("Deselect all loaded visits")).toBeDefined();
  expect(view.getAllByRole("checkbox").every(field => field.checked)).toBe(true);
  action("Cancel").click();
  expect(view.getByRole("searchbox", { name: "Search browsing history" }).placeholder).toBe("Search browsing history");
  expect(action("Clear browsing history")).toBeDefined();
  expect(calls.map(c => c.kind)).toEqual(["list", "removeSelected"]);
});

it("keeps a prior literal query and the original clear boundary, including after a failed refresh", async () => {
  const failure = "Could not save browsing history";
  const { action, calls, status, view, idle } = await open(request => {
    if (request.query === "invalid") throw Error(failure);
    return initial;
  });
  const search = view.getByRole("searchbox");
  search.value = "Close $&";
  fireEvent.submit(search.form);
  await idle();
  search.value = "invalid";
  fireEvent.submit(search.form);
  await idle();
  setLocale("en");
  expect(dialog.textContent).toContain("Showing earlier results for “Close $&”.");
  expect(status()).toBe(failure);
  action("Clear browsing history").click();
  await idle();
  const cancel = action("Cancel");
  const apply = action("Confirm clear history");
  setLocale("zh-CN");
  expect(document.activeElement).toBe(cancel);
  expect(view.getByRole("button", { name: t("Confirm clear history"), description:
    t("Remove all visits recorded so far, including results outside this search? Bookmarks, tabs and site data will be kept.") })).toBe(apply);
  expect(dialog.dispatchEvent(new Event("cancel", { cancelable: true }))).toBe(false);
  expect(apply.isConnected).toBe(false);
  expect(document.activeElement).toBe(action("Clear browsing history"));
  expect(calls.every(r => r.kind === "list")).toBe(true);
  setLocale("en");
  action("Clear browsing history").click();
  await idle();
  setLocale("zh-CN");
  action("Confirm clear history").click();
  await idle();
  expect(calls.filter(r => r.kind !== "list")).toEqual([{ kind: "clear", throughId: 7 }]);
});

it("localizes a committed removal and its reload error separately without retrying the write", async () => {
  let applied = false;
  const failure = "Could not save browsing history";
  const { action, calls, idle, status, view } = await open(request => {
    if (applied) throw Error(failure);
    if (request.kind === "removeSelected") applied = true;
    return initial;
  });
  const search = view.getByRole("searchbox");
  search.value = "guide";
  fireEvent.submit(search.form);
  await idle();
  action("Select visits").click();
  view.getAllByRole("checkbox")[1].click();
  action("Review removal").click();
  action("Confirm removal").click();
  await idle();
  setLocale("en");
  expect(status()).toBe(`Removed 1 selected visit. · ${failure}`);
  expect(view.getAllByRole("listitem").map(row => row.dataset.visitId)).toEqual(["3", "1"]);
  setLocale("zh-CN");
  expect(status()).toBe(`${t("Removed 1 selected visit.")} · ${t(failure)}`);
  expect(calls.map(r => r.kind)).toEqual(["list", "list", "removeSelected", "list"]);
});

it("keeps a site filter in flight and stops refreshing the dialog on close", async () => {
  const result = Promise.withResolvers();
  const { calls, view, idle, action } = await open(request => request.filters?.host ? result.promise : initial);
  view.getAllByRole("button", { name: `${t("Same site")}: guide.test` })[0].click();
  setLocale("en");
  expect(dialog.querySelector("fieldset").disabled).toBe(true);
  result.resolve(initial);
  await idle();
  const site = action("Remove site filter: guide.test");
  expect(document.activeElement).toBe(site);
  setLocale("zh-CN");
  expect(view.getByRole("button", { name: `${t("Remove site filter")}: guide.test` })).toBe(site);
  expect(site.textContent).toBe("guide.test ×");
  expect(calls).toHaveLength(2);
  const remove = vi.spyOn(window, "removeEventListener");
  try {
    action("Close").click();
    expect(remove).toHaveBeenCalledWith("zicode:locale-changed", expect.any(Function));
    expect(dialog.isConnected).toBe(false);
    setLocale("en");
    expect(dialog.getAttribute("aria-label")).toBe("浏览历史");
  } finally {
    remove.mockRestore();
  }
});
