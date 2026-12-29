import { t } from "../studio-browser-sdk.js";

// The mounted UI may start in either language. Keep the original key beside
// each translated field so the SDK never has to guess it from displayed text.
export function labelControl(element, source, ...fields) {
  const label = t(source);
  for (const field of fields) {
    element.setAttribute(`data-i18n-${field}`, source);
    if (field === "text") element.textContent = label;
    else element.setAttribute(field, label);
  }
}

function paintShortcut(button) {
  button.title = `${t(button.dataset.shortcutLabel)} (${button.dataset.shortcutKeys})`;
}

export function setShortcutTitle(button, source, keys) {
  button.dataset.shortcutLabel = source;
  button.dataset.shortcutKeys = keys;
  paintShortcut(button);
}

export function refreshShortcutTitles(menu) {
  for (const button of menu.querySelectorAll("[data-shortcut-label]")) paintShortcut(button);
}
