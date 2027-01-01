import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, getByRole, waitFor } from "@testing-library/dom";
import { showBrowserTabSearch } from "./browser-tab-search.js";
import { getLocale, setLocale, t, translateDocument } from "../../i18n.js";

const originalLocale = getLocale();

const descriptors = ["showModal", "close"].map(name => [name, Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, name)]);
afterEach(() => {
  document.body.replaceChildren();
  setLocale(originalLocale);
  for (const [name, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(HTMLDialogElement.prototype, name, descriptor);
    else delete HTMLDialogElement.prototype[name];
  }
});

function mockDialog() {
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value() { this.open = true; } });
  Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value() {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  } });
}

it.each([false, true])("reveals the focused match on resize without selecting or stealing focus (closed: %s)", closed => {
  mockDialog();
  const observe = vi.fn(), disconnect = vi.fn(), onSelect = vi.fn();
  let resize;
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback) { resize = callback; }
    observe = observe;
    disconnect = disconnect;
  });
  try {
    const dialog = showBrowserTabSearch({
      closed, onSelect, onClose: vi.fn(), getActive: () => "a", getIcon: () => undefined,
      getTabs: () => ["a", "b"].map(id => ({ id, title: "Docs", url: `https://docs.example/${id}` })),
    });
    const input = getByRole(dialog, "searchbox");
    const results = dialog.querySelector(".browser-tab-search-results");
    expect(observe).toHaveBeenCalledWith(results);
    const [first, last] = results.children;
    first.scrollIntoView = vi.fn();
    last.scrollIntoView = vi.fn();
    last.focus();
    resize();
    expect(last.scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: "nearest", inline: "nearest" });
    expect(document.activeElement).toBe(last);
    input.focus();
    fireEvent.input(input, { target: { value: "missing" } });
    resize();
    expect(document.activeElement).toBe(input);
    expect(first.scrollIntoView).not.toHaveBeenCalled();
    expect(last.scrollIntoView).toHaveBeenCalledTimes(1);
    dialog.close();
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(onSelect).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});

it.each([
  ["about:blank", "blank"],
  [`说明 ${t("Local document")}`, "text"],
  [`说明 ${t("Local PDF")}`, "pdf"],
])("keeps local files out of placeholder matches and selects %s by ID", async (query, expected) => {
  mockDialog();
  const onSelect = vi.fn(), onClose = vi.fn();
  const doc = document.createElement("pre");
  doc.textContent = "synthetic-content";
  const tabs = [
    { id: "text", title: "说明.txt", url: "about:blank", localDocument: doc },
    { id: "pdf", title: "说明.pdf", url: "https://studio-local-pdf.invalid/internal-fixture", localPdf: true },
    { id: "blank", title: "New tab", url: "about:blank" },
    { id: "unnamed", title: "https://studio-local-pdf.invalid/internal-fixture", url: "https://studio-local-pdf.invalid/internal-fixture", localPdf: true },
  ];
  const dialog = showBrowserTabSearch({
    getTabs: () => tabs, getActive: () => "text", getIcon: () => undefined, onSelect, onClose,
  });
  const input = getByRole(dialog, "searchbox");
  const results = () => [...dialog.querySelectorAll(".browser-tab-search-result")];
  const filter = value => fireEvent.input(input, { target: { value } });
  translateDocument(dialog);
  const [text, pdf, blank, unnamed] = results();
  expect(text.getAttribute("aria-current")).toBe("true");
  for (const [row, label] of [[text, t("Local document")], [pdf, t("Local PDF")]]) {
    expect(row.querySelector(".browser-tab-search-url").textContent).toBe(label);
    expect(row.title).toContain(label);
    expect(row.outerHTML).not.toMatch(/about:blank|studio-local-pdf|internal-fixture|synthetic-content/);
  }
  expect(blank.title).toBe("about:blank");
  expect(unnamed.title).toBe(`${t("Untitled")}\n${t("Local PDF")}`);
  expect(unnamed.outerHTML).not.toContain("studio-local-pdf");
  for (const absent of ["studio-local-pdf", "internal-fixture", "synthetic-content"]) {
    filter(absent);
    expect(results()).toHaveLength(0);
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSelect).not.toHaveBeenCalled();
  }
  filter(query);
  expect(results()).toHaveLength(1);
  const position = tabs.findIndex(tab => tab.id === expected) + 1;
  expect(results()[0].querySelector(".browser-tab-search-position").textContent).toBe(String(position));
  fireEvent.keyDown(input, { key: "Enter" });
  await waitFor(() => expect(onClose).toHaveBeenCalledWith(expected));
  expect(onSelect).toHaveBeenCalledExactlyOnceWith(expected);
  expect(tabs[0].localDocument).toBe(doc);
  expect(tabs[1].url).toBe("https://studio-local-pdf.invalid/internal-fixture");
});

