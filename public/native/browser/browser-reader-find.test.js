import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, getByRole } from "@testing-library/dom";
import { getLocale, setLocale, t } from "../../i18n.js";
import { showBrowserReader } from "./browser-reader.js";

const original = getLocale();
const methods = ["showModal", "close"].map(name => [name, Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, name)]);
const page = { title: "Trip", url: "https://example.test/hidden-address", truncated: true, blocks: [
  { kind: "paragraph", text: "İ Go to the Ferry. Ferry!", links: [{ start: 8, end: 17, url: "https://example.test/hidden-address#dock" }] },
  { kind: "h2", text: "码头", fragment: "dock" },
  { kind: "bullet", text: "ferry [a+b] 码头" },
  { kind: "bullet", text: "ferry" },
  { kind: "code", text: "Open Read 码头" },
] };
let highlights;
beforeEach(() => {
  setLocale("en");
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value() { this.open = true; } });
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    configurable: true, value() { this.open = false; this.dispatchEvent(new Event("close")); },
  });
  highlights = new Map();
  vi.stubGlobal("CSS", { ...globalThis.CSS, highlights });
  vi.stubGlobal("Highlight", class extends Set { constructor(...ranges) { super(ranges); } });
});
afterEach(() => {
  document.querySelector(".browser-reader-dialog[open]")?.close();
  window.getSelection().removeAllRanges();
  for (const [name, descriptor] of methods) {
    if (descriptor) Object.defineProperty(HTMLDialogElement.prototype, name, descriptor);
    else delete HTMLDialogElement.prototype[name];
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  setLocale(original);
});

function open(source = page) {
  const leave = vi.fn(), navigate = vi.fn();
  const reader = showBrowserReader(source, leave, {}, navigate);
  const dialog = document.querySelector(".browser-reader-dialog");
  const region = getByRole(dialog, "region");
  const toggle = getByRole(dialog, "button", { name: t("Find in article") });
  const input = dialog.querySelector('input[type="search"]');
  const count = dialog.querySelector(".browser-find-count");
  const type = value => fireEvent.input(input, { target: { value } });
  const action = key => getByRole(dialog, "button", { name: t(key) });
  const active = () => [...highlights.get("browser-reader-current") ?? []][0];
  return { dialog, region, toggle, input, type, action, count, active, reader, leave, navigate };
}
const shortcut = (node, extra) => fireEvent.keyDown(node, { key: "f", ctrlKey: true, ...extra });

it("finds literal text across inline links without changing the article or opening a page", () => {
  const { dialog, region, input, type, count, active, navigate } = open();
  const article = dialog.querySelector("article"), link = article.querySelector("button");
  const html = article.innerHTML;
  const selection = window.getSelection();
  selection.setBaseAndExtent(link.firstChild, 6, link.firstChild, 1);
  expect(shortcut(region)).toBe(false);
  expect(document.activeElement).toBe(input);
  type("to the Ferry.");
  expect(count.textContent).toBe("1 / 1");
  expect(active().toString()).toBe("to the Ferry.");
  expect(active().startContainer).toBe(link.previousSibling);
  expect(active().endContainer).toBe(link.nextSibling);
  type("[a+b]");
  expect(active().toString()).toBe("[a+b]");
  type("Trip");
  expect(active().toString()).toBe("Trip");
  for (const value of ["hidden-address", "Reading mode", "Page content was shortened", "码头ferry", "码头 ferry"]) {
    type(value);
    expect(count.textContent).toBe("No matches");
    expect(active()).toBeUndefined();
  }
  type("");
  expect(count.textContent).toBe("");
  fireEvent.keyDown(input, { key: "Escape" });
  expect(article.innerHTML).toBe(html);
  expect(selection.toString()).toBe("he Fe");
  expect(selection.anchorOffset).toBe(6);
  expect(navigate).not.toHaveBeenCalled();
});

it("cycles in both directions and respects match case and focused toolbar buttons", () => {
  const { toggle, input, type, count, action, active } = open();
  toggle.click();
  type("ferry");
  expect(active().toString()).toBe("Ferry");
  expect(count.textContent).toBe("1 / 4");
  fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
  expect(count.textContent).toBe("4 / 4");
  expect(active().toString()).toBe("ferry");
  action("Next match").click();
  expect(count.textContent).toBe("1 / 4");
  fireEvent.keyDown(input, { key: "Enter" });
  expect(count.textContent).toBe("2 / 4");
  const previous = action("Previous match");
  expect(fireEvent.keyDown(previous, { key: "Enter" })).toBe(true);
  previous.click();
  expect(count.textContent).toBe("1 / 4");
  action("Match case").click();
  expect(count.textContent).toBe("1 / 2");
  expect(active().toString()).toBe("ferry");
  type("FERRY");
  expect(count.textContent).toBe("No matches");
  expect(previous.disabled).toBe(true);
});

it("preserves the query, match, labels and focus across locale changes and ignores composition", () => {
  setLocale("zh-CN");
  const { region, toggle, input, type, count, active } = open();
  for (const extra of [{ isComposing: true }, { keyCode: 229 }, { shiftKey: true }, { altKey: true }]) {
    expect(shortcut(region, extra)).toBe(true);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
  }
  shortcut(region);
  fireEvent.compositionStart(input);
  type("码");
  fireEvent.keyDown(input, { key: "Enter" });
  expect(count.textContent).toBe("");
  type("码头");
  fireEvent.compositionEnd(input);
  expect(count.textContent).toBe("1 / 3");
  fireEvent.keyDown(input, { key: "Enter" });
  input.setSelectionRange(0, 1, "backward");
  for (const locale of ["en", "zh-CN"]) {
    setLocale(locale);
    expect(getByRole(document.body, "searchbox", { name: t("Find in article") })).toBe(input);
    expect(input.placeholder).toBe(t("Find in article"));
    expect(toggle.title).toContain(t("Find in article"));
    expect(document.activeElement).toBe(input);
    expect([input.value, input.selectionStart, input.selectionEnd]).toEqual(["码头", 0, 1]);
    expect(count.textContent).toBe("2 / 3");
    expect(active().toString()).toBe("码头");
  }
  type("Other");
  setLocale("en");
  expect(count.textContent).toBe("No matches");
});

it("reveals the current line, dismisses search before the reader, and discards transient state", () => {
  const { region, toggle, dialog, input, type, reader, leave } = open();
  const bounds = Object.getOwnPropertyDescriptor(Range.prototype, "getBoundingClientRect");
  Object.defineProperty(Range.prototype, "getBoundingClientRect", {
    configurable: true, value: () => ({ top: 650, bottom: 670, height: 20 }),
  });
  try {
    vi.spyOn(region, "getBoundingClientRect").mockReturnValue({ top: 50, bottom: 250, height: 200 });
    Object.defineProperty(region, "clientHeight", { value: 200 });
    shortcut(region);
    type("ferry");
    expect(region.scrollTop).toBeGreaterThan(400);
    const position = region.scrollTop;
    expect(fireEvent.keyDown(input, { key: "Escape" })).toBe(false);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(dialog.open).toBe(true);
    expect(leave).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(region);
    expect(region.scrollTop).toBe(position);
    expect(highlights.size).toBe(0);
    toggle.focus();
    toggle.click();
    expect(input.value).toBe("");
    type("码头");
    expect(highlights.size).toBeGreaterThan(0);
    reader.close();
    expect(highlights.size).toBe(0);
    expect(leave).toHaveBeenCalledOnce();
    expect(leave.mock.calls[0][0]).not.toHaveProperty("query");
    const next = open();
    shortcut(next.region);
    expect(next.input.value).toBe("");
    expect(next.count.textContent).toBe("");
  } finally {
    if (bounds) Object.defineProperty(Range.prototype, "getBoundingClientRect", bounds);
    else delete Range.prototype.getBoundingClientRect;
  }
});

it("keeps the current result visible on reflow until the reader scrolls away", () => {
  let resize;
  vi.stubGlobal("ResizeObserver", class {
    constructor(update) { resize = update; }
    observe() {}
    disconnect() {}
  });
  const { region, type, count } = open();
  let height = 360, width = 320;
  Object.defineProperties(region, { clientWidth: { get: () => width }, clientHeight: { get: () => height } });
  vi.spyOn(region, "getBoundingClientRect").mockImplementation(() => ({ top: 0, bottom: height, height }));
  const original = Object.getOwnPropertyDescriptor(Range.prototype, "getBoundingClientRect");
  Object.defineProperty(Range.prototype, "getBoundingClientRect", {
    configurable: true, value: () => ({ top: 280 - region.scrollTop, bottom: 300 - region.scrollTop, height: 20 }),
  });
  try {
    shortcut(region);
    type("ferry");
    expect(region.scrollTop).toBe(0);
    height = 340;
    region.scrollTop = 12;
    fireEvent.scroll(region);
    resize();
    width = 560;
    height = 140;
    resize();
    expect(region.scrollTop).toBeGreaterThanOrEqual(160);
    expect(region.scrollTop).toBeLessThanOrEqual(280);
    region.scrollTop = 740;
    fireEvent.scroll(region);
    width = 520;
    resize();
    expect(region.scrollTop).toBe(740);
    expect(count.textContent).toBe("1 / 4");
  } finally {
    if (original) Object.defineProperty(Range.prototype, "getBoundingClientRect", original);
    else delete Range.prototype.getBoundingClientRect;
  }
});

it("preserves a newer article selection and leaves unrelated highlights alone", () => {
  const unrelated = new Highlight();
  highlights.set("other-surface", unrelated);
  const { region, type, input, dialog, reader } = open();
  const first = region.querySelector("button").firstChild;
  const second = region.querySelector("h2").firstChild;
  const selection = window.getSelection();
  selection.setBaseAndExtent(first, 4, first, 0);
  shortcut(region);
  type("码头");
  fireEvent.pointerDown(region);
  selection.setBaseAndExtent(second, 0, second, 2);
  shortcut(region);
  type("Trip");
  expect(fireEvent(dialog, new Event("cancel", { cancelable: true }))).toBe(false);
  expect(dialog.open).toBe(true);
  expect(input.value).toBe("");
  expect(selection.toString()).toBe("码头");
  expect(selection.anchorNode).toBe(second);
  expect(highlights.size).toBe(1);
  expect(highlights.get("other-surface")).toBe(unrelated);
  reader.close();
  expect(highlights.get("other-surface")).toBe(unrelated);
});
