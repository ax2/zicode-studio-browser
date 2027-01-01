import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { showBrowserReader } from "./browser-reader.js";

const url = "https://docs.example/guide";
const reference = "https://reading.example/";
const originalShow = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "showModal");

let height, starts;
beforeEach(() => {
  height = 634;
  starts = [1228, 2410, 3510];
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value() {
      this.open = true;
      const region = this.querySelector(".browser-reader-scroll");
      Object.defineProperty(region, "clientHeight", { get: () => height });
      region.getBoundingClientRect = () => ({ top: 50 });
      this.querySelectorAll(".browser-reader-link").forEach((link, index) => {
        link.getBoundingClientRect = () => ({ top: 50 + starts[index] - region.scrollTop, height: 25 });
      });
      this.querySelectorAll("h2").forEach((heading, index) => {
        heading.getBoundingClientRect = () => ({ top: 50 + [2300, 3100][index] - region.scrollTop });
      });
    },
  });
});
afterEach(() => {
  document.querySelector(".browser-reader-dialog")?.remove();
  if (originalShow) Object.defineProperty(HTMLDialogElement.prototype, "showModal", originalShow);
  else delete HTMLDialogElement.prototype.showModal;
});

function read(position, {
  destination = reference, label = "map", first = "ferry", pageUrl = url,
  firstHref = `${url}#ferry`, fragment = "ferry",
} = {}) {
  const closed = vi.fn();
  const open = vi.fn();
  const block = (text, href) => ({
    kind: "paragraph", text, links: [{ start: 0, end: text.length, url: href }],
  });
  showBrowserReader({ url: pageUrl, blocks: [
    block(first, firstHref), { kind: "h2", text: "Ferry", fragment },
    block("weekend", `${url}#weekend`), { kind: "h2", text: "Weekend", fragment: "weekend" },
    block(label, destination),
  ] }, closed, position, open);
  const dialog = document.querySelector(".browser-reader-dialog");
  const region = dialog.querySelector(".browser-reader-scroll");
  const [ferry, weekend, map] = region.querySelectorAll(".browser-reader-link");
  const back = dialog.querySelector("header button");
  function close() {
    dialog.dispatchEvent(new Event("cancel"));
    dialog.open = false;
    dialog.dispatchEvent(new Event("close"));
    expect(closed).toHaveBeenCalledTimes(1);
    return structuredClone(closed.mock.calls[0][0]);
  }
  return { dialog, region, ferry, weekend, map, back, open, close };
}

function closeAtWeekend() {
  const current = read();
  current.region.scrollTop = 924;
  current.ferry.click();
  current.weekend.click();
  current.region.scrollTop = 3142;
  return current.close();
}

it("reopens at the current paragraph with only the unconsumed chapter jumps", () => {
  const position = closeAtWeekend();
  starts = [1550, 3180, 4367];
  const first = read(position);
  expect(document.activeElement).toBe(first.region);
  expect(first.region.scrollTop).toBe(3142);
  expect(first.back.hidden).toBe(false);
  first.back.click();
  expect(document.activeElement).toBe(first.weekend);
  expect(first.region.scrollTop).toBe(3070);
  height = 254;
  const next = read(first.close());
  expect(document.activeElement).toBe(next.region);
  expect(next.back.hidden).toBe(false);
  next.back.click();
  expect(document.activeElement).toBe(next.ferry);
  expect(next.region.scrollTop).toBe(1550 - (254 - 25) / 2);
  expect(next.back.hidden).toBe(true);
  expect(first.open).not.toHaveBeenCalled();
  expect(next.open).not.toHaveBeenCalled();
  expect(read(next.close()).back.hidden).toBe(true);
});

it.each([
  { first: "changed label" },
  { firstHref: `${url}#weekend` },
  { fragment: "renamed" },
  { pageUrl: "https://docs.example/another" },
])("rejects a stale chapter trail on ordinary reopen (%o)", changes => {
  const { region, back, open } = read(closeAtWeekend(), changes);
  expect(document.activeElement).toBe(region);
  expect(back.hidden).toBe(true);
  expect(open).not.toHaveBeenCalled();
});

