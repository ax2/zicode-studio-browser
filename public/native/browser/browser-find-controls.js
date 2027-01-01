import { labelControl } from "./browser-control-labels.js";

// Keep keyboard and composition handling identical for page and article searches.
export function createFindControls({ search, step, dismiss, label = "Find in page", closeLabel = "Close page search" }) {
  let composing = false;
  const element = document.createElement("form");
  element.className = "browser-find";
  element.hidden = true;
  element.setAttribute("role", "search");
  labelControl(element, label, "aria-label");
  const input = document.createElement("input");
  input.className = "ui-input ui-input--sm";
  input.type = "search";
  input.maxLength = 256;
  labelControl(input, label, "placeholder", "aria-label");
  const counter = document.createElement("span");
  counter.className = "browser-find-count";
  counter.setAttribute("role", "status");
  counter.setAttribute("aria-live", "polite");

  function button(text, name, action) {
    const control = document.createElement("button");
    control.type = "button";
    control.className = "ui-icon-button ui-icon-button--sm ui-icon-button--ghost";
    control.textContent = text;
    labelControl(control, name, "title", "aria-label");
    control.addEventListener("click", action);
    return control;
  }
  const matchCase = button("Aa", "Match case", () => {
    matchCase.setAttribute("aria-pressed", String(matchCase.getAttribute("aria-pressed") !== "true"));
    search();
  });
  matchCase.setAttribute("aria-pressed", "false");
  const previous = button("↑", "Previous match", () => step(true));
  const next = button("↓", "Next match", () => step(false));
  const exit = button("×", closeLabel, () => { void dismiss(); });
  element.append(input, counter, matchCase, previous, next, exit);

  const isComposing = event => event.isComposing || event.keyCode === 229 || (composing && event.target === input);
  function resetComposition() { composing = false; }
  function isShortcut(event) {
    return !isComposing(event) && !event.altKey && !event.shiftKey && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f";
  }
  input.addEventListener("compositionstart", () => { composing = true; });
  input.addEventListener("compositionend", () => { resetComposition(); search(); });
  input.addEventListener("blur", resetComposition);
  input.addEventListener("input", event => { if (!isComposing(event)) search(); });
  element.addEventListener("submit", event => {
    event.preventDefault();
    if (!composing) step(false);
  });
  element.addEventListener("keydown", event => {
    if (isComposing(event)) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      void dismiss();
    } else if (event.key === "Enter" && event.target === input) {
      event.preventDefault();
      step(event.shiftKey);
    }
  });
  return { element, input, counter, matchCase, previous, next, isShortcut, isComposing, resetComposition };
}
