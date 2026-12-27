import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

// Check the actual control styles. Viewport geometry and hit testing require a browser.
const style = document.createElement("style");
style.textContent = readFileSync(join(import.meta.dirname, "browser-tab-strip.css"), "utf8");
beforeEach(() => document.head.append(style));
afterEach(() => {
  style.remove();
  document.body.replaceChildren();
});

function mount({ vertical = true, muted = false, pinned = false } = {}) {
  const strip = document.createElement("div");
  strip.className = "browser-tab-strip";
  strip.classList.toggle("browser-tab-strip--vertical", vertical);
  const row = document.createElement("div");
  row.className = "browser-tab";
  if (pinned) row.dataset.pinned = "";
  const title = document.createElement("button");
  title.className = "browser-tab-title";
  title.setAttribute("role", "tab");
  title.setAttribute("aria-selected", "false");
  const icon = document.createElement("span");
  icon.className = "browser-tab-icon";
  title.append(icon);
  row.append(title);
  const unmute = document.createElement("button");
  unmute.className = "browser-tab-unmute";
  if (muted && !pinned) row.append(unmute);
  const close = document.createElement("button");
  close.className = "browser-tab-close";
  if (!pinned) row.append(close);
  strip.append(row);
  document.body.append(strip);
  return { title, icon, close, unmute, row };
}

it("reserves a separate place for close even before focusing a vertical tab", () => {
  const { title, close } = mount();
  expect(getComputedStyle(close).position).toBe("static");
  title.focus();
  expect(getComputedStyle(close).position).toBe("static");
  expect(getComputedStyle(close).transform).toBe("none");
});

it("keeps the site icon and both controls in flow when a vertical tab is muted", () => {
  const { icon, unmute, close } = mount({ muted: true });
  expect(getComputedStyle(icon).display).toBe("inline-flex");
  expect(getComputedStyle(unmute).position).toBe("static");
  expect(getComputedStyle(close).position).toBe("static");
});

it("keeps a pinned tab selectable with its site icon and no overlapping action", () => {
  const { icon, title, row } = mount({ pinned: true });
  expect(row.querySelector(".browser-tab-close, .browser-tab-unmute")).toBeNull();
  expect(getComputedStyle(icon).display).toBe("inline-flex");
  expect(getComputedStyle(title).paddingInline).toBe("var(--space-1)");
});

it("does not change the full-width horizontal tab controls", () => {
  const { icon, unmute, close } = mount({ muted: true, vertical: false });
  expect(getComputedStyle(icon).display).toBe("none");
  expect(getComputedStyle(close).position).toBe("absolute");
  expect(getComputedStyle(unmute).position).toBe("absolute");
});
