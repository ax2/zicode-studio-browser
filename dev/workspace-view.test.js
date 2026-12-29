import { afterEach, expect, it, vi } from "vitest";
import { setupBrowserApp } from "../public/native/browser/browser-app.js";

vi.mock("../public/native/browser/browser-app.js", () => ({
  setupBrowserApp: vi.fn(() => ({ renderContent: vi.fn() })),
}));

afterEach(() => {
  document.body.replaceChildren();
  document.documentElement.removeAttribute("lang");
});

it("retains a live document for resize, but re-renders other tabs, reload and recovery", async () => {
  for (const id of ["devbar", "mode", "lang", "notice", "app"]) {
    const element = document.createElement("div");
    element.id = id;
    document.body.append(element);
  }
  const viewport = document.createElement("div");
  viewport.className = "browser-viewport";
  document.getElementById("app").append(viewport);
  await import("./main.js");
  const { invoke } = setupBrowserApp.mock.calls[0][0];
  const control = request => invoke("browser_control", { request });
  const field = () => viewport.querySelector("textarea");
  const page = () => viewport.querySelector(".demo-page");
  for (const tabId of ["first", "second"]) {
    await control({ kind: "create", tabId, url: "https://docs.example/" });
  }
  const tab = "first";
  await control({ kind: "present", tab });
  const original = field();
  original.focus();
  original.setSelectionRange(1, 4);
  original.dispatchEvent(new Event("select"));
  page().scrollTop = 76;
  await control({ kind: "present", tab, bounds: { width: 568, height: 320 } });
  expect(field()).toBe(original);
  expect(document.activeElement).toBe(original);
  expect(page().scrollTop).toBe(76);
  await control({ kind: "present", tab: "second" });
  expect(field()).not.toBe(original);
  expect(field().selectionEnd).toBe(0);
  expect(page().scrollTop).toBe(0);
  await control({ kind: "present", tab });
  expect(field().selectionEnd).toBe(4);
  expect(page().scrollTop).toBe(76);
  const restored = field();
  await control({ kind: "action", tab, action: "reload" });
  expect(field()).not.toBe(restored);
  expect(field().selectionEnd).toBe(0);
  expect(page().scrollTop).toBe(0);
  viewport.replaceChildren();
  await control({ kind: "present", tab });
  expect(field()).not.toBeNull();
  const detached = page();
  detached.scrollTop = 25;
  await control({ kind: "hide" });
  expect(viewport.childElementCount).toBe(0);
  // Removing a scroller clears its offset in Chrome, unlike in jsdom.
  detached.scrollTop = 0;
  await control({ kind: "present", tab });
  expect(field()).not.toBeNull();
  expect(page().scrollTop).toBe(25);
});
