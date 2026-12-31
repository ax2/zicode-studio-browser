import { fireEvent, waitFor, within } from "@testing-library/dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getLocale, setLocale, t } from "../../i18n.js";
import { showSessionTransfer } from "./browser-session-transfer.js";

const previous = getLocale();
const prototype = HTMLDialogElement.prototype;
const original = Object.getOwnPropertyDescriptors(prototype);
let dialog;
beforeEach(() => {
  setLocale("en");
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
  vi.unstubAllGlobals();
  setLocale(previous);
});

const url = "https://guide.test/%E8%AE%BE%E8%AE%A1";
const tab = (id, groupId, name = "Docs") => ({ id, url, title: "not searched",
  group: { id: groupId, name } });
const current = [tab("open", "local")];
const incoming = [tab("a", "new"), tab("b", "next"), tab("c", "new")];
const snapshot = (tabs, reviewId = "file") => ({ profile: "Open", tabs, reviewId,
  skipped: 1, skipReasons: { unsupported: 1 } });

async function preview(tabs = incoming, existing = current) {
  const request = vi.fn(async input => input.kind === "preview" ? snapshot(tabs) : { revision: 8 });
  const restored = vi.fn();
  dialog = showSessionTransfer({ state: { profileId: "profile", session: { revision: 7, tabs: existing } },
    request, restored, onClose: vi.fn() });
  const view = within(dialog);
  const button = key => view.getByRole("button", { name: t(key) });
  button("Review session file").click();
  await view.findByText(`Tabs to add · ${tabs.length}`);
  const rows = () => [...dialog.querySelectorAll("ol li")];
  const search = () => view.getByRole("searchbox", { name: t("Find in tabs to add") });
  const find = text => fireEvent.input(search(), { target: { value: text } });
  const match = () => rows().findIndex(row => row.getAttribute("aria-current") === "true");
  return { view, button, rows, search, find, match, request, restored };
}

it("previews group numbers in the resulting window, not just within the file", async () => {
  const { rows, find, match } = await preview();
  expect(rows().map(row => row.firstChild.textContent)).toEqual(["Docs (2/3)", "Docs (2/3)", "Docs (3/3)"]);
  find("3/3 设计");
  expect(match()).toBe(2);
  expect(rows().map(row => row.hidden)).toEqual([false, false, false]);
  expect(incoming.map(tab => tab.group.name)).toEqual(["Docs", "Docs", "Docs"]);
});

it("reserves literal numbered names in the existing window and does not translate original names", async () => {
  const { rows, find, match } = await preview([tab("a", "new"), tab("x", "raw", "Close")],
    [...current, tab("literal", "literal", "Docs (2/2)")]);
  expect(rows()[0].firstChild.textContent).toBe("Docs · (2/2)");
  setLocale("zh-CN");
  find("Close");
  expect(match()).toBe(1);
  expect(rows()[1].firstChild.textContent).toBe("Close");
});

it("finds decoded and encoded addresses, wraps in both directions and never submits a match", async () => {
  const { search, rows, button, match, request, find, restored } = await preview();
  const input = search();
  input.focus();
  find("2/3 %E8%AE%BE");
  expect(match()).toBe(0);
  expect(fireEvent.keyDown(input, { key: "Enter", isComposing: true })).toBe(true);
  expect(match()).toBe(0);
  expect(fireEvent.keyDown(input, { key: "Enter" })).toBe(false);
  expect(match()).toBe(1);
  fireEvent.keyDown(input, { key: "Enter" });
  expect(match()).toBe(0);
  fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
  expect(match()).toBe(1);
  expect(document.activeElement).toBe(input);
  button("Next match").click();
  expect(match()).toBe(0);
  button("Previous match").click();
  expect(match()).toBe(1);
  find("设计 3/3");
  expect(match()).toBe(2);
  expect(rows()).toHaveLength(3);
  expect(request).toHaveBeenCalledTimes(1);
  expect(restored).not.toHaveBeenCalled();
  const apply = button("Add tabs to this profile");
  const description = apply.getAttribute("aria-describedby");
  expect(document.getElementById(description).textContent).toContain("All 3 tabs");
  apply.click();
  await waitFor(() => expect(restored).toHaveBeenCalledWith({ revision: 8 }, incoming));
  expect(request.mock.calls.map(([r]) => r)).toEqual([{ kind: "preview" },
    { kind: "apply", confirmed: true, reviewId: "file" }]);
});

