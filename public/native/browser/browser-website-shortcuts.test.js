import { fireEvent, getByRole, waitFor } from "@testing-library/dom";
import { afterEach, expect, it, vi } from "vitest";
import { getLocale, setLocale, t } from "../../i18n.js";
import { createBrowserNewTabShortcuts } from "./browser-new-tab-shortcuts.js";
import { createBrowserOptions } from "./browser-options.js";

const originalLocale = getLocale();
afterEach(() => { document.body.replaceChildren(); setLocale(originalLocale); });

const site = (i, path = String(i)) => ({
  id: String(i), title: `Site ${i}`, shortcut: true,
  url: new URL(path, "https://docs.example/").href,
});
const first = { ...site(1, "设计/指南"), title: "Reference" };
const second = { ...site(2, "设计/手册"), title: "Reference" };
const last = { ...site(25, "项目/首页?tag=2#read"), title: "List <end>" };
const items = [first, second, ...Array.from({ length: 22 }, (_, i) => site(i + 3)), last];
const regular = { ...site(26), shortcut: false };

function menuWith({ list = async () => items, available = () => true } = {}) {
  const open = vi.fn(), report = vi.fn();
  const menu = createBrowserOptions(document.createElement("select"), vi.fn(), {
    websiteShortcuts: { list, available, open, report },
  });
  document.body.append(menu);
  menu.open = true;
  return { host: menu, open, report };
}

function newTabWith(bookmarks = items, list = async () => ({ revision: 1, bookmarks: [regular, ...bookmarks] })) {
  const host = document.createElement("div");
  document.body.append(host);
  const open = vi.fn(), manage = vi.fn(), add = vi.fn();
  const tab = createBrowserNewTabShortcuts({ list, open, manage, add, onChange: () => tab.show(host) });
  tab.select("blank");
  return { host, open, manage, add, tab };
}

const key = (node, value, extra = {}) => fireEvent.keyDown(node, { key: value, ...extra });
const byName = (host, name) => getByRole(host, "button", { name: t(name) });
const ready = async (host, selector) => {
  const buttons = () => [...host.querySelectorAll(selector)];
  await waitFor(() => expect(buttons().length).toBeGreaterThan(0));
  return buttons;
};

it("changes shortcut controls in place without translating a bookmark title or changing the search", async () => {
  setLocale("zh-CN");
  const named = { ...first, title: "Bookmarks" };
  const { host, open } = newTabWith([named, ...items.slice(1)]);
  const buttons = await ready(host, ".browser-shortcut-link");
  const search = host.querySelector(".browser-shortcut-search");
  fireEvent.input(search, { target: { value: "Book" } });
  const match = buttons()[0];
  for (const locale of ["en", "zh-CN"]) {
    setLocale(locale);
    expect(search.placeholder).toBe(t("Search website shortcuts"));
    expect(search.value).toBe("Book");
    expect(buttons()).toEqual([match]);
    expect(match.querySelector("strong").textContent).toBe("Bookmarks");
    expect(byName(host, "Next shortcuts").disabled).toBe(true);
    expect(host.querySelector(".browser-shortcut-empty").textContent).toBe(t("No matching website shortcuts"));
  }
  match.click();
  expect(open).toHaveBeenCalledWith(named, "blank");
});

for (const [scope, create, selector, limit] of [
  ["menu", menuWith, ".browser-site-shortcut", 6],
  ["new tab", newTabWith, ".browser-new-tab-shortcut-grid button", 12],
]) {
  it(`${scope} shows bounded, distinguishable links and only opens the selected original URL`, async () => {
    const { host, open } = create();
    const buttons = await ready(host, selector);
    expect(buttons()).toHaveLength(limit);
    expect(buttons()[0].textContent).toContain("docs.example/设计/指南");
    expect(buttons()[1].textContent).toContain("docs.example/设计/手册");
    const search = getByRole(host, "searchbox", { name: t("Search website shortcuts") });
    const type = value => fireEvent.input(search, { target: { value } });
    const stale = buttons()[0];
    type("site 26");
    expect(buttons()).toHaveLength(0);
    expect(host.textContent).toContain(t("No matching website shortcuts"));
    type(" 设计/手册 ");
    expect(buttons().map(b => b.title)).toEqual([second.url]);
    type(first.url);
    expect(buttons().map(b => b.title)).toEqual([first.url]);
    type("LiST <end>");
    expect(buttons().map(b => b.title)).toEqual([last.url]);
    expect(buttons()[0].querySelector("end")).toBeNull();
    stale.click();
    expect(open).not.toHaveBeenCalled();
    key(search, "Enter", { isComposing: true });
    key(search, "Enter", { keyCode: 229 });
    expect(open).not.toHaveBeenCalled();
    key(search, "ArrowDown");
    expect(document.activeElement).toBe(buttons()[0]);
    buttons()[0].click();
    expect(open).toHaveBeenCalledTimes(1);
    expect(open.mock.calls[0]).toEqual(scope === "menu" ? [last] : [last, "blank"]);
    if (scope === "menu") expect(host.open).toBe(false);
  });

  it(`${scope} keeps keyboard focus on live results across pages, boundaries and filtering`, async () => {
    const { host, open } = create();
    const buttons = await ready(host, selector);
    const prev = byName(host, "Previous shortcuts");
    const next = byName(host, "Next shortcuts");
    expect(prev.disabled).toBe(true);
    next.click();
    expect(buttons()[0].title).toBe(items[limit].url);
    prev.click();
    buttons()[0].focus();
    key(document.activeElement, "End");
    expect(document.activeElement.title).toBe(last.url);
    expect(next.disabled).toBe(true);
    key(document.activeElement, "PageUp");
    expect(document.activeElement).toBe(buttons()[0]);
    expect(buttons()[0].title).toBe(items[24 - limit].url);
    key(document.activeElement, "PageDown");
    expect(document.activeElement.title).toBe(last.url);
    key(document.activeElement, "Home");
    expect(document.activeElement.title).toBe(first.url);
    const search = getByRole(host, "searchbox");
    fireEvent.input(search, { target: { value: "项目" } });
    expect(buttons()[0].title).toBe(last.url);
    fireEvent.input(search, { target: { value: "" } });
    expect(buttons()).toHaveLength(limit);
    expect(buttons()[0].title).toBe(first.url);
    expect(open).not.toHaveBeenCalled();
  });
}