it.each(["zh-CN", "en"])("refreshes local type labels and fallback names in place from %s", async initial => {
  mockDialog();
  setLocale(initial);
  const onSelect = vi.fn(), onClose = vi.fn();
  const doc = document.createElement("pre");
  doc.textContent = "sample preview";
  const url = "https://studio-local-pdf.invalid/test";
  const tabs = [
    { id: "a", title: "Close", localDocument: doc, url: "about:blank" },
    { id: "b", title: "Untitled", localPdf: true, url },
    { id: "c", title: url, localPdf: true, url },
  ];
  const dialog = showBrowserTabSearch({
    getTabs: () => tabs, getActive: () => "b", getIcon: () => undefined, onSelect, onClose,
  });
  const input = getByRole(dialog, "searchbox");
  const rows = () => [...dialog.querySelectorAll(".browser-tab-search-result")];
  const [text, pdf, unnamed] = rows();
  pdf.focus();
  for (const locale of [initial === "en" ? "zh-CN" : "en", initial]) {
    setLocale(locale);
    expect(document.activeElement).toBe(pdf);
    for (const [button, name, type] of [
      [text, "Close", t("Local document")], [pdf, "Untitled", t("Local PDF")],
      [unnamed, t("Untitled"), t("Local PDF")],
    ]) {
      expect(button.title).toBe(`${name}\n${type}`);
      expect(button.querySelector(".browser-tab-search-title").textContent).toBe(name);
      expect(button.querySelector(".browser-tab-search-url").textContent).toBe(type);
    }
    expect(dialog.textContent).not.toMatch(/sample preview|about:blank|studio-local-pdf/);
    expect(onSelect).not.toHaveBeenCalled();
  }
  fireEvent.input(input, { target: { value: t("Local PDF") } });
  expect(rows()).toHaveLength(2);
  const [chosen] = rows();
  chosen.focus();
  const filter = input.value;
  setLocale(initial === "en" ? "zh-CN" : "en");
  expect(input.value).toBe(filter);
  expect(document.activeElement).toBe(chosen);
  expect(chosen.title).toBe(`Untitled\n${t("Local PDF")}`);
  chosen.click();
  await waitFor(() => expect(onClose).toHaveBeenCalledExactlyOnceWith("b"));
  const lastTitle = chosen.title;
  setLocale(initial);
  expect(chosen.title).toBe(lastTitle);
  expect(onSelect).toHaveBeenCalledExactlyOnceWith("b");
});

it("filters across title and address and switches by the exact tab identity", async () => {
  mockDialog();
  const onSelect = vi.fn().mockResolvedValue(undefined), onClose = vi.fn();
  const dialog = showBrowserTabSearch({
    getTabs: () => [
      { id: "first", title: "文档", url: "https://alpha.example.org/" },
      { id: "second", title: "文档", url: "https://beta.example.org/" },
    ],
    getActive: () => "first", getIcon: () => undefined, onSelect, onClose,
  });
  const input = getByRole(dialog, "searchbox");
  expect(document.activeElement).toBe(input);
  expect(dialog.querySelector("[aria-current]")?.title).toBe("https://alpha.example.org/");
  fireEvent.input(input, { target: { value: "absent" } });
  expect(getByRole(dialog, "status").textContent).toBe(t("No matching tabs"));
  fireEvent.keyDown(input, { key: "Enter" });
  expect(onSelect).not.toHaveBeenCalled();
  fireEvent.input(input, { target: { value: "文档 BETA" } });
  const target = dialog.querySelector(".browser-tab-search-result");
  fireEvent.keyDown(input, { key: "ArrowDown" });
  expect(document.activeElement).toBe(target);
  fireEvent.keyDown(target, { key: "ArrowUp" });
  expect(document.activeElement).toBe(input);
  fireEvent.keyDown(input, { key: "Enter" });
  await waitFor(() => expect(onClose).toHaveBeenCalledWith("second"));
  expect(onSelect).toHaveBeenCalledExactlyOnceWith("second");
});

