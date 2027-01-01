import { t } from "../studio-browser-sdk.js";
import { createReaderLink } from "./browser-reader-link.js";
import { createReaderFind } from "./browser-reader-find.js";

const textElement = (tag, text) => {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
};

function readerLabel(tag, key) {
  const node = textElement(tag, t(key));
  node.setAttribute("translate", "yes");
  node.dataset.i18nText = key;
  return node;
}

function labelControl(node, key) {
  node.setAttribute("data-i18n-aria-label", key);
  node.setAttribute("aria-label", t(key));
}

export function showBrowserReader(page, onClose, position = {}, onOpenLink) {
  const dialog = document.createElement("dialog");
  dialog.className = "browser-reader-dialog ui-panel";
  labelControl(dialog, "Reading mode");
  const header = document.createElement("header");
  header.className = "browser-reader-header";
  const controls = document.createElement("div");
  const button = (label, text, action) => {
    const control = textElement("button", text);
    control.type = "button";
    control.className = "ui-button ui-button--secondary ui-button--sm";
    control.dataset.i18nTitle = label;
    control.title = t(label);
    labelControl(control, label);
    if (action) control.addEventListener("click", action);
    return control;
  };
  let size = position.size ?? 1;
  let scrollTop = position.scrollTop ?? 0;
  const smaller = button("Smaller reading text", "A−", () => resize(-1));
  const larger = button("Larger reading text", "A+", () => resize(1));
  const close = button("Close", t("Close"), closeReader);
  close.dataset.i18nText = "Close";
  const back = button("Back to reading position", "←", returnToReadingPosition);
  let positions = [];
  back.hidden = true;
  function paintSize() {
    dialog.dataset.readerSize = String(size);
    smaller.setAttribute("aria-disabled", String(size === 0));
    larger.setAttribute("aria-disabled", String(size === 3));
  }
  function resize(step) {
    const next = Math.max(0, Math.min(3, size + step));
    if (next === size) return;
    const anchor = scroll.scrollTop ? reflowReadingAnchor() : undefined;
    size = next;
    paintSize();
    restoreReadingAnchor(anchor);
    find.reflow();
    rememberReflowPosition();
  }
  function readingAnchor() {
    const viewportTop = scroll.getBoundingClientRect().top;
    for (const block of readingBlocks) {
      const { left, top, bottom, height } = block.getBoundingClientRect();
      if (bottom > viewportTop) return { block, viewportTop, offset: viewportTop - top, left, top, height };
    }
  }
  function reflowReadingAnchor() {
    const anchor = readingAnchor();
    if (!anchor) return;
    const { left, top, height } = anchor;
    // The text position survives line wrapping, including in long paragraphs and code blocks.
    const style = getComputedStyle(anchor.block);
    const x = left + parseFloat(style.borderLeftWidth || "0") + parseFloat(style.paddingLeft || "0") + 1;
    const y = Math.max(anchor.viewportTop + 1, top + Math.min(8, height / 2));
    let range;
    if (typeof document.caretPositionFromPoint === "function") {
      const caret = document.caretPositionFromPoint(x, y);
      if (caret) {
        range = document.createRange();
        range.setStart(caret.offsetNode, caret.offset);
      }
    } else {
      range = document.caretRangeFromPoint?.(x, y);
    }
    if (!range || range.startContainer.nodeType !== Node.TEXT_NODE || !anchor.block.contains(range.startContainer)) return anchor;
    const line = range.getBoundingClientRect();
    return line.height ? { ...anchor, range, lineOffset: line.top - anchor.viewportTop } : anchor;
  }
  function restoreReadingAnchor(anchor) {
    if (!anchor) return;
    const viewportTop = scroll.getBoundingClientRect().top;
    const line = anchor.range?.getBoundingClientRect();
    if (line?.height) {
      scroll.scrollTop += line.top - viewportTop - anchor.lineOffset;
      return;
    }
    const { top, height } = anchor.block.getBoundingClientRect();
    const offset = anchor.offset > 0 && anchor.height ? anchor.offset * height / anchor.height : anchor.offset;
    scroll.scrollTop += top + offset - viewportTop;
  }
  function storedReflowAnchor() {
    if (!reflowAnchor) return;
    const { block, offset, height, range, lineOffset } = reflowAnchor;
    let textOffset;
    if (range) {
      const prefix = document.createRange();
      prefix.selectNodeContents(block);
      prefix.setEnd(range.startContainer, range.startOffset);
      textOffset = prefix.toString().length;
    }
    return {
      index: readingBlocks.indexOf(block),
      text: block.textContent,
      offset,
      height,
      textOffset,
      lineOffset,
    };
  }
  function restoreSavedAnchor(saved) {
    if (!saved) return;
    const { index, text, offset, height, textOffset, lineOffset } = saved;
    const block = readingBlocks[index];
    if (!block || block.textContent !== text) return;
    let range;
    if (textOffset !== undefined) {
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
      let remaining = textOffset;
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (remaining <= node.length) {
          range = document.createRange();
          range.setStart(node, remaining);
          break;
        }
        remaining -= node.length;
      }
    }
    return { block, offset, height, range, lineOffset };
  }
  paintSize();
  const findToggle = button("Find in article", "");
  findToggle.classList.add("browser-reader-find-toggle");
  findToggle.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/></svg>';
  controls.append(back, smaller, larger, findToggle, close);
  header.append(readerLabel("span", "Reading mode"), controls);
  const scroll = document.createElement("div");
  scroll.className = "browser-reader-scroll";
  scroll.tabIndex = 0;
  scroll.setAttribute("role", "region");
  labelControl(scroll, "Page content");
  const article = document.createElement("article");
  // The article belongs to the page. Only reader-owned labels opt back in.
  article.setAttribute("translate", "no");
  const source = textElement("p", page.url);
  source.className = "browser-reader-source";
  const targets = new Map(), linkControls = [];
  const message = textElement("p", "");
  message.className = "browser-reader-link-status";
  message.setAttribute("role", "status");
  message.hidden = true;
  let openingLink = false;
  function linkPosition(index) {
    const control = linkControls[index];
    const offset = control.getBoundingClientRect().top - scroll.getBoundingClientRect().top;
    return { index, href: control.title, text: control.textContent, scrollTop: scroll.scrollTop, offset };
  }
  function sameLink(saved) {
    const control = linkControls[saved.index];
    return control && control.title === saved.href && control.textContent === saved.text;
  }
  function snapshot(index) {
    // A new reader will render fresh controls. Keep only data for the current document.
    return {
      scrollTop, size, width: observedWidth, anchor: storedReflowAnchor(),
      source: page.url, trail: positions.slice(),
      ...(index !== undefined && { link: linkPosition(index) }),
    };
  }
  function returnToReadingPosition() {
    const previous = positions.pop();
    if (previous) restoreLink(previous);
  }
  function restoreLink(previous) {
    back.hidden = !positions.length;
    const { index, offset } = previous;
    const control = linkControls[index];
    const { top, height } = control.getBoundingClientRect();
    const available = scroll.clientHeight;
    if (available && height && Number.isFinite(offset)) {
      // The article may have rewrapped. Keep the source in place, or center it in a shorter viewport.
      const target = offset >= 0 && offset + height <= available ? offset : Math.max(0, (available - height) / 2);
      scroll.scrollTop += top - scroll.getBoundingClientRect().top - target;
    } else {
      scroll.scrollTop = previous.scrollTop;
    }
    control.focus({ preventScroll: true });
    rememberReflowPosition();
  }
  function localTarget(destination) {
    // URL.hash is empty both for a bare URL and for an explicit trailing "#".
    const marker = destination.href.indexOf("#");
    if (marker < 0) return;
    let sourceUrl;
    try { sourceUrl = new URL(page.url); } catch { return; }
    sourceUrl.hash = "";
    if (sourceUrl.href !== destination.href.slice(0, marker)) return;
    const raw = destination.href.slice(marker + 1);
    if (!raw) return article.firstElementChild;
    // A literal percent sign can belong to the chapter id, even in a malformed escape.
    if (targets.has(raw)) return targets.get(raw);
    let decoded;
    try { decoded = decodeURIComponent(raw); } catch { return; }
    return targets.get(decoded) ?? (decoded.toLowerCase() === "top" ? article.firstElementChild : undefined);
  }
  async function openLink(control, destination, index) {
    if (openingLink) return;
    message.hidden = true;
    const target = localTarget(destination);
    if (target) {
      positions.push(linkPosition(index));
      back.hidden = false;
      target.tabIndex = -1;
      target.focus({ preventScroll: true });
      if (target === article.firstElementChild) scroll.scrollTop = 0;
      else scroll.scrollTop += target.getBoundingClientRect().top - scroll.getBoundingClientRect().top;
      rememberReflowPosition();
      return;
    }
    let departure;
    openingLink = true;
    control.setAttribute("aria-disabled", "true");
    try {
      rememberBeforeClose();
      departure = snapshot(index);
      await onOpenLink(destination.href, departure);
    } catch {
      message.dataset.i18nText = "Could not open the article link.";
      message.textContent = t(message.dataset.i18nText);
      message.hidden = false;
      // The error shrinks the viewport. Respect focus and scrolling since the request started.
      if (departure && document.activeElement === control && scroll.scrollTop === departure.scrollTop) {
        restoreLink(departure.link);
      }
    } finally {
      openingLink = false;
      control.removeAttribute("aria-disabled");
    }
  }
  function renderBlock(tag, { text, links, fragment }) {
    const node = document.createElement(tag);
    if (typeof fragment === "string" && !targets.has(fragment)) targets.set(fragment, node);
    let offset = 0;
    for (const link of onOpenLink && Array.isArray(links) ? links : []) {
      const { start, end, url } = link;
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < offset || end <= start || end > text.length) continue;
      let destination;
      try { destination = new URL(url); } catch { continue; }
      if (!["http:", "https:"].includes(destination.protocol) || destination.username || destination.password) continue;
      node.append(document.createTextNode(text.slice(offset, start)));
      const control = createReaderLink(text.slice(start, end));
      control.title = destination.href;
      const index = linkControls.push(control) - 1;
      control.addEventListener("click", () => void openLink(control, destination, index));
      node.append(control);
      offset = end;
    }
    node.append(document.createTextNode(text.slice(offset)));
    return node;
  }
  const first = page.blocks[0];
  const titleBlock = first?.kind === "h1" && first.text === page.title && (first.fragment || first.links?.length) ? first : null;
  if (titleBlock) article.append(renderBlock("h1", titleBlock), source);
  else article.append(page.title ? textElement("h1", page.title) : readerLabel("h1", "Page content"), source);
  let list;
  for (const block of page.blocks) {
    if (block === titleBlock) continue;
    const { kind } = block;
    if (kind === "ordered" || kind === "bullet") {
      const tag = kind === "ordered" ? "ol" : "ul";
      if (list?.localName !== tag) { list = document.createElement(tag); article.append(list); }
      list.append(renderBlock("li", block));
      continue;
    }
    list = null;
    const tag = { h1: "h2", h2: "h2", h3: "h3", h4: "h4", h5: "h5", h6: "h6", code: "pre", quote: "blockquote" }[kind] ?? "p";
    article.append(renderBlock(tag, block));
  }
  if (page.truncated) article.append(readerLabel("p", "Page content was shortened"));
  const readingBlocks = Array.from(article.querySelectorAll(":scope > :not(ol, ul), :scope > :is(ol, ul) > li"));
  scroll.append(article);
  const find = createReaderFind({ dialog, scroll, toggle: findToggle,
    blocks: readingBlocks.filter(block => block !== source && !block.hasAttribute("data-i18n-text")),
  });
  dialog.append(header, message, find.element, scroll);
  const rememberPosition = () => { scrollTop = scroll.scrollTop; };
  let observedWidth, reflowAnchor;
  function rememberReflowPosition() {
    rememberPosition();
    observedWidth = scroll.clientWidth;
    reflowAnchor = scrollTop ? reflowReadingAnchor() : undefined;
  }
  scroll.addEventListener("scroll", () => {
    if (scroll.clientWidth === observedWidth) find.onScroll();
    // Keep the pre-reflow anchor even if the width change itself fires a scroll event.
    if (scroll.scrollTop !== scrollTop && scroll.clientWidth === observedWidth) rememberReflowPosition();
  });
  const observer = typeof ResizeObserver === "function" ? new ResizeObserver(() => {
    const width = scroll.clientWidth;
    if (!width) return;
    if (width !== observedWidth) {
      observedWidth = width;
      restoreReadingAnchor(reflowAnchor);
    }
    find.reflow();
    rememberPosition();
  }) : undefined;
  function rememberBeforeClose() {
    if (scroll.scrollTop !== scrollTop && scroll.clientWidth === observedWidth) rememberReflowPosition();
    else rememberPosition();
  }
  // Capture before native Escape closes the dialog and the scroll box no longer has layout.
  dialog.addEventListener("cancel", rememberBeforeClose);
  function finishClose() {
    find.clear();
    if (!dialog.isConnected) return;
    observer?.disconnect();
    const position = snapshot();
    dialog.remove();
    onClose(position);
  }
  function closeReader() {
    if (dialog.open) {
      rememberBeforeClose();
      dialog.close();
    }
    // Close events can be deferred until after Browser has been reactivated.
    finishClose();
  }
  dialog.addEventListener("close", finishClose, { once: true });
  document.body.append(dialog);
  try { dialog.showModal(); }
  catch (error) { dialog.remove(); throw error; }
  scroll.focus({ preventScroll: true });
  scroll.scrollTop = scrollTop;
  reflowAnchor = restoreSavedAnchor(position.anchor);
  if (reflowAnchor) {
    observedWidth = scroll.clientWidth;
    if (observedWidth !== position.width) restoreReadingAnchor(reflowAnchor);
    rememberPosition();
  } else {
    rememberReflowPosition();
  }
  if (position.source === page.url && (!position.link || sameLink(position.link))) {
    if (position.trail?.every(saved => sameLink(saved) && localTarget(new URL(saved.href)))) {
      positions = position.trail.slice();
      back.hidden = !positions.length;
    }
    // Only a return from another page should move focus away from the reading region.
    if (position.link) restoreLink(position.link);
  }
  observer?.observe(scroll);
  return { close: closeReader };
}
