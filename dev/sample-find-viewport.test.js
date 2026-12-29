import { afterEach, expect, it, vi } from "vitest";
import { createHost } from "./host.js";
import { memory } from "./library.js";
import { createSampleView } from "./sample-find.js";
import { createSampleViewport } from "./sample-viewport.js";
import { sampleText, selectableSample } from "./samples.js";

const url = "https://reading.example/";
const bounds = { x: 0, y: 140, width: 320, height: 300 };
const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollIntoView");
afterEach(() => {
  document.body.replaceChildren();
  if (original) Object.defineProperty(HTMLElement.prototype, "scrollIntoView", original);
  else delete HTMLElement.prototype.scrollIntoView;
});

async function setup() {
  const panel = document.createElement("article");
  const field = () => panel.querySelector("textarea");
  const store = vi.fn(memory());
  const viewport = createSampleViewport(panel, (address, range) => {
    panel.replaceChildren(selectableSample(sampleText(address, false), range, false));
    document.body.append(panel);
    return { view: createSampleView(field()) };
  });
  const { invoke } = createHost(store, viewport.render, vi.fn(), { zh: false, onZoom: viewport.onZoom });
  const send = (kind, data) => invoke("browser_control", { request: { kind, tab: "one", ...data } });
  const hits = [];
  HTMLElement.prototype.scrollIntoView = function () {
    hits.push([panel.style.zoom, Array.from(panel.querySelectorAll("mark")).indexOf(this) + 1]);
    panel.scrollTop = 40;
  };
  await send("create", { tabId: "one", url });
  await send("create", { tabId: "two", url });
  await send("present", { bounds });
  store.mockClear();
  field().setSelectionRange(4, 11, "backward");
  field().dispatchEvent(new Event("select"));
  await send("findStart", { text: "and", caseSensitive: true });
  await send("findStep");
  expect(hits).toEqual([["1", 1], ["1", 2]]);
  hits.length = 0;
  return { panel, send, field, hits, store };
}

it("reveals the active match after applying a new zoom without changing the search or manual selection", async () => {
  const { send, field, hits, store } = await setup();
  const input = document.createElement("input");
  document.body.append(input);
  input.focus();
  const before = field();
  await send("setZoom", { zoom: 2 });
  await send("setZoom", { zoom: 2 });
  await send("setZoom", { zoom: 1 });
  expect(hits).toEqual([["2", 2], ["1", 2]]);
  expect(await send("findStatus")).toEqual({ count: 2, active: 2 });
  expect(field()).toBe(before);
  expect(document.activeElement).toBe(input);
  expect([before.selectionStart, before.selectionEnd, before.selectionDirection]).toEqual([4, 11, "backward"]);
  expect(store).not.toHaveBeenCalled();
});

it("keeps a manually scrolled position across overlays and moves again on a step or resize", async () => {
  const { panel, send, hits } = await setup();
  panel.scrollTop = 224;
  await send("hide");
  await send("present", { bounds: { ...bounds, y: 120 } });
  expect(panel.scrollTop).toBe(224);
  expect(panel.querySelector("mark.current")).toBe(panel.querySelectorAll("mark")[1]);
  expect(hits).toEqual([]);
  await send("findStep", { backward: true });
  await send("present", { bounds: { ...bounds, width: 275 } });
  await send("present", { bounds: { ...bounds, width: 275, height: 200 } });
  expect(hits).toEqual([["1", 1], ["1", 1], ["1", 1]]);
});

it("uses the final menu scale on return and ignores zoom in a background tab", async () => {
  const { send, hits, field } = await setup();
  await send("setZoom", { tab: "two", zoom: 4 });
  await send("hide");
  await send("setZoom", { zoom: 1.5 });
  await send("setZoom", { zoom: 3 });
  expect(hits).toEqual([]);
  await send("present", { bounds });
  await send("present", { bounds });
  expect(hits).toEqual([["3", 2]]);
  expect(field().selectionDirection).toBe("backward");
  await send("present", { tab: "two", bounds });
  await send("present", { bounds });
  expect(await send("findStatus")).toEqual({ count: 0, active: 0 });
  expect(hits).toHaveLength(1);
});

it("does not reveal old results after a miss, stop, or reload", async () => {
  const { send, hits } = await setup();
  await send("findStart", { text: "AND", caseSensitive: true });
  await send("setZoom", { zoom: 1.5 });
  expect(hits).toEqual([]);
  await send("findStart", { text: "and" });
  await send("findStop");
  await send("setZoom", { zoom: 2 });
  await send("findStart", { text: "guides" });
  await send("action", { action: "reload" });
  await send("setZoom", { zoom: 3 });
  expect(hits).toEqual([["1.5", 1], ["2", 1]]);
});
