import { readFileSync } from "node:fs";
import { afterEach, expect, it } from "vitest";

const shell = readFileSync("dev/shell.css", "utf8");
const themeStyles = readFileSync("dev/workspace-themes.css", "utf8");

const settings = ["night", "midnight", "dawn", "clean", "terracotta", "sage"];
const dark = new Set(["night", "midnight", "dawn"]);
const root = document.documentElement;
const style = document.createElement("style");
style.textContent = themeStyles;

afterEach(() => {
  style.remove();
  delete root.dataset.theme;
});

function luminance(hex) {
  expect(hex).toMatch(/^#[\da-f]{6}$/i);
  const [r, g, b] = hex.slice(1).match(/../g).map(part => {
    const channel = Number.parseInt(part, 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

it.each([...settings, undefined])("keeps standalone text legible on the %s canvas", theme => {
  document.head.append(style);
  if (theme) root.dataset.theme = theme;
  const palette = getComputedStyle(root);
  const color = key => luminance(palette.getPropertyValue(key).trim());
  const background = color("--bg-solid");
  expect(background < 0.18).toBe(dark.has(theme));
  for (const key of ["--text-primary", "--text-secondary", "--accent", "--danger"]) {
    const foreground = color(key);
    const ratio = (Math.max(background, foreground) + 0.05) / (Math.min(background, foreground) + 0.05);
    expect(ratio, key).toBeGreaterThanOrEqual(4.5);
  }
});

it("loads distinct Studio palettes from the standalone shell", () => {
  expect(shell).toContain('@import "./workspace-themes.css"');
  document.head.append(style);
  const accents = settings.map(theme => {
    root.dataset.theme = theme;
    return getComputedStyle(root).getPropertyValue("--accent").trim();
  });
  expect(new Set(accents).size).toBe(settings.length);
});

it("uses the contrasting foreground for focus on an accent-filled primary button", () => {
  document.head.append(style);
  root.dataset.theme = "dawn";
  const palette = getComputedStyle(root);
  const button = document.createElement("button");
  button.className = "ui-button--primary";
  // jsdom doesn't resolve var() on the shell's primary fill.
  button.style.backgroundColor = palette.getPropertyValue("--accent").trim();
  button.style.color = palette.getPropertyValue("--bg-solid").trim();
  document.body.append(button);
  try {
    button.focus();
    const focused = getComputedStyle(button);
    expect(focused.outlineColor).toBe(focused.color);
    expect(focused.outlineColor).not.toBe(focused.backgroundColor);
  } finally {
    button.remove();
  }
});