it("does not refocus an old external reference on an ordinary reopen", () => {
  const resumed = read(followReference());
  expect(document.activeElement).toBe(resumed.map);
  resumed.region.scrollTop = 3388;
  const next = read(resumed.close());
  expect(next.region.scrollTop).toBe(3388);
  expect(document.activeElement).toBe(next.region);
  expect(next.back.hidden).toBe(false);
  expect(next.open).not.toHaveBeenCalled();
});

function followReference() {
  const { dialog, region, ferry, weekend, map, open } = read();
  region.scrollTop = 924;
  ferry.click();
  weekend.click();
  region.scrollTop = 3205;
  map.click();
  expect(open).toHaveBeenCalledTimes(1);
  expect(open.mock.calls[0][0]).toBe(reference);
  dialog.remove();
  return structuredClone(open.mock.calls[0][1]);
}

it("resumes a reference in a shorter window without opening it again", () => {
  const position = followReference();
  height = 254;
  starts[2] = 4367;
  const { region, map, open } = read(position);
  expect(document.activeElement).toBe(map);
  const offset = map.getBoundingClientRect().top - region.getBoundingClientRect().top;
  expect(offset).toBeGreaterThanOrEqual(0);
  expect(offset + 25).toBeLessThanOrEqual(height);
  expect(open).not.toHaveBeenCalled();
});

it("preserves the source offset and both chapter jumps through a fresh reader dialog", () => {
  const position = followReference();
  starts = [1550, 3180, 4367];
  const { region, map, ferry, weekend, back } = read(position);
  expect(document.activeElement).toBe(map);
  expect(region.scrollTop).toBe(4062);
  expect(back.hidden).toBe(false);
  back.click();
  expect(document.activeElement).toBe(weekend);
  expect(region.scrollTop).toBe(3070);
  back.click();
  expect(document.activeElement).toBe(ferry);
  expect(region.scrollTop).toBe(1246);
  expect(back.hidden).toBe(true);
});

it.each([
  { destination: "https://reading.example/other" },
  { label: "a different map" },
  { pageUrl: "https://docs.example/other" },
])("does not focus a different source at the same link index (%o)", changes => {
  const { region, back, open } = read(followReference(), changes);
  expect(document.activeElement).toBe(region);
  expect(back.hidden).toBe(true);
  expect(open).not.toHaveBeenCalled();
});

it("discards a changed chapter path without losing the matching external link", () => {
  const { map, back } = read(followReference(), { first: "another ferry" });
  expect(document.activeElement).toBe(map);
  expect(back.hidden).toBe(true);
});

it("retains the same position across repeated visits to a reference", () => {
  const first = read(followReference());
  expect(first.region.scrollTop).toBe(3205);
  first.map.click();
  first.dialog.remove();
  const next = read(first.open.mock.calls[0][1]);
  expect(document.activeElement).toBe(next.map);
  expect(next.region.scrollTop).toBe(3205);
  next.back.click();
  expect(document.activeElement).toBe(next.weekend);
});

it.each(["near edge", "still visible", "moved focus", "scrolled"])(
  "keeps a rejected reference readable without undoing later input (%s)", async scenario => {
    const { dialog, region, map, open } = read();
    height = 256;
    const offset = scenario === "still visible" ? 80 : 195;
    region.scrollTop = starts[2] - offset;
    map.focus();
    open.mockRejectedValueOnce(new Error("Navigation denied"));
    map.click();
    if (scenario === "moved focus") region.focus();
    if (scenario === "scrolled") region.scrollTop -= 200;
    const before = region.scrollTop;
    height = 207; // The rejection message takes up part of the short viewport.
    await vi.waitFor(() => expect(dialog.querySelector('[role="status"]').hidden).toBe(false));
    expect(open).toHaveBeenCalledTimes(1);
    expect(dialog.open).toBe(true);
    expect(document.activeElement).toBe(scenario === "moved focus" ? region : map);
    if (scenario !== "near edge") expect(region.scrollTop).toBe(before);
    if (scenario === "near edge" || scenario === "still visible") {
      const link = map.getBoundingClientRect();
      const top = link.top - region.getBoundingClientRect().top;
      expect(top).toBeGreaterThanOrEqual(0);
      expect(top + link.height).toBeLessThanOrEqual(height);
    }
  },
);
