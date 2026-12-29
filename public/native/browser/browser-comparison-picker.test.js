import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, getByRole, waitFor } from "@testing-library/dom";
import { setLocale } from "../../i18n.js";
import { createBrowserCompare } from "./browser-compare.js";

const url = "https://docs.example/guide";
const peer = (tab, title = "Guide", address = url) => ({ tab, title, url: address, version: 5 });
const page = ({ tab, title, url }) => ({
  tab, documentRevision: 5, capturedAt: "2026-12-27T07:30:00Z",
  page: { title, url, text: "Notes", selection: `Passage ${tab}` },
});

function setup({ peers = [peer("a"), peer("b", "Plan", "https://sample.example/%E8%AE%BE%E8%AE%A1?q=2#step"), peer("c", "Index"), peer("d")],
  read = async source => page(source) } = {}) {
  setLocale("en");
  const tabs = [{ id: "blank" }, ...peers.map(({ tab: id }) => ({ id, group: { name: id === "d" ? "Local" : "Group" } })), { id: "now" }];
  const readSource = vi.fn(read), prepare = vi.fn(), sourcesCurrent = vi.fn(() => true);
  const view = createBrowserCompare({
    peers, getTabs: () => tabs, capture: page(peer("now")), readSource, prepare, sourcesCurrent,
    isOpen: () => true, onPrepared: vi.fn(), setBusy: vi.fn(),
  });
  document.body.append(view.button, view.panel);
  view.button.click();
  const choices = view.panel.querySelector(".browser-compare-choices");
  const boxes = [...choices.querySelectorAll("input")];
  const shown = () => boxes.filter(input => !input.closest("[hidden]"));
  const action = name => getByRole(view.panel, "button", { name });
  const search = getByRole(view.panel, "searchbox", { name: "Search titles, groups or addresses" });
  const filter = value => fireEvent.input(search, { target: { value } });
  return { ...view, tabs, peers, readSource, prepare, sourcesCurrent, action, search, filter, boxes, shown,
    read: action("Read selected tabs"), draft: action("Prepare comparison draft"), review: action("Review selected pages") };
}

afterEach(() => { document.body.replaceChildren(); setLocale("zh-CN"); });

it("filters only loaded candidates and reveals hidden selections before reading the original sources in order", async () => {
  const v = setup();
  const [a, b, c, d] = v.boxes;
  expect(document.activeElement).toBe(v.search);
  v.filter("设计 PLAN sample");
  expect(v.shown()).toEqual([b]);
  expect(b.labels[0].textContent).toContain("Tab 3");
  expect(b.labels[0].textContent).toContain("/设计?q=2#step");
  v.filter("%E8%AE%BE");
  expect(v.shown()).toEqual([b]);
  v.filter("LoCaL guide");
  expect(v.shown()).toEqual([d]);
  d.click();
  v.filter("group docs");
  expect(v.shown()).toEqual([a, c]);
  expect(v.panel.textContent).toContain("1 outside results");
  a.click();
  expect(c.disabled).toBe(true);
  v.filter("absent");
  expect(v.shown()).toHaveLength(0);
  expect(v.panel.textContent).toContain("2 outside results");
  expect(getByRole(v.panel, "button", { name: "Read selected tabs", description: /Tab 2 \+ Tab 5 · 2 outside results/ })).toBe(v.read);
  expect(v.panel.textContent).toContain("No matching tabs");
  expect(v.read.disabled).toBe(false);
  v.review.click();
  expect(v.shown()).toEqual([a, d]);
  expect(document.activeElement).toBe(a);
  expect(v.readSource).not.toHaveBeenCalled();
  v.read.click();
  await waitFor(() => expect(v.draft.disabled).toBe(false));
  expect(v.readSource.mock.calls).toEqual([[v.peers[0]], [v.peers[3]]]);
  const cards = v.panel.querySelectorAll("details");
  cards[1].open = true;
  const scope = getByRole(cards[1], "checkbox");
  scope.click();
  v.action("Back to tab search").click();
  expect(v.search.value).toBe("absent");
  expect(document.activeElement).toBe(v.search);
  v.filter("Plan");
  expect(v.shown()).toEqual([b]);
  expect(b.disabled).toBe(true);
  expect(cards[1].open && scope.checked && scope.isConnected).toBe(true);
  expect(v.readSource).toHaveBeenCalledTimes(2);
  v.draft.click();
  const sources = v.prepare.mock.calls[0][0];
  expect(sources.map(source => source.tab)).toEqual(["now", "a", "d"]);
  expect(sources[1]).toMatchObject({ selectionOnly: true, selection: "Passage a" });
  expect(sources[1]).not.toHaveProperty("text");
  expect(JSON.stringify(sources)).not.toMatch(/Local|Group|absent|Plan|position/);
});