it.each([false, true])("preserves original titles and groups through a translated lookup (closed: %s)", async closed => {
  mockDialog();
  const onSelect = vi.fn();
  const url = "https://docs.example/guide";
  const dialog = showBrowserTabSearch({
    closed, onSelect, onClose: vi.fn(), getActive: () => "a", getIcon: () => undefined,
    getTabs: () => [
      { id: "a", url, title: "Close", group: { id: "first", name: "Open" } },
      { id: "b", url, title: "关闭", group: { id: "second", name: "打开" } },
    ],
  });
  translateDocument(dialog);
  const values = selector => Array.from(dialog.querySelectorAll(selector), node => node.textContent);
  expect(values(".browser-tab-search-title")).toEqual(["Close", "关闭"]);
  expect(values(".browser-tab-search-group")).toEqual(["Open", "打开"]);
  expect(values(".browser-tab-search-current")).toEqual(closed ? [] : [t("Current")]);
  const input = getByRole(dialog, "searchbox");
  fireEvent.input(input, { target: { value: "open close" } });
  translateDocument(dialog);
  expect(values(".browser-tab-search-position")).toEqual(["1"]);
  expect(dialog.querySelector(".browser-tab-search-group").title).toBe("Open");
  fireEvent.keyDown(input, { key: "Enter" });
  await waitFor(() => expect(onSelect).toHaveBeenCalledWith("a"));
});

it.each([false, true])("keeps group and original position visible after filtering equal titles and URLs (closed: %s)", async closed => {
  mockDialog();
  const onSelect = vi.fn().mockResolvedValue(undefined);
  const common = { title: "Guide", url: "https://docs.example/guide" };
  const dialog = showBrowserTabSearch({
    closed, onSelect, onClose: vi.fn(), getActive: () => closed ? null : "second", getIcon: () => undefined,
    getTabs: () => [
      { ...common, id: "first", group: { id: "a", name: "Travel" } },
      { ...common, id: "second", group: { id: "b", name: "Work" } },
      { ...common, id: "third", group: { id: "c", name: "Work" } },
    ],
  });
  const input = getByRole(dialog, "searchbox");
  const status = getByRole(dialog, "status");
  expect(input.placeholder).toBe(t("Search titles, groups or addresses"));
  expect(dialog.textContent).toContain("Travel");
  expect(status.textContent).toContain("3 / 3");
  if (closed) expect(status.textContent).toContain(t("Newest first"));
  fireEvent.input(input, { target: { value: "work guide" } });
  const rows = [...dialog.querySelectorAll(".browser-tab-search-result")];
  expect(rows).toHaveLength(2);
  expect(status.textContent).toContain("2 / 3");
  expect(rows.map(row => row.querySelector(".browser-tab-search-position").textContent)).toEqual(["2", "3"]);
  expect(rows.map(row => row.querySelector(".browser-tab-search-group").textContent)).toEqual(["Work (1/2)", "Work (2/2)"]);
  expect(rows[0].title).toBe(common.url);
  expect(rows[0].textContent.includes(t("Current"))).toBe(!closed);
  expect(rows[0].hasAttribute("aria-current")).toBe(!closed);
  fireEvent.click(rows[1]);
  await waitFor(() => expect(onSelect).toHaveBeenCalledExactlyOnceWith("third"));
});

it.each([false, true])("keeps the full-list group number after filtering and selects by tab ID (closed: %s)", async closed => {
  mockDialog();
  const onSelect = vi.fn();
  const tabs = ["old", "old", "new"].map((id, i) => ({
    id: String(i), title: "Close", group: { id, name: "Open" }, url: `https://docs.example/${i === 2 ? "manual" : "guide"}`,
  }));
  const dialog = showBrowserTabSearch({
    closed, onSelect, onClose: vi.fn(), getActive: () => "2", getIcon: () => undefined, getTabs: () => tabs,
  });
  const input = getByRole(dialog, "searchbox");
  const groups = () => Array.from(dialog.querySelectorAll(".browser-tab-search-group"), el => el.textContent);
  expect(groups()).toEqual(["Open (1/2)", "Open (1/2)", "Open (2/2)"]);
  fireEvent.input(input, { target: { value: "manual" } });
  translateDocument(dialog);
  expect(groups()).toEqual(["Open (2/2)"]);
  expect(dialog.querySelector(".browser-tab-search-group").title).toBe("Open (2/2)");
  fireEvent.input(input, { target: { value: "Open (2/2)" } });
  expect(groups()).toEqual(["Open (2/2)"]);
  expect(dialog.querySelector(".browser-tab-search-position").textContent).toBe("3");
  fireEvent.keyDown(input, { key: "Enter" });
  await waitFor(() => expect(onSelect).toHaveBeenCalledExactlyOnceWith("2"));
  expect(tabs.map(tab => tab.group.name)).toEqual(["Open", "Open", "Open"]);
});

