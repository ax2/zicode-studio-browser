import { afterEach, expect, it, vi } from "vitest";
import { createHost } from "./host.js";
import { memory } from "./library.js";
import { createSampleViewport } from "./sample-viewport.js";

const url = "https://docs.example/";
afterEach(() => document.body.replaceChildren());

async function open() {
  const panel = document.createElement("article");
  const store = vi.fn(memory());
  const localize = vi.fn();
  const highlights = [];
  const draw = vi.fn(() => {
    document.body.append(panel);
    panel.scrollTop = 0;
    return { localize, view: { highlight: () => highlights.push(panel.scrollTop) } };
  });
  const viewport = createSampleViewport(panel, draw);
  const { invoke } = createHost(store, viewport.render, vi.fn(), { onZoom: viewport.onZoom });
  const send = (kind, data) => invoke("browser_control", { request: { kind, tab: "a", ...data } });
  await send("create", { tabId: "a", url, zoom: 1.5 });
  await send("create", { tabId: "b", url, zoom: 1 });
  await send("present");
  store.mockClear();
  return { panel, draw, send, store, localize, viewport, highlights };
}

it("restores a hidden document before find highlights it without localizing a detached page", async () => {
  const { panel, send, store, localize, viewport, highlights } = await open();
  panel.scrollTop = 76;
  await send("hide");
  panel.scrollTop = 0;
  await send("hide");
  expect(panel.isConnected).toBe(false);
  viewport.localize();
  expect(localize).not.toHaveBeenCalled();
  await send("present");
  expect(panel.scrollTop).toBe(76);
  expect(highlights.at(-1)).toBe(76);
  viewport.localize();
  expect(localize).toHaveBeenCalledOnce();
  expect(store).not.toHaveBeenCalled();
});

it("keeps independent positions on same-address tabs at different zoom levels, including zero", async () => {
  const { panel, send, store } = await open();
  panel.scrollTop = 102;
  await send("present", { tab: "b" });
  expect(panel.scrollTop).toBe(0);
  expect(panel.style.zoom).toBe("1");
  panel.scrollTop = 25;
  await send("present");
  expect(panel.scrollTop).toBe(102);
  expect(panel.style.zoom).toBe("1.5");
  panel.scrollTop = 0;
  await send("present", { tab: "b" });
  expect(panel.scrollTop).toBe(25);
  await send("present");
  expect(panel.scrollTop).toBe(0);
  expect(store).not.toHaveBeenCalled();
});

it("leaves a live view in place on resize and discards old offsets on reload, navigation and close", async () => {
  const { panel, draw, send } = await open();
  panel.scrollTop = 88;
  await send("present");
  await send("setZoom", { zoom: 2 });
  expect(draw).toHaveBeenCalledOnce();
  expect(panel.scrollTop).toBe(88);
  await send("action", { action: "reload" });
  expect(panel.scrollTop).toBe(0);
  panel.scrollTop = 33;
  await send("navigate", { url: "https://reading.example/" });
  expect(panel.scrollTop).toBe(0);
  panel.scrollTop = 40;
  await send("close");
  await send("create", { tabId: "a", url });
  await send("present");
  expect(panel.scrollTop).toBe(0);
});
