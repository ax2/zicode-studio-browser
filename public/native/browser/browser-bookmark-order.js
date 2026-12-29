import { t } from "../studio-browser-sdk.js";
import { orderBookmarkRows } from "./browser-bookmarks-data.js";
import { createBookmarkPages } from "./browser-bookmark-pages.js";

export function showBookmarkOrder({ library, parent, content, save, el, button, cancel, start = 0 }) {
  const entries = [
    ...library.folders.filter(entry => (entry.parentId ?? null) === parent),
    ...library.bookmarks.filter(entry => (entry.folderId ?? null) === parent),
  ].sort(orderBookmarkRows);
  const original = entries.slice();
  const list = el("div", "browser-bookmark-list");
  let pageStart = start;
  list.setAttribute("role", "list");
  const submit = button("Save", () => {
    // SQLite stores all folders in one sequence. Only reuse slots when they are unambiguous.
    const positioned = original.every(({ position }, i) =>
      Number.isInteger(position) && (i === 0 || position > original[i - 1].position));
    const positions = new Map(entries.map((entry, i) => [entry, positioned ? original[i].position : i]));
    const update = entry => positions.has(entry) ? { ...entry, position: positions.get(entry) } : entry;
    return save(library.folders.map(update), library.bookmarks.map(update), pageStart);
  }, "ui-button ui-button--primary");
  const actions = el("div", "ui-toolbar");
  actions.append(submit, button("Cancel", cancel));
  const hint = el("p", "browser-bookmark-help", t("Choose a number to set a position, or move with the arrows or Alt + Shift + ↑ / ↓. Save to apply."));

  function move(index, next, direction = 0) {
    if (!entries[next]) return;
    const [entry] = entries.splice(index, 1);
    entries.splice(next, 0, entry);
    const scroll = list.scrollTop, offset = pageStart;
    pages.show(entries, next);
    if (pageStart === offset) list.scrollTop = scroll;
    const row = list.children[next - pageStart];
    const target = direction ? `[data-delta="${direction}"]:enabled` : ".browser-bookmark-position";
    (row.querySelector(target) ?? row.querySelector(".ui-icon-button:enabled"))?.focus();
  }

  function choosePosition(index, details, origin) {
    const form = el("form", "browser-bookmark-position-form");
    const label = el("label", "", t("New position (1–{total})").replace("{total}", String(entries.length)));
    const field = el("input", "ui-input");
    field.type = "number";
    field.required = true;
    field.min = "1";
    field.max = String(entries.length);
    field.value = String(index + 1);
    label.append(field);
    const apply = el("button", "ui-button ui-button--primary", t("Apply position"));
    apply.type = "submit";
    const back = el("button", "ui-button ui-button--secondary", t("Cancel"));
    back.type = "button";
    const restore = () => content.replaceChildren(hint, pages.nav, list, actions);
    const dismiss = () => { restore(); origin.focus(); };
    back.addEventListener("click", dismiss);
    form.addEventListener("keydown", event => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      dismiss();
    });
    form.addEventListener("submit", event => {
      event.preventDefault();
      if (!field.reportValidity()) return;
      restore();
      move(index, field.valueAsNumber - 1);
    });
    const toolbar = el("div", "ui-toolbar");
    toolbar.append(apply, back);
    form.append(details.cloneNode(true), label, toolbar);
    content.replaceChildren(form);
    field.focus();
    field.select();
  }

  const pages = createBookmarkPages(list, (rows, offset) => {
    pageStart = offset;
    submit.disabled = original.every((entry, index) => entry === entries[index]);
    rows.forEach((entry, localIndex) => {
      const index = offset + localIndex;
      const row = el("div", "browser-bookmark-row");
      row.setAttribute("role", "listitem");
      const details = el("span", "browser-bookmark-details");
      const description = entry.url || t("Folder");
      const title = el("span", "browser-bookmark-move-title", entry.title);
      title.setAttribute("translate", "no");
      details.append(title, el("span", "browser-bookmark-url", description));
      const controls = el("div", "ui-toolbar");
      const position = el("button", "ui-button ui-button--sm ui-button--secondary browser-bookmark-position", index + 1);
      position.type = "button";
      position.title = t("Move to position");
      position.setAttribute("aria-label", `${position.title}: ${index + 1}. ${entry.title}`);
      position.addEventListener("click", () => choosePosition(index, details, position));
      controls.append(position);
      for (const delta of [-1, 1]) {
        const control = el("button", "ui-icon-button ui-icon-button--sm ui-icon-button--secondary", delta < 0 ? "↑" : "↓");
        control.type = "button";
        control.dataset.delta = delta;
        control.disabled = !entries[index + delta];
        control.title = delta < 0 ? t("Move up in bookmark order") : t("Move down in bookmark order");
        control.setAttribute("aria-label", `${control.title}: ${index + 1}. ${entry.title}`);
        control.addEventListener("click", () => move(index, index + delta, delta));
        controls.append(control);
      }
      controls.addEventListener("keydown", event => {
        if (!event.altKey || !event.shiftKey || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        const delta = event.key === "ArrowUp" ? -1 : 1;
        move(index, index + delta, delta);
      });
      row.append(details, controls);
      list.append(row);
    });
  });
  content.replaceChildren(hint, pages.nav, list, actions);
  pages.show(entries, start);
  list.querySelector(".browser-bookmark-position")?.focus();
}
