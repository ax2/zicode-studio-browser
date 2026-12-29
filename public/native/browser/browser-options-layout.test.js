import { afterEach, expect, it, vi } from "vitest";
import { createBrowserOptions } from "./browser-options.js";

afterEach(() => {
  for (const menu of document.querySelectorAll("details[open]")) {
    menu.open = false;
    menu.dispatchEvent(new Event("toggle"));
  }
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function fixture() {
  vi.stubGlobal("innerWidth", 400);
  vi.stubGlobal("innerHeight", 240);
  const startup = document.createElement("select");
  const menu = createBrowserOptions(startup, vi.fn());
  const nav = document.createElement("form");
  nav.className = "browser-navigation";
  nav.append(menu);
  document.body.append(nav);
  const trigger = menu.querySelector("summary");
  const panel = menu.querySelector(".browser-options-panel");
  const rect = vi.spyOn(trigger, "getBoundingClientRect").mockReturnValue({ top: 150, bottom: 180, right: 385 });
  const toggle = open => {
    menu.open = open;
    menu.dispatchEvent(new Event("toggle"));
  };
  toggle(true);
  return { panel, trigger, rect, startup, menu, toggle };
}

it("opens above a low trigger and returns to the lower side as the viewport grows", () => {
  const { panel } = fixture();
  expect(panel.hasAttribute("data-above")).toBe(true);
  expect(panel.style.getPropertyValue("--browser-options-edge")).toBe("90px");
  expect(panel.style.getPropertyValue("--browser-options-end")).toBe("15px");
  vi.stubGlobal("innerHeight", 760);
  window.dispatchEvent(new Event("resize"));
  expect(panel.hasAttribute("data-above")).toBe(false);
  expect(panel.style.getPropertyValue("--browser-options-edge")).toBe("180px");
});

it.each([
  [215, 248, true],
  [-45, -12, false],
])("keeps the panel inside the viewport when the trigger moves out of view at %i", (top, bottom, above) => {
  const { rect, panel } = fixture();
  vi.stubGlobal("innerHeight", 190);
  rect.mockReturnValue({ top, bottom, right: 315 });
  window.dispatchEvent(new Event("resize"));
  expect(panel.hasAttribute("data-above")).toBe(above);
  expect(panel.style.getPropertyValue("--browser-options-edge")).toBe("0px");
});

it("follows the trigger when the window scrolls, only while open", () => {
  const { rect, panel, toggle } = fixture();
  rect.mockReturnValue({ top: 70, bottom: 100, right: 345 });
  window.dispatchEvent(new Event("scroll"));
  expect(panel.hasAttribute("data-above")).toBe(false);
  expect(panel.style.getPropertyValue("--browser-options-edge")).toBe("100px");
  toggle(false);
  rect.mockClear();
  window.dispatchEvent(new Event("scroll"));
  expect(rect).not.toHaveBeenCalled();
});

it("reveals keyboard focus on either edge by moving only the options scroll box", () => {
  const { panel, startup } = fixture();
  const outer = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  vi.spyOn(panel, "getBoundingClientRect").mockReturnValue({ top: 10, bottom: 140 });
  const target = vi.spyOn(startup, "getBoundingClientRect").mockReturnValue({ top: 158, bottom: 190 });
  startup.focus({ preventScroll: true });
  panel.scrollTop = 600;
  window.dispatchEvent(new Event("resize"));
  expect(panel.scrollTop).toBe(650);
  target.mockReturnValue({ top: -45, bottom: -15 });
  window.dispatchEvent(new Event("resize"));
  expect(panel.scrollTop).toBe(595);
  expect(document.activeElement).toBe(startup);
  expect(outer).not.toHaveBeenCalled();
});

it("remeasures the trigger on reopening but ignores resize while closed", () => {
  const { panel, rect, toggle } = fixture();
  toggle(false);
  rect.mockClear();
  window.dispatchEvent(new Event("resize"));
  expect(rect).not.toHaveBeenCalled();
  rect.mockReturnValue({ top: 35, bottom: 65, right: 344 });
  toggle(true);
  expect(panel.hasAttribute("data-above")).toBe(false);
  expect(panel.style.getPropertyValue("--browser-options-edge")).toBe("65px");
  expect(panel.style.getPropertyValue("--browser-options-end")).toBe("56px");
});

it("tracks changes of toolbar height while open and disconnects on dismiss", () => {
  const observe = vi.fn(), disconnect = vi.fn();
  let refresh;
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback) { refresh = callback; }
    observe = observe;
    disconnect = disconnect;
  });
  const { trigger, rect, panel, toggle } = fixture();
  expect(observe).toHaveBeenCalledWith(trigger.closest(".browser-navigation"));
  rect.mockReturnValue({ top: 19, bottom: 47, right: 348 });
  refresh();
  expect(panel.hasAttribute("data-above")).toBe(false);
  expect(panel.style.getPropertyValue("--browser-options-edge")).toBe("47px");
  toggle(false);
  expect(disconnect).toHaveBeenCalled();
  rect.mockClear();
  refresh();
  expect(rect).not.toHaveBeenCalled();
});

it("still follows window size without starting a watcher that cannot be disconnected", () => {
  const observe = vi.fn();
  vi.stubGlobal("ResizeObserver", class { observe = observe; });
  const { panel, toggle } = fixture();
  expect(observe).not.toHaveBeenCalled();
  vi.stubGlobal("innerHeight", 760);
  window.dispatchEvent(new Event("resize"));
  expect(panel.hasAttribute("data-above")).toBe(false);
  toggle(false);
  toggle(true);
  expect(observe).not.toHaveBeenCalled();
});
