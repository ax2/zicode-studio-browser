import { t } from "../studio-browser-sdk.js";
import { createBookmarkFolderIndex, nextBookmarkPosition, orderBookmarkRows } from "./browser-bookmarks-data.js";
import { createBookmarkPages } from "./browser-bookmark-pages.js";
import { createBookmarkSearch } from "./browser-bookmark-search.js";

export function showBookmarkMove({ content, library, button, el, folderSelect, save, cancel }) {
  const index = createBookmarkFolderIndex(library.folders);
  const lookup = createBookmarkSearch();
  const paths = new Map();
  function path(id) {
    if (!paths.has(id)) paths.set(id, index.describe(id));
    return paths.get(id);
  }
  const selected = new Set();
  const target = folderSelect("Destination folder", "");
  const query = el("input", "ui-input");
  query.type = "search";
  query.setAttribute("aria-label", t("Search bookmarks"));
  query.placeholder = t("Search bookmarks");
  const list = el("div", "browser-bookmark-list");
  const actions = el("div", "ui-toolbar browser-bookmark-actions");
  const summary = el("p", "browser-bookmark-move-summary");
  summary.setAttribute("role", "status");
  const groups = new Map();
  for (const entry of library.bookmarks) {
    const id = entry.folderId ?? null;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(entry);
  }
  const ordered = Array.from(groups.values()).flatMap(group => group.sort(orderBookmarkRows));
  const destination = () => target.value || null;
  const eligible = entry => (entry.folderId ?? null) !== destination();
  const selectionControls = el("div", "ui-toolbar browser-bookmark-actions");
  const toggle = el("button", "ui-button ui-button--secondary ui-button--sm");
  const clear = el("button", "ui-button ui-button--secondary ui-button--sm", t("Clear selection"));
  const review = el("button", "ui-button ui-button--primary", t("Review move"));
  const back = el("button", "ui-button ui-button--secondary", t("Back to selection"));
  for (const control of [toggle, clear, review, back]) control.type = "button";
  selectionControls.append(toggle, clear);
  let pageStart = 0, choices = [], preview = false;
  const pageSelected = () => choices.length > 0 && choices.every(({ entry }) => selected.has(entry.id));
  function update() {
    review.disabled = !selected.size;
    clear.disabled = !selected.size;
    toggle.disabled = !choices.length;
    toggle.textContent = pageSelected() ? t("Deselect this page") : t("Select this page");
    summary.textContent = selected.size
      ? t(selected.size === 1 ? "Move 1 bookmark to {folder}" : "Move {count} bookmarks to {folder}")
        .replace("{count}", String(selected.size)).replace("{folder}", () => path(destination()))
      : t("Bookmarks already in the destination cannot be selected.");
  }
  const pages = createBookmarkPages(list, (rows, start) => {
    if (!preview) pageStart = start;
    choices = [];
    if (!rows.length) list.append(el("p", "", t("No bookmarks in this view")));
    for (const entry of rows) {
      const source = path(entry.folderId);
      const row = el(preview ? "div" : "label", "browser-bookmark-row");
      const details = el("span", "browser-bookmark-details");
      const url = el("span", "browser-bookmark-url", lookup.address(entry.url));
      url.title = entry.url;
      const location = el("span", "browser-bookmark-path", source);
      if (entry.folderId) location.setAttribute("translate", "no");
      location.title = source;
      const title = el("span", "browser-bookmark-move-title", entry.title);
      title.setAttribute("translate", "no");
      details.append(location, title, url);
      row.append(details);
      if (!preview) {
        const check = el("input");
        check.type = "checkbox";
        check.disabled = !eligible(entry);
        if (!check.disabled) choices.push({ entry, check });
        check.checked = selected.has(entry.id);
        check.addEventListener("change", () => {
          if (check.checked) selected.add(entry.id);
          else selected.delete(entry.id);
          update();
        });
        row.append(check);
      }
      list.append(row);
    }
    update();
  });
  function render(offset = 0) {
    const term = query.value.trim().toLocaleLowerCase();
    const matches = term ? ordered.filter(entry => lookup.matches(entry, term, path(entry.folderId))) : ordered;
    pages.show(matches, offset);
  }
  toggle.addEventListener("click", () => {
    const select = !pageSelected();
    for (const { entry, check } of choices) {
      if (select) selected.add(entry.id);
      else selected.delete(entry.id);
      check.checked = select;
    }
    update();
  });
  clear.addEventListener("click", () => {
    selected.clear();
    for (const { check } of choices) check.checked = false;
    update();
    (toggle.disabled ? query : toggle).focus();
  });
  const filters = el("div", "browser-bookmark-move-filters");
  const label = el("label", "", t("Destination folder"));
  label.append(target);
  filters.append(label, query);
  const dismiss = button("Cancel", cancel);
  target.addEventListener("change", () => {
    for (const entry of groups.get(destination()) ?? []) selected.delete(entry.id);
    render(pageStart);
  });
  query.addEventListener("input", () => render());
  review.addEventListener("click", () => {
    if (preview || !selected.size) return;
    const folderId = destination();
    const moved = ordered.filter(entry => selected.has(entry.id));
    const confirm = button("Confirm move", () => {
      if (!preview || !confirm.isConnected) return;
      let position = nextBookmarkPosition(library, folderId);
      const replacements = new Map(moved.map(entry => [entry.id, { ...entry, folderId, position: position++ }]));
      return save(library.folders, library.bookmarks.map(entry => replacements.get(entry.id) ?? entry));
    }, "ui-button ui-button--primary");
    preview = true;
    actions.replaceChildren(confirm, back, dismiss);
    content.replaceChildren(summary, pages.nav, list, actions);
    pages.show(moved);
    back.focus();
  });
  function editSelection() {
    preview = false;
    actions.replaceChildren(review, dismiss);
    content.replaceChildren(filters, summary, selectionControls, pages.nav, list, actions);
    render(pageStart);
  }
  back.addEventListener("click", () => {
    editSelection();
    review.focus();
  });
  editSelection();
  target.focus();
}