it("ignores hidden titles and group IDs, clears the query on Escape and keeps the review open", async () => {
  const { match, find, button, view, search, request, rows } = await preview();
  for (const value of ["not searched", "next", "local", "unsupported"]) {
    find(value);
    expect(match()).toBe(-1);
    expect(view.getByText("No matches")).toBeTruthy();
    expect(button("Previous match").disabled).toBe(true);
    expect(button("Next match").disabled).toBe(true);
  }
  expect(rows()).toHaveLength(3);
  expect(fireEvent.keyDown(search(), { key: "Escape" })).toBe(false);
  expect(search().value).toBe("");
  expect(fireEvent.keyDown(search(), { key: "Escape" })).toBe(true);
  expect(dialog.open).toBe(true);
  button("Close").click();
  await waitFor(() => expect(request).toHaveBeenLastCalledWith({ kind: "cancel", reviewId: "file" }));
});

it("keeps a match and the all-tabs notice in the current language without reading the file again", async () => {
  const { search, button, find, request, view, match } = await preview();
  find("设计");
  const input = search();
  input.focus();
  fireEvent.keyDown(input, { key: "Enter" });
  setLocale("zh-CN");
  expect(search()).toBe(input);
  expect(document.activeElement).toBe(input);
  expect(match()).toBe(1);
  expect(input.value).toBe("设计");
  expect(view.getByText("可添加 · 3")).toBeTruthy();
  expect(view.getByText("不支持的网址 1")).toBeTruthy();
  expect(view.getByText(/全部 3/)).toBeTruthy();
  expect(button("Add tabs to this profile")).toBeTruthy();
  setLocale("en");
  expect(search()).toBe(input);
  expect(match()).toBe(1);
  expect(button("Previous match")).toBeTruthy();
  expect(view.getByText("Tabs to add · 3")).toBeTruthy();
  expect(request).toHaveBeenCalledTimes(1);
});

it("drops a prior lookup when a fresh review replaces it, including a late click on the old confirm", async () => {
  const { request, button, search, find, match, restored } = await preview();
  find("Docs");
  const old = button("Add tabs to this profile");
  request.mockResolvedValueOnce(null).mockResolvedValueOnce(snapshot(incoming.slice(1), "new-file"));
  button("Review session file").click();
  await within(dialog).findByText("Tabs to add · 2");
  expect(search().value).toBe("");
  expect(match()).toBe(-1);
  old.click();
  expect(request.mock.calls.map(([r]) => r.kind)).toEqual(["preview", "cancel", "preview"]);
  expect(restored).not.toHaveBeenCalled();
  button("Add tabs to this profile").click();
  await waitFor(() => expect(request).toHaveBeenLastCalledWith({ kind: "apply", confirmed: true, reviewId: "new-file" }));
});

it("keeps the active match visible on resize and releases the observer on replacement and close", async () => {
  const observers = [];
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback) {
      this.render = callback;
      this.disconnect = vi.fn();
      observers.push(this);
    }
    observe(node) { this.node = node; }
  });
  const { search, find, rows, button, request } = await preview();
  const observer = observers.find(item => item.node === dialog.querySelector("ol"));
  expect(observer).toBeTruthy();
  fireEvent.keyDown(dialog, { ctrlKey: true, key: "f" });
  expect(document.activeElement).toBe(search());
  const scroll = vi.fn();
  rows()[2].scrollIntoView = scroll;
  find("3/3");
  expect(scroll).toHaveBeenCalledOnce();
  observer.render();
  expect(scroll).toHaveBeenCalledTimes(2);
  expect(document.activeElement).toBe(search());
  button("Review session file").click();
  await waitFor(() => expect(observers.filter(item => item.node?.tagName === "OL")).toHaveLength(2));
  expect(observer.disconnect).toHaveBeenCalledOnce();
  const next = observers.find(item => item.node === dialog.querySelector("ol"));
  button("Close").click();
  expect(next.disconnect).toHaveBeenCalledOnce();
  expect(request.mock.calls.map(([call]) => call.kind)).toEqual(["preview", "cancel", "preview", "cancel"]);
});
