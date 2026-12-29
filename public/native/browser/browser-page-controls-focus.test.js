import { fireEvent, getByRole, waitFor } from "@testing-library/dom";
import { afterEach, expect, it, vi } from "vitest";
import { t } from "../../i18n.js";
import { createBrowserOptions } from "./browser-options.js";
import { createBrowserPageControls } from "./browser-page-controls.js";

afterEach(() => document.body.replaceChildren());

async function openControls(zoom = 1) {
  const live = { zoom, muted: false };
  const tab = { id: "docs" };
  const pending = Promise.withResolvers();
  const change = vi.fn(async (_id, setting) => {
    await pending.promise;
    live[setting.kind] = setting.value;
  });
  const controls = createBrowserPageControls({ getTab: () => tab, read: async () => live, change });
  const menu = createBrowserOptions(document.createElement("select"), vi.fn(), { pageControls: controls });
  document.body.append(menu);
  menu.open = true;
  const ready = () => waitFor(() => expect(controls.element.disabled).toBe(false));
  await ready();
  const button = key => getByRole(controls.element, "button", { name: t(key) });
  const press = key => {
    const source = button(key);
    source.focus();
    source.click();
    return source;
  };
  return { tab, menu, controls, live, pending, press, button, ready, trigger: menu.querySelector("summary") };
}

it.each([
  [1, "Zoom in", "Zoom in"],
  [4, "Zoom in", "Reset page zoom"],
  [0.33, "Zoom out", "Reset page zoom"],
  [1.1, "Reset page zoom", "Reset page zoom"],
  [1, "Mute tab", "Unmute tab"],
])("keeps Escape in the menu while updating %s via %s", async (zoom, key, next) => {
  const h = await openControls(zoom);
  h.press(key);
  expect(document.activeElement).toBe(h.trigger);
  h.pending.resolve();
  await h.ready();
  expect(document.activeElement).toBe(h.button(next));
  fireEvent.keyDown(document.activeElement, { key: "Escape" });
  expect(h.menu.open).toBe(false);
  expect(document.activeElement).toBe(h.trigger);
});

it("retains keyboard access on a failed save", async () => {
  const h = await openControls();
  const source = h.press("Zoom out");
  h.pending.reject(Error("Save failed"));
  await h.ready();
  expect(document.activeElement).toBe(source);
  expect(getByRole(h.controls.element, "status").textContent).toBe(t("Save failed"));
});

it.each(["escape", "moved", "outside", "tab", "refresh", "pdf"])("does not reclaim focus after %s", async mode => {
  const h = await openControls();
  h.press("Zoom in");
  let target = h.trigger;
  if (mode === "escape") fireEvent.keyDown(document.activeElement, { key: "Escape" });
  if (mode === "moved") {
    target = h.menu.querySelector("select");
    target.focus();
  }
  if (mode === "outside") {
    target = document.createElement("button");
    document.body.append(target);
    target.focus();
  }
  if (mode === "tab") h.tab.id = "reading";
  if (mode === "refresh") await h.controls.refresh();
  if (mode === "pdf") h.live.pdfDocument = true;
  h.pending.resolve();
  await h.ready();
  expect(h.menu.open).toBe(mode !== "escape" && mode !== "outside");
  expect(document.activeElement).toBe(target);
});