it.each([false, true])("moves the actual focused result by page and to both ends (closed: %s)", async closed => {
  mockDialog();
  const onSelect = vi.fn().mockResolvedValue(undefined);
  const dialog = showBrowserTabSearch({
    closed, onSelect, onClose: vi.fn(), getActive: () => null, getIcon: () => undefined,
    getTabs: () => Array.from({ length: 12 }, (_, n) => ({
      id: String(n), url: `https://docs.example/${n}`, title: n % 2 ? "Guide" : "Notes",
    })),
  });
  const input = getByRole(dialog, "searchbox");
  const list = dialog.querySelector(".browser-tab-search-results");
  fireEvent.input(input, { target: { value: "Guide" } });
  const buttons = [...list.children];
  expect(buttons).toHaveLength(6);
  Object.defineProperty(list, "clientHeight", { value: 101 });
  for (const [n, button] of buttons.entries()) Object.defineProperty(button, "offsetTop", { value: n * 50 });
  const press = (key, options = {}) => fireEvent.keyDown(document.activeElement, { key, ...options });
  for (const key of ["Home", "End", "PageDown", "PageUp"]) expect(press(key)).toBe(true);
  expect(document.activeElement).toBe(input);
  press("ArrowDown");
  for (const options of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { isComposing: true }, { keyCode: 229 }]) {
    expect(press("End", options)).toBe(true);
    expect(document.activeElement).toBe(buttons[0]);
  }
  for (const [key, position] of [
    ["PageDown", 2], ["PageDown", 4], ["PageDown", 5], ["PageUp", 3],
    ["Home", 0], ["PageUp", 0], ["End", 5],
  ]) {
    expect(press(key)).toBe(false);
    expect(document.activeElement).toBe(buttons[position]);
  }
  expect(onSelect).not.toHaveBeenCalled();
  fireEvent.click(document.activeElement);
  await waitFor(() => expect(onSelect).toHaveBeenCalledExactlyOnceWith("11"));
});

it.each([false, true])("finds a readable path without changing the stored location (closed: %s)", async closed => {
  mockDialog();
  const onSelect = vi.fn().mockResolvedValue(undefined);
  const url = "https://guides.example/%E8%AE%BE%E8%AE%A1/%E6%8C%87%E5%8D%97";
  const tabs = [
    { id: "a", title: "Docs", url, group: { name: "Notes" } },
    { id: "b", title: "Docs", url, group: { name: "Work" } },
    { id: "c", title: "Docs", url: "https://guides.example/%ZZ" },
  ];
  const dialog = showBrowserTabSearch({
    closed, getTabs: () => tabs, onSelect, onClose: vi.fn(), getIcon: () => undefined, getActive: () => null,
  });
  const input = getByRole(dialog, "searchbox");
  const search = value => fireEvent.input(input, { target: { value } });
  search("设计");
  expect(getByRole(dialog, "status").textContent).toContain("2 / 3");
  search("work 指南");
  const result = dialog.querySelector(".browser-tab-search-result");
  expect(result.title).toBe(url);
  expect(result.textContent).toContain("https://guides.example/设计/指南");
  search("WORK %e6%8c%87");
  expect(dialog.querySelectorAll(".browser-tab-search-result")).toHaveLength(1);
  fireEvent.keyDown(input, { key: "Enter" });
  await waitFor(() => expect(onSelect).toHaveBeenCalledExactlyOnceWith("b"));
  expect(tabs[1].url).toBe(url);
});