it("moves focus after removing either reviewed candidate and returns to the prior search when none remain", async () => {
  const v = setup();
  const [a, , , d] = v.boxes;
  a.click();
  d.click();
  v.read.click();
  await waitFor(() => expect(v.draft.disabled).toBe(false));
  v.filter("local");
  v.review.click();
  v.collapse();
  v.button.click();
  expect(document.activeElement).toBe(a);
  a.click();
  expect(v.shown()).toEqual([d]);
  expect(document.activeElement).toBe(d);
  expect(getByRole(v.panel, "button", { name: "Read selected tabs", description: "Selected tabs 1 / 2 · Tab 5" })).toBe(v.read);
  expect(v.panel.querySelector("details")).toBeNull();
  expect(v.draft.disabled).toBe(true);
  d.click();
  expect(document.activeElement).toBe(v.search);
  expect(v.search.value).toBe("local");
  expect(v.shown()).toEqual([d]);
  expect(v.read.disabled && v.review.disabled).toBe(true);
  expect(v.prepare).not.toHaveBeenCalled();
});

it("supports first and last keys, skips disabled rows, respects IME and uses Escape one level at a time", () => {
  const v = setup({ peers: Array.from({ length: 255 }, (_, i) => peer(String(i), `Page ${i}`)) });
  const first = v.boxes[0], last = v.boxes.at(-1);
  const key = (name, options) => fireEvent.keyDown(document.activeElement, { key: name, ...options });
  expect(key("Enter", { isComposing: true })).toBe(true);
  expect(key("ArrowDown", { keyCode: 229 })).toBe(true);
  expect(key("Home")).toBe(true);
  expect(document.activeElement).toBe(v.search);
  expect(key("Enter")).toBe(false);
  expect(document.activeElement).toBe(first);
  first.click();
  expect(key("End")).toBe(false);
  expect(document.activeElement).toBe(last);
  last.click();
  key("ArrowUp");
  expect(document.activeElement).toBe(first);
  key("ArrowDown");
  expect(document.activeElement).toBe(last);
  key("Home");
  key("ArrowUp");
  expect(document.activeElement).toBe(v.search);
  v.filter("Page 143");
  key("Enter");
  expect(document.activeElement).toBe(v.review);
  v.review.click();
  expect(key("Escape")).toBe(false);
  expect(document.activeElement).toBe(v.search);
  expect(v.search.value).toBe("Page 143");
  expect(key("Escape", { isComposing: true })).toBe(true);
  expect(key("Escape")).toBe(false);
  expect(v.search.value).toBe("");
  expect(key("Escape")).toBe(true);
  expect(v.readSource).not.toHaveBeenCalled();
  expect(v.prepare).not.toHaveBeenCalled();
});

it("updates local group matches and language in place and still blocks a stale selection across filters", async () => {
  const v = setup();
  v.filter("local");
  const d = v.boxes[3];
  d.click();
  v.read.click();
  await waitFor(() => expect(v.draft.disabled).toBe(false));
  v.tabs[4].group.name = "Revised";
  v.tabs.shift();
  setLocale("zh-CN");
  v.checkSources();
  expect(v.shown()).toHaveLength(0);
  expect(v.review.textContent).toBe("核对已选标签");
  expect(v.search.placeholder).toBe("搜索标题、标签组或网址");
  expect(v.panel.textContent).toContain("1 页不在结果中");
  expect(v.panel.textContent).toContain("已选标签页 1 / 2 · 标签页 4");
  v.filter("revised");
  expect(v.shown()).toEqual([d]);
  expect(d.checked && !v.draft.disabled).toBe(true);
  v.filter("plan");
  v.sourcesCurrent.mockReturnValue(false);
  expect(v.checkSources()).toBe(false);
  expect(v.draft.disabled).toBe(true);
  expect(v.panel.querySelector("details")).toBeNull();
});

it("does not intercept a read cancellation and ignores a late response without losing the filter", async () => {
  let resolve;
  const pending = new Promise(done => { resolve = done; });
  const v = setup({ read: () => pending });
  v.filter("Local");
  v.boxes[3].click();
  v.read.click();
  expect(v.search.disabled && v.review.disabled).toBe(true);
  const cancel = v.action("Cancel comparison");
  expect(document.activeElement).toBe(cancel);
  expect(fireEvent.keyDown(cancel, { key: "Escape" })).toBe(false);
  expect(document.activeElement).toBe(v.read);
  expect(v.search.value).toBe("Local");
  expect(v.review.disabled || v.search.disabled).toBe(false);
  resolve(page(v.peers[3]));
  await pending;
  expect(v.draft.disabled).toBe(true);
  expect(v.boxes[3].checked).toBe(true);
  expect(v.panel.querySelector("details")).toBeNull();
});
