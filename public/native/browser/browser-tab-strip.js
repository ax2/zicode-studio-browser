import { t } from "../studio-browser-sdk.js";
import { labelControl } from "./browser-control-labels.js";

// A page or group name may itself be a translation key. Translate only the
// actions around it, in place, to preserve roving focus and drag state.
export function labelBrowserTab(row, tab) {
  const name = tab.title || tab.url;
  if (tab.pinned) row.querySelector('[role="tab"]').setAttribute("aria-label", `${name} (${t("Pinned tab")})`);
  const exit = row.querySelector(".browser-tab-close");
  if (exit) {
    exit.setAttribute("aria-label", `${t("Close tab")}: ${name}`);
    exit.title = `${t("Close tab")} (Ctrl+W)`;
  }
  const unmute = row.querySelector(".browser-tab-unmute");
  if (unmute) {
    unmute.title = t("Unmute tab");
    unmute.setAttribute("aria-label", `${unmute.title}: ${name}`);
  }
}

// The tablist remains scrollable for dragging, touch and keyboard focus, while
// explicit arrows replace its scrollbar. Resize does not steal page focus.
export function createBrowserTabStrip(host, newTab) {
  const element = document.createElement("div"); element.className = "browser-tabs-frame";
  let fixedWidth = 0;
  const arrow = (direction, label) => {
    const button = document.createElement("button"); button.type = "button";
    button.className = "ui-icon-button ui-icon-button--xs ui-icon-button--ghost browser-tabs-arrow";
    labelControl(button, label, "aria-label", "title");
    button.hidden = true;
    button.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="${direction < 0 ? "m15 6-6 6 6 6" : "m9 6 6 6-6 6"}"/></svg>`;
    button.addEventListener("click", () => page(direction));
    return button;
  };
  const previous = arrow(-1, "Scroll tabs left"), next = arrow(1, "Scroll tabs right");
  element.append(previous, host, next); let lastActive;
  const title = '[role="tab"]';
  const controls = [title, ".browser-tab-unmute", ".browser-tab-close"];
  const selectedRow = () => host.querySelector('[aria-selected="true"]')?.closest(".browser-tab");
  const vertical = () => host.getAttribute("aria-orientation") === "vertical";
  const rowOf = control => {
    const row = control?.closest?.(".browser-tab");
    return host.contains(row) ? row : null;
  };
  function updateStops(row = selectedRow()) {
    for (const item of host.children) {
      for (const control of item.querySelectorAll(controls.join(","))) {
        control.tabIndex = item === row ? 0 : -1;
      }
    }
  }
  function focusedControl() {
    const button = host.ownerDocument.activeElement;
    const row = rowOf(button);
    if (row) return { id: row.dataset.browserTabId, selector: controls.find(selector => button.matches(selector)) };
  }
  function revealRow(row) {
    if (!row) return;
    const bounds = host.getBoundingClientRect(), tab = row.getBoundingClientRect();
    if (vertical()) {
      if (tab.top < bounds.top) host.scrollTop += tab.top - bounds.top;
      else if (tab.bottom > bounds.bottom) host.scrollTop += tab.bottom - bounds.bottom;
      return;
    }
    if (fixedWidth && row.hasAttribute("data-pinned")) return;
    const left = bounds.left + fixedWidth;
    if (tab.left < left) host.scrollLeft += tab.left - left;
    else if (tab.right > bounds.right) host.scrollLeft += tab.right - bounds.right;
  }
  function page(direction) {
    const bounds = host.getBoundingClientRect();
    const left = bounds.left + fixedWidth;
    const rows = [...host.children];
    if (direction < 0) rows.reverse();
    // Keep the first clipped tab fully visible, even with room for only one tab.
    for (const row of rows) {
      if (fixedWidth && row.hasAttribute("data-pinned")) continue;
      const tab = row.getBoundingClientRect();
      const needed = direction > 0 ? tab.right - bounds.right : left - tab.left;
      if (needed <= 1) continue;
      const limit = direction > 0 ? tab.left - left : bounds.right - tab.right;
      const step = Math.max(needed, Math.min(limit, (bounds.right - left) * 0.7));
      host.scrollBy({ left: direction * step, behavior: "auto" });
      updateEdges();
      break;
    }
  }
  function focusTab(id, selector = title) {
    const row = [...host.children].find(row => row.dataset.browserTabId === id);
    const button = row?.querySelector(selector) ?? (row ?? selectedRow())?.querySelector(title) ?? newTab;
    button.focus({ preventScroll: true });
    revealRow(rowOf(button));
    updateEdges();
  }
  host.addEventListener("focusin", event => {
    const row = rowOf(event.target);
    updateStops(row ?? undefined);
    if (event.target.matches(":focus-visible")) revealRow(row);
  });
  host.addEventListener("focusout", event => updateStops(rowOf(event.relatedTarget) ?? undefined));
  host.addEventListener("keydown", event => {
    if (event.isComposing || event.altKey || event.shiftKey || event.ctrlKey || event.metaKey || !event.target.matches(title)) return;
    const rows = [...host.children];
    const index = rows.indexOf(rowOf(event.target));
    if (index < 0) return;
    let target;
    if (event.key === "Home") target = rows[0];
    else if (event.key === "End") target = rows.at(-1);
    else if (event.key === (vertical() ? "ArrowUp" : "ArrowLeft")) target = rows[(index + rows.length - 1) % rows.length];
    else if (event.key === (vertical() ? "ArrowDown" : "ArrowRight")) target = rows[(index + 1) % rows.length];
    if (!target) return;
    event.preventDefault();
    event.stopPropagation();
    focusTab(target.dataset.browserTabId);
  });
  function updateEdges() {
    previous.disabled = host.scrollLeft <= 1;
    next.disabled = host.scrollLeft + host.clientWidth >= host.scrollWidth - 1;
  }
  function refresh(reveal = false) {
    const focused = rowOf(host.ownerDocument.activeElement);
    updateStops(focused ?? undefined);
    if (!element.clientWidth) return;
    const gap = parseFloat(getComputedStyle(host).columnGap) || 0;
    let minimum = 0, pins = 0, widest = 0;
    for (const row of host.children) {
      const width = parseFloat(getComputedStyle(row).minWidth) || 0;
      minimum += width + gap;
      if (row.hasAttribute("data-pinned")) pins += width + gap;
      else widest = Math.max(widest, width);
    }
    const overflow = !vertical() && minimum - gap > element.clientWidth + 1;
    previous.hidden = next.hidden = !overflow;
    // Measure after showing the arrows. Keep the pins and their order, relaxing only stickiness.
    const scrollPins = overflow && pins > 0 && pins + widest > host.clientWidth;
    host.toggleAttribute("data-scroll-pins", scrollPins);
    const previousWidth = fixedWidth;
    fixedWidth = scrollPins || vertical() ? 0 : pins;
    const active = selectedRow();
    const id = active?.dataset.browserTabId;
    if (reveal || id !== lastActive || previousWidth !== fixedWidth) revealRow(focused ?? active);
    lastActive = id; updateEdges();
  }
  host.addEventListener("scroll", updateEdges, { passive: true });
  const resize = new ResizeObserver(() => refresh(true)); resize.observe(element);
  function refreshLanguage(tabs, ordering) {
    const byId = new Map(tabs.map(tab => [tab.id, tab]));
    for (const row of host.children) {
      const tab = byId.get(row.dataset.browserTabId);
      if (tab) labelBrowserTab(row, tab);
      ordering.describe(row.querySelector(title));
    }
  }
  return { element, refresh, refreshLanguage, focusedControl, focusTab };
}
