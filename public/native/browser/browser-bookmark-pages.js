import { t } from "../studio-browser-sdk.js";

const pageSize = 50;

// Consumers filter and sort the complete library. Only the current slice needs DOM.
export function createBookmarkPages(list, renderRows) {
  const nav = document.createElement("nav");
  nav.className = "browser-bookmark-pages";
  nav.setAttribute("aria-label", t("Bookmark pages"));
  const range = document.createElement("span");
  range.setAttribute("aria-live", "polite");
  const page = document.createElement("select");
  page.className = "ui-select";
  page.setAttribute("aria-label", t("Bookmark page"));
  const step = (delta, label) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "ui-button ui-button--sm ui-button--secondary";
    button.textContent = label;
    button.addEventListener("click", () => {
      const focused = button === document.activeElement;
      show(rows, start + delta);
      if (focused && button.disabled) page.focus();
    });
    return button;
  };
  const previous = step(-pageSize, t("Previous page"));
  const next = step(pageSize, t("Next page"));
  page.addEventListener("change", () => show(rows, (Number(page.value) - 1) * pageSize));
  nav.append(range, previous, page, next);

  let rows = [], start = 0;
  function show(entries, offset = 0) {
    rows = entries;
    const pages = Math.ceil(rows.length / pageSize);
    const index = Math.max(0, Math.min(Math.floor(offset / pageSize), pages - 1));
    start = index * pageSize;
    nav.hidden = pages <= 1;
    if (!nav.hidden) {
      if (page.length !== pages) {
        page.replaceChildren();
        for (let i = 1; i <= pages; i++) page.add(new Option(`${i} / ${pages}`, String(i)));
      }
      page.value = String(index + 1);
      previous.disabled = index === 0;
      next.disabled = index === pages - 1;
      range.textContent = t("Showing {start}–{end} of {total}")
        .replace("{start}", String(start + 1))
        .replace("{end}", String(Math.min(rows.length, start + pageSize)))
        .replace("{total}", String(rows.length));
    }
    list.replaceChildren();
    list.scrollTop = 0;
    renderRows(rows.slice(start, start + pageSize), start);
  }
  return { nav, show };
}
