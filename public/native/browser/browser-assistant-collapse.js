import { t } from "../studio-browser-sdk.js";
import { setCaptureLabel } from "./browser-capture-status.js";

export function createAssistantTrigger(onClick) {
  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "ui-icon-button ui-icon-button--sm ui-icon-button--ghost browser-read";
  trigger.setAttribute("aria-controls", "browser-page-assistant");
  trigger.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path/></svg>';
  setAssistantTrigger(trigger, "closed");
  trigger.addEventListener("click", onClick);
  return trigger;
}

export function setAssistantTrigger(trigger, state) {
  const collapsed = state === "collapsed";
  const label = collapsed ? "Expand browser assistant" : "Read page";
  trigger.dataset.i18nTitle = label;
  trigger.dataset.i18nAriaLabel = label;
  trigger.title = t(label);
  trigger.setAttribute("aria-label", trigger.title);
  trigger.setAttribute("aria-expanded", String(state === "open"));
  trigger.toggleAttribute("data-assistant-collapsed", collapsed);
  trigger.querySelector(".browser-read svg path")?.setAttribute("d", collapsed
    ? "M3 4h18v16H3zM15 4v16M11 9l-3 3 3 3"
    : "M4 3h7l2 2h7v16h-7l-2-2H4zM13 5v16M7 7h3M7 11h3M16 9h1M16 13h1");
}

// Keep the reviewed controls in their original panel. No capture or handoff is needed to reveal it.
export function createAssistantCollapse(panel, dock) {
  const { host, trigger } = dock;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "ui-button ui-button--secondary";
  setCaptureLabel(button, "Collapse assistant");
  let previousFocus, scrollTop;
  panel.addEventListener("focusin", event => {
    if (event.target !== button) previousFocus = event.target;
  });
  button.addEventListener("click", () => {
    if (panel.parentNode !== host || host.hidden || panel.getAttribute("aria-busy") === "true") return;
    scrollTop = host.scrollTop;
    host.hidden = true;
    setAssistantTrigger(trigger, "collapsed");
    trigger.focus({ preventScroll: true });
    dock.onVisibilityChange();
  });

  panel.expandBrowserCapture = () => {
    if (!host.hidden || panel.parentNode !== host) return false;
    if (!dock.canResume()) {
      panel.invalidateBrowserCapture();
      dock.onExpired();
      return true;
    }
    panel.checkBrowserComparison?.();
    host.hidden = false;
    setAssistantTrigger(trigger, "open");
    host.scrollTop = scrollTop;
    if (panel.contains(previousFocus)) previousFocus.focus({ preventScroll: true });
    if (!panel.contains(document.activeElement)) button.focus({ preventScroll: true });
    document.activeElement.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    dock.onVisibilityChange();
    return true;
  };
  return button;
}
