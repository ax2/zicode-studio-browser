import { randomId } from "../studio-browser-sdk.js";
import { labelControl } from "./browser-control-labels.js";
import { createFindControls } from "./browser-find-controls.js";
import { createReaderHighlights, readerMatches } from "./browser-reader-matches.js";

export function createReaderFind({ dialog, scroll, blocks, toggle }) {
  const { element, input, matchCase, counter, previous, next, isShortcut, isComposing, resetComposition } =
    createFindControls({ search, step, dismiss, label: "Find in article", closeLabel: "Close article search" });
  const marks = createReaderHighlights();
  let matches = [], index = 0, returnTo, resultHeight, savedSelection;
  element.id = `browser-reader-find-${randomId()}`;
  input.autocomplete = "off";
  input.spellcheck = false;
  toggle.setAttribute("aria-controls", element.id);
  toggle.setAttribute("aria-expanded", "false");
  toggle.setAttribute("aria-keyshortcuts", "Control+f");
  toggle.addEventListener("mousedown", event => { if (!event.button) event.preventDefault(); });
  toggle.addEventListener("click", () => element.hidden ? open() : dismiss());
  // Focusing a search input collapses the document selection in Chromium.
  // A fresh selection in the article takes precedence over the original one.
  scroll.addEventListener("pointerdown", () => { savedSelection = undefined; });
  function rememberSelection() {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed) return;
    const range = selection.getRangeAt(0).cloneRange();
    if (!scroll.contains(range.commonAncestorContainer)) return;
    const backward = selection.anchorNode === range.endContainer && selection.anchorOffset === range.endOffset;
    savedSelection = { range, backward };
  }
  element.addEventListener("mousedown", rememberSelection);

  function reveal() {
    const line = matches[index]?.getBoundingClientRect?.();
    if (!line?.height || !scroll.clientHeight) return;
    const offset = line.top - scroll.getBoundingClientRect().top;
    const space = scroll.clientHeight - line.height;
    if (offset < 0 || offset > space) scroll.scrollTop += offset - Math.max(0, space / 2);
    resultHeight = scroll.clientHeight;
  }
  function show() {
    previous.disabled = next.disabled = !matches.length;
    marks.current(matches[index]);
    if (matches.length || !input.value) {
      delete counter.dataset.i18nText;
      counter.textContent = matches.length ? `${index + 1} / ${matches.length}` : "";
    } else labelControl(counter, "No matches", "text");
    reveal();
  }
  function search() {
    if (element.hidden) return;
    index = 0;
    resultHeight = undefined;
    matches = readerMatches(blocks, input.value, matchCase.getAttribute("aria-pressed") === "true");
    marks.results(matches);
    show();
  }
  function step(backward) {
    if (!matches.length) return;
    index = (index + (backward ? -1 : 1) + matches.length) % matches.length;
    show();
  }
  function open() {
    rememberSelection();
    if (element.hidden) {
      returnTo = document.activeElement;
      element.hidden = false;
      toggle.setAttribute("aria-expanded", "true");
      show();
    }
    input.focus({ preventScroll: true });
    input.select();
  }
  function clear() {
    marks.clear();
    savedSelection = undefined;
    matches = [];
    resultHeight = undefined;
    resetComposition();
    input.value = "";
    delete counter.dataset.i18nText;
    counter.textContent = "";
    matchCase.setAttribute("aria-pressed", "false");
    element.hidden = true;
    toggle.setAttribute("aria-expanded", "false");
  }
  function dismiss() {
    const restore = element.contains(document.activeElement) || document.activeElement === toggle;
    const saved = savedSelection;
    clear();
    if (!restore) return;
    const target = returnTo && dialog.contains(returnTo) && !returnTo.hidden ? returnTo : scroll;
    // A search may have taken us far from the original link. Keep the result in view.
    const rect = target.getBoundingClientRect(), view = scroll.getBoundingClientRect();
    const visible = !scroll.contains(target) || (rect.top >= view.top && rect.bottom <= view.bottom);
    (visible ? target : scroll).focus({ preventScroll: true });
    const selection = window.getSelection();
    if (!saved || !selection?.isCollapsed || !scroll.contains(saved.range.commonAncestorContainer)) return;
    const { startContainer, startOffset, endContainer, endOffset } = saved.range;
    if (saved.backward) selection.setBaseAndExtent(endContainer, endOffset, startContainer, startOffset);
    else selection.setBaseAndExtent(startContainer, startOffset, endContainer, endOffset);
  }
  dialog.addEventListener("keydown", event => {
    if (event.defaultPrevented || isComposing(event)) return;
    if (isShortcut(event)) {
      event.preventDefault();
      event.stopPropagation();
      open();
    } else if (!element.hidden && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      dismiss();
    }
  });
  dialog.addEventListener("cancel", event => {
    if (element.hidden) return;
    event.preventDefault();
    dismiss();
  });
  return {
    element, clear,
    onScroll() {
      // Header wrapping can change the viewport height before ResizeObserver runs.
      if (resultHeight !== scroll.clientHeight) return;
      const line = matches[index].getBoundingClientRect();
      const view = scroll.getBoundingClientRect();
      if (line.bottom <= view.top || line.top >= view.bottom) resultHeight = undefined;
    },
    reflow() { if (resultHeight !== undefined) reveal(); },
  };
}
