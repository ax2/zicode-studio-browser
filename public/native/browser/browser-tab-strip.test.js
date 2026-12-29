import { afterEach, expect, it, vi } from "vitest";
import { fireEvent } from "@testing-library/dom";
import { createBrowserTabStrip } from "./browser-tab-strip.js";

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

function mount({ frame = 266, pins = 4, widths = [72, 72, 72, 72, 72] } = {}) {
  let resized;
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback) { resized = callback; }
    observe() {}
  });
  const host = document.createElement("div");
  host.className = "browser-tabs";
  host.style.columnGap = "2px";
  const strip = createBrowserTabStrip(host, document.createElement("button"));
  document.body.append(strip.element);
  const [left, right] = strip.element.querySelectorAll(".browser-tabs-arrow");
  let content = 0;
  const rows = [...Array(pins).fill(34), ...widths].map((width, index) => {
    const row = document.createElement("div");
    const pinned = index < pins;
    row.className = "browser-tab";
    row.dataset.browserTabId = String(index);
    row.toggleAttribute("data-pinned", pinned);
    row.style.minWidth = `${width}px`;
    const tab = document.createElement("button");
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-selected", String(index === pins + widths.length - 1));
    const close = document.createElement("button");
    close.className = "browser-tab-close";
    row.append(tab, close);
    host.append(row);
    const start = content;
    content += width + 2;
    row.getBoundingClientRect = () => {
      const x = start - (pinned && !host.hasAttribute("data-scroll-pins") ? 0 : host.scrollLeft);
      return { left: x, right: x + width, width };
    };
    return row;
  });
  let scroll = 0;
  Object.defineProperty(strip.element, "clientWidth", { get: () => frame });
  Object.defineProperties(host, {
    clientWidth: { get: () => frame - (left.hidden ? 0 : 76) },
    scrollWidth: { get: () => Math.max(content - 2, host.clientWidth) },
    scrollLeft: {
      get: () => scroll,
      set: value => { scroll = Math.max(0, Math.min(value, host.scrollWidth - host.clientWidth)); },
    },
  });
  host.getBoundingClientRect = () => ({ left: 0, right: host.clientWidth, width: host.clientWidth });
  host.scrollBy = ({ left: dx }) => { host.scrollLeft += dx; };
  const resize = width => { frame = width; host.scrollLeft = scroll; resized(); };
  const visible = () => {
    const start = host.hasAttribute("data-scroll-pins") ? 0 : pins * 36;
    return rows.filter((row, index) => {
      const rect = row.getBoundingClientRect();
      return rect.left >= (index < pins ? 0 : start) && rect.right <= host.clientWidth;
    });
  };
  strip.refresh(true);
  return { ...strip, host, rows, left, right, resize, visible };
}

it("scrolls pins with the strip only while they would obscure a tab, including on keyboard wrap", () => {
  const { host, rows, focusTab, resize, visible } = mount();
  expect(visible()).toContain(rows.at(-1));
  focusTab("8");
  const current = () => document.activeElement.closest(".browser-tab");
  for (const [key, index] of [["ArrowLeft", 7], ["Home", 0], ["ArrowLeft", 8], ["ArrowRight", 0], ["End", 8]]) {
    fireEvent.keyDown(document.activeElement, { key });
    expect(current()).toBe(rows[index]);
    expect(visible()).toContain(current());
  }
  focusTab("5", ".browser-tab-close");
  const close = document.activeElement;
  resize(336);
  expect(host.hasAttribute("data-scroll-pins")).toBe(false);
  expect(visible()).toEqual(expect.arrayContaining([...rows.slice(0, 4), rows[5]]));
  resize(266);
  expect(visible()).toContain(rows[5]);
  expect(document.activeElement).toBe(close);
  expect(host.querySelectorAll("[data-pinned]")).toHaveLength(4);
  expect(host.querySelector('[aria-selected="true"]').parentElement).toBe(rows[8]);
});

it("uses the widest actual row minimum and restores the fixed area at the exact fit", () => {
  const { host, rows, focusTab, resize, visible, left, right } = mount({ frame: 336, widths: [72, 144, 72, 144] });
  expect(visible()).toContain(rows[7]);
  focusTab("5");
  expect(visible()).toContain(rows[5]);
  resize(364);
  expect(host.hasAttribute("data-scroll-pins")).toBe(false);
  expect(visible()).toContain(rows[5]);
  resize(800);
  expect(left.hidden && right.hidden).toBe(true);
  expect(visible()).toEqual(rows);
});

it.each([296, 336, 266])("shows every ordinary tab when paging both ways at frame width %i", frame => {
  const { host, left, right, rows, visible } = mount({ frame });
  for (const arrow of [left, right]) {
    const seen = new Set(visible());
    for (let i = 0; i < rows.length && !arrow.disabled; i++) {
      const previous = host.scrollLeft;
      arrow.click();
      expect(host.scrollLeft).not.toBe(previous);
      for (const row of visible()) seen.add(row);
    }
    expect(arrow.disabled).toBe(true);
    expect(seen.size).toBe(rows.length);
  }
});

it("keeps the vertical layout independent and leaves page focus alone on resize", () => {
  const { host, left, right, resize } = mount();
  const page = document.createElement("button");
  document.body.append(page);
  page.focus();
  host.setAttribute("aria-orientation", "vertical");
  resize(96);
  expect(host.hasAttribute("data-scroll-pins")).toBe(false);
  expect(left.hidden && right.hidden).toBe(true);
  expect(document.activeElement).toBe(page);
});