it.each(["Enter", "ArrowDown", "ArrowUp"])("leaves the IME's trailing %s at the search input", async key => {
  mockDialog();
  const onSelect = vi.fn().mockResolvedValue(undefined);
  const onClose = vi.fn();
  const dialog = showBrowserTabSearch({
    getTabs: () => [
      { id: "first", title: "简介", url: "https://example.test/overview" },
      { id: "second", title: "测试参考", url: "https://example.test/reference" },
    ],
    getActive: () => "first", getIcon: () => undefined, onSelect, onClose,
  });
  const input = getByRole(dialog, "searchbox");
  fireEvent.compositionStart(input);
  fireEvent.input(input, { target: { value: "测试" } });
  fireEvent.compositionEnd(input);
  const phase = { key, keyCode: 229, isComposing: false };
  expect(fireEvent.keyDown(input, phase)).toBe(true);
  expect(onSelect).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(input);

  const match = dialog.querySelector(".browser-tab-search-result");
  fireEvent.keyDown(input, { key: "ArrowDown" });
  expect(document.activeElement).toBe(match);
  fireEvent.keyDown(match, { key: "ArrowUp" });
  expect(document.activeElement).toBe(input);
  fireEvent.keyDown(input, { key: "Enter" });
  await waitFor(() => expect(onClose).toHaveBeenCalledWith("second"));
  expect(onSelect).toHaveBeenCalledExactlyOnceWith("second");
});

it.each([false, true])("cancels a filtered search with one Escape outside composition (closed=%s)", closed => {
  mockDialog();
  const onSelect = vi.fn(), onClose = vi.fn();
  const dialog = showBrowserTabSearch({
    closed, getTabs: () => [{ id: "guide", title: "Guide", url: "https://docs.example" }],
    getActive: () => null, getIcon: () => undefined, onSelect, onClose,
  });
  const input = getByRole(dialog, "searchbox");
  fireEvent.input(input, { target: { value: "Guide" } });
  expect(fireEvent.keyDown(input, { key: "Escape", isComposing: true })).toBe(true);
  expect(fireEvent.keyDown(input, { key: "Escape", keyCode: 229 })).toBe(true);
  expect(dialog.open).toBe(true);
  expect(onClose).not.toHaveBeenCalled();
  expect(fireEvent.keyDown(input, { key: "Escape" })).toBe(false);
  expect(dialog.isConnected).toBe(false);
  expect(onClose).toHaveBeenCalledExactlyOnceWith(undefined);
  expect(onSelect).not.toHaveBeenCalled();
});

it.each(["escape", "cancel", "button", "select"])("releases the lookup before a delayed close event after %s", async action => {
  mockDialog();
  const onClose = vi.fn(), onSelect = vi.fn();
  const open = () => showBrowserTabSearch({
    getTabs: () => [{ id: "guide", title: "Guide", url: "https://docs.example" }],
    getActive: () => null, getIcon: () => undefined, onSelect, onClose,
  });
  const old = open();
  // Chromium clears open now and dispatches close in a later task.
  Object.defineProperty(old, "close", { value() { this.open = false; } });
  const input = getByRole(old, "searchbox");
  fireEvent.input(input, { target: { value: "guide" } });
  if (action === "escape") fireEvent.keyDown(input, { key: "Escape" });
  if (action === "button") fireEvent.click(old.querySelector("footer button"));
  if (action === "cancel") {
    old.querySelector(".browser-tab-search-result").focus();
    old.dispatchEvent(new Event("cancel", { cancelable: true }));
  }
  if (action === "select") {
    fireEvent.keyDown(input, { key: "Enter" });
    await Promise.resolve();
  }
  expect(onClose).toHaveBeenCalledExactlyOnceWith(action === "select" ? "guide" : undefined);
  expect(onSelect).toHaveBeenCalledTimes(action === "select" ? 1 : 0);
  expect(old.open).toBe(false);
  expect(old.isConnected).toBe(false);

  const current = open();
  const next = getByRole(current, "searchbox");
  fireEvent.input(next, { target: { value: "docs" } });
  old.dispatchEvent(new Event("close"));
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(document.activeElement).toBe(next);
  expect(next.value).toBe("docs");
  current.close();
  expect(onClose).toHaveBeenCalledTimes(2);
});

