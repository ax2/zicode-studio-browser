import { t } from "../studio-browser-sdk.js";
import { createBookmarkSearch } from "./browser-bookmark-search.js";

export function createWindowBookmarkSelection(items, element, onChange) {
  const lookup = createBookmarkSearch();
  const tools = element("div", "browser-bookmark-window-tools");
  const search = element("input", "ui-input");
  search.type = "search";
  search.placeholder = t("Search tabs");
  search.setAttribute("aria-label", search.placeholder);
  const all = element("button", "ui-button ui-button--secondary ui-button--sm");
  const review = element("button", "ui-button ui-button--secondary ui-button--sm");
  all.type = review.type = "button";
  tools.append(search, all, review);
  const list = element("ol", "browser-bookmark-window-list");
  const empty = element("li", "browser-bookmark-help", t("No matching tabs"));
  const rows = items.map(item => {
    const row = document.createElement("li");
    const label = document.createElement("label");
    const box = document.createElement("input");
    box.type = "checkbox";
    const details = element("span", "browser-bookmark-details");
    details.translate = false;
    const url = element("span", "browser-bookmark-url", lookup.address(item.url));
    url.title = item.url;
    details.append(element("strong", "", item.title), url);
    label.append(box, details);
    row.append(label);
    return { row, box, item };
  });

  // Keep the original row per tab, including separate copies of the same URL.
  const selected = () => rows.filter(({ box }) => box.checked).map(({ item }) => item);
  let reviewing = false, visible = [];
  const term = () => search.value.trim().toLocaleLowerCase();
  function refresh() {
    const count = selected().length;
    const clear = visible.length > 0 && visible.every(({ box }) => box.checked);
    all.disabled = visible.length === 0;
    all.textContent = term() ? t(clear ? "Clear matches" : "Select matches")
      : t(clear ? "Clear selection" : "Select all tabs");
    review.disabled = count === 0;
    review.textContent = t(reviewing ? "Back to results" : "Review selected tabs");
    onChange(count, !reviewing && term() ? visible.length : null);
  }
  function render() {
    const query = term();
    visible = rows.filter(({ box, item }) => reviewing ? box.checked : lookup.matches(item, query));
    search.hidden = all.hidden = reviewing;
    list.replaceChildren(...(visible.length ? visible.map(({ row }) => row) : [empty]));
    list.scrollTop = 0;
    refresh();
  }
  function resume() {
    reviewing = false;
    render();
    search.focus();
  }
  review.addEventListener("click", () => {
    if (reviewing) return resume();
    reviewing = true;
    render();
    visible[0].box.focus();
  });
  search.addEventListener("input", render);
  search.addEventListener("keydown", event => {
    if (event.key !== "Escape" || event.isComposing || !search.value) return;
    event.preventDefault();
    event.stopPropagation();
    search.value = "";
    render();
  });
  all.addEventListener("click", () => {
    const check = visible.some(({ box }) => !box.checked);
    for (const { box } of visible) box.checked = check;
    refresh();
  });
  list.addEventListener("change", event => {
    if (!reviewing) return refresh();
    const index = visible.findIndex(({ box }) => box === event.target);
    if (visible.length === 1) return resume();
    visible.splice(index, 1)[0].row.remove();
    refresh();
    visible[Math.min(index, visible.length - 1)].box.focus();
  });
  function setLocked(locked) {
    search.disabled = all.disabled = review.disabled = locked;
    for (const { box } of rows) box.disabled = locked;
    if (!locked) refresh();
  }
  return { tools, list, selected, render, refresh, setLocked };
}