it("keeps a small list compact and retains add and all-bookmark actions on the new tab", async () => {
  const { host, add, manage, tab } = newTabWith([first, second]);
  await ready(host, ".browser-new-tab-shortcut-grid button");
  expect(host.querySelector("input")).toBeNull();
  byName(host, "Add website shortcut").click();
  expect(add).toHaveBeenCalledWith("blank");
  tab.refresh({ revision: 5, bookmarks: items });
  byName(host, "All bookmarks").click();
  expect(manage).toHaveBeenCalledOnce();
});

it("ignores removed buttons after a confirmed refresh or a switch to another tab", async () => {
  const { host, open, tab } = newTabWith();
  const buttons = await ready(host, ".browser-new-tab-shortcut-grid button");
  const old = buttons()[0];
  tab.refresh({ revision: 8, bookmarks: [second] });
  old.click();
  const renamed = buttons()[0];
  tab.select(null);
  renamed.click();
  expect(open).not.toHaveBeenCalled();
});

it("refuses an old menu action after closing or entering a restricted view", async () => {
  let allowed = true;
  const { host, open } = menuWith({ available: () => allowed });
  const buttons = await ready(host, ".browser-site-shortcut");
  const previous = buttons()[0];
  allowed = false;
  previous.click();
  expect(open).not.toHaveBeenCalled();
  allowed = true;
  host.open = false;
  previous.click();
  expect(open).not.toHaveBeenCalled();
});

it("clears previous results on reopen and reports a failed read without leaving old links", async () => {
  const list = vi.fn().mockResolvedValueOnce(items).mockRejectedValueOnce(new Error("unavailable"));
  const { host, report, open } = menuWith({ list });
  const buttons = await ready(host, ".browser-site-shortcut");
  const previous = buttons()[0];
  host.open = false;
  await waitFor(() => expect(buttons()).toHaveLength(0));
  host.open = true;
  await waitFor(() => expect(report).toHaveBeenCalledOnce());
  expect(buttons()).toHaveLength(0);
  previous.click();
  expect(open).not.toHaveBeenCalled();
});

it("does not replace a refreshed menu with a late response from the previous opening", async () => {
  let finish;
  const initial = new Promise(resolve => { finish = resolve; });
  const list = vi.fn().mockReturnValueOnce(initial).mockResolvedValueOnce([last]);
  const { host } = menuWith({ list });
  await waitFor(() => expect(list).toHaveBeenCalledOnce());
  host.open = false;
  fireEvent(host, new Event("toggle"));
  host.open = true;
  const buttons = await ready(host, ".browser-site-shortcut");
  finish([first]);
  await initial;
  expect(buttons().map(button => button.title)).toEqual([last.url]);
  expect(host.querySelector(".browser-shortcut-search")).toBeNull();
});

it("does not mount more shortcuts or pagination controls as the collection grows", async () => {
  const large = Array.from({ length: 5000 }, (_, i) => site(i));
  const { host, open } = newTabWith(large);
  const buttons = await ready(host, ".browser-new-tab-shortcut-grid button");
  expect(buttons()).toHaveLength(12);
  expect(host.querySelectorAll(".browser-shortcut-pager button")).toHaveLength(2);
  key(buttons()[0], "End");
  expect(buttons()).toHaveLength(8);
  expect(document.activeElement.title).toBe(large.at(-1).url);
  const search = getByRole(host, "searchbox");
  fireEvent.input(search, { target: { value: "Site 4987" } });
  expect(buttons().map(button => button.title)).toEqual([large[4987].url]);
  expect(open).not.toHaveBeenCalled();
});