it.each([false, true])("relabels a live lookup without replacing the focused match (closed: %s)", async closed => {
  mockDialog();
  setLocale("zh-CN");
  const onSelect = vi.fn();
  const onClose = vi.fn();
  const tabs = ["one", "two", "three"].map(id => ({
    id, title: "Close", url: "https://docs.example/guide", group: { id, name: "Open" },
  }));
  const dialog = showBrowserTabSearch({
    closed, getTabs: () => tabs, getActive: () => "two", getIcon: () => undefined, onSelect, onClose,
  });
  const search = getByRole(dialog, "searchbox");
  const results = dialog.querySelector(".browser-tab-search-results");
  const status = getByRole(dialog, "status");
  fireEvent.input(search, { target: { value: "docs" } });
  fireEvent.keyDown(search, { key: "ArrowDown" });
  fireEvent.keyDown(document.activeElement, { key: "ArrowDown" });
  const focused = document.activeElement;
  results.scrollTop = 45;
  for (const locale of ["en", "zh-CN", "en"]) {
    setLocale(locale);
    const title = t(closed ? "Search closed tabs" : "Search tabs");
    const hint = t("Search titles, groups or addresses");
    expect(dialog.getAttribute("aria-label")).toBe(title);
    expect(dialog.querySelector("h2").textContent).toBe(title);
    expect(getByRole(dialog, "searchbox", { name: hint })).toBe(search);
    expect(search.placeholder).toBe(hint);
    expect(search.value).toBe("docs");
    expect(dialog.querySelector("footer button").textContent).toBe(t("Close"));
    expect(status.textContent).toBe(closed ? `3 / 3 · ${t("Newest first")}` : "3 / 3");
    expect(document.activeElement).toBe(focused);
    expect(results.scrollTop).toBe(45);
    expect(focused.querySelector(".browser-tab-search-position").textContent).toBe("2");
    expect(focused.querySelector(".browser-tab-search-group").textContent).toBe("Open (2/3)");
    expect(focused.querySelector(".browser-tab-search-title").textContent).toBe("Close");
    expect(focused.querySelector(".browser-tab-search-current")?.textContent).toBe(closed ? undefined : t("Current"));
  }
  expect(onSelect).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  focused.click();
  await waitFor(() => expect(onClose).toHaveBeenCalledExactlyOnceWith("two"));
  expect(onSelect).toHaveBeenCalledExactlyOnceWith("two");
});

it.each([false, true])("keeps text selection through empty and matching lookup states (closed: %s)", closed => {
  mockDialog();
  setLocale("zh-CN");
  const dialog = showBrowserTabSearch({
    closed, getTabs: () => [{ id: "one", title: "Open", url: "https://docs.example/" }],
    getActive: () => "one", getIcon: () => undefined, onSelect: vi.fn(), onClose: vi.fn(),
  });
  const search = getByRole(dialog, "searchbox");
  const status = getByRole(dialog, "status");
  fireEvent.input(search, { target: { value: "Missing" } });
  search.setSelectionRange(1, 6, "backward");
  setLocale("en");
  expect(status.textContent).toBe("No matching tabs");
  expect(document.activeElement).toBe(search);
  expect([search.selectionStart, search.selectionEnd, search.selectionDirection]).toEqual([1, 6, "backward"]);
  fireEvent.input(search, { target: { value: "Open" } });
  setLocale("zh-CN");
  expect(status.textContent).toBe(closed ? "1 / 1 · 最近关闭的在前" : "1 / 1");
  expect(search.value).toBe("Open");
  expect(dialog.querySelector(".browser-tab-search-title").textContent).toBe("Open");
  dialog.close();
});

it("removes a closed result without selecting another tab or losing the query", async () => {
  mockDialog();
  const popup = { id: "popup", title: "Reference popup", url: "https://example.test/popup" };
  const guide = { id: "guide", title: "Reference guide", url: "https://example.test/guide" };
  let tabs = [popup, guide];
  const onSelect = vi.fn().mockRejectedValueOnce(new Error("Browser tab is no longer available")).mockResolvedValueOnce(undefined);
  const onClose = vi.fn();
  const dialog = showBrowserTabSearch({ getTabs: () => tabs, getActive: () => "source", getIcon: () => undefined, onSelect, onClose });
  const input = getByRole(dialog, "searchbox");
  fireEvent.input(input, { target: { value: "Reference" } });
  fireEvent.keyDown(input, { key: "ArrowDown" });
  const closedResult = document.activeElement;
  expect(closedResult.title).toBe(popup.url);

  tabs = [guide];
  fireEvent.click(closedResult);
  await waitFor(() => expect(getByRole(dialog, "status").textContent).toBe(t("Browser tab is no longer available")));
  expect(input.value).toBe("Reference");
  expect(document.activeElement).toBe(input);
  expect([...dialog.querySelectorAll(".browser-tab-search-result")].map(button => button.title)).toEqual([guide.url]);
  expect(onSelect).toHaveBeenCalledExactlyOnceWith("popup");
  expect(onClose).not.toHaveBeenCalled();

  fireEvent.keyDown(input, { key: "Enter" });
  await waitFor(() => expect(onClose).toHaveBeenCalledExactlyOnceWith("guide"));
  expect(onSelect.mock.calls).toEqual([["popup"], ["guide"]]);
});
