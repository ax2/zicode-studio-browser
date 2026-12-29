import { afterEach, expect, it, vi } from "vitest";
import { showBrowserReader } from "./browser-reader.js";

afterEach(() => {
  document.querySelector(".browser-reader-dialog")?.remove();
});

function openArticle() {
  const url = "https://docs.example/river";
  const link = (text, fragment) => ({
    kind: "paragraph", text, links: [{ start: 0, end: text.length, url: `${url}#${fragment}` }],
  });
  const open = vi.fn();
  const show = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "showModal");
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true, value() { this.open = true; },
  });
  try {
    showBrowserReader({ url, blocks: [
      link("ferry", "ferry"), { kind: "h2", text: "Ferry times", fragment: "ferry" },
      link("weekend", "weekend"), { kind: "h2", text: "Weekend", fragment: "weekend" },
    ] }, vi.fn(), {}, open);
  } finally {
    if (show) Object.defineProperty(HTMLDialogElement.prototype, "showModal", show);
    else delete HTMLDialogElement.prototype.showModal;
  }
  const dialog = document.querySelector(".browser-reader-dialog");
  const region = dialog.querySelector(".browser-reader-scroll");
  const [first, second] = region.querySelectorAll(".browser-reader-link");
  const [ferry, weekend] = region.querySelectorAll("h2");
  const [back, , larger] = dialog.querySelectorAll("header button");
  const viewport = { top: 50, height: 634 };
  Object.defineProperty(region, "clientHeight", { get: () => viewport.height });
  region.getBoundingClientRect = () => viewport;
  function place(element, start, height = 25) {
    element.getBoundingClientRect = () => ({ top: viewport.top + start - region.scrollTop, height });
  }
  place(first, 1228);
  place(ferry, 2300);
  place(second, 2410);
  place(weekend, 3100);
  region.scrollTop = 924;
  return { first, second, back, larger, region, viewport, place, open };
}

it("keeps the source link at the same viewport offset after a reader reflow", () => {
  const { first, back, larger, region, viewport, place, open } = openArticle();
  first.click();
  larger.click();
  larger.click();
  viewport.top = 70;
  place(first, 1830, 31);
  back.click();
  expect(region.scrollTop).toBe(1526);
  expect(document.activeElement).toBe(first);
  expect(back.hidden).toBe(true);
  expect(open).not.toHaveBeenCalled();
});

it("restores each source offset independently after consecutive fragment jumps", () => {
  const { first, second, back, region, place } = openArticle();
  first.click();
  second.click();
  place(first, 1600);
  place(second, 3180);
  back.click();
  expect(region.scrollTop).toBe(3070);
  expect(document.activeElement).toBe(second);
  expect(back.hidden).toBe(false);
  place(first, 1010);
  back.click();
  expect(region.scrollTop).toBe(706);
  expect(document.activeElement).toBe(first);
  expect(back.hidden).toBe(true);
});

it.each([128, 24])("brings the source into a shorter %i px reader viewport", height => {
  const { first, back, viewport } = openArticle();
  first.click();
  viewport.height = height;
  back.click();
  const link = first.getBoundingClientRect();
  expect(link.top).toBeGreaterThanOrEqual(viewport.top);
  expect(link.top + Math.min(height, link.height)).toBeLessThanOrEqual(viewport.top + height);
  expect(document.activeElement).toBe(first);
});

it("retains the exact scroll position when the article layout is unchanged", () => {
  const { first, back, region } = openArticle();
  first.click();
  back.click();
  expect(region.scrollTop).toBe(924);
  expect(document.activeElement).toBe(first);
});
