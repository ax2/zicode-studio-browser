import { t } from "../studio-browser-sdk.js";
import { createBookmarkSearch } from "./browser-bookmark-search.js";
import { createBookmarkSyncTree } from "./browser-bookmark-sync-tree.js";
import { createBookmarkFolderIndex } from "./browser-bookmarks-data.js";

// Only the sender's catalog can be filtered. The final review always shows the entire host preview.
export function createBookmarkTransferPicker(tree, onSelection) {
  let reviewing = false;
  const view = createBookmarkSyncTree(tree, {
    selectable: true,
    onSelection(ids) {
      onSelection(ids);
      if (!reviewing) updateToggle(ids.length);
    },
  });
  const list = view.element.querySelector("ul");
  if (!list) return view;

  const element = document.createElement("div");
  element.className = "browser-bookmark-transfer-picker";
  const tools = document.createElement("div");
  tools.className = "ui-toolbar";
  const search = document.createElement("input");
  search.type = "search";
  search.className = "ui-input";
  search.size = 29;
  search.addEventListener("focus", () => element.parentElement?.scrollIntoView?.({ block: "start" }), { once: true });
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "ui-button ui-button--secondary";
  const result = document.createElement("small");
  result.setAttribute("aria-live", "polite");
  tools.append(search, toggle);
  element.append(tools, result, view.element);

  const lookup = createBookmarkSearch();
  const entries = new Map([...tree.folders, ...tree.bookmarks].map(entry => [entry.id, entry]));
  const rows = [...list.querySelectorAll('input[type="checkbox"]')].map(check => {
    const entry = entries.get(check.value);
    const address = check.parentElement.querySelector("code");
    if (address && entry.url) {
      address.textContent = lookup.address(entry.url);
      address.title = entry.url;
    }
    return { entry, check, row: check.closest("li"), parent: entry.folderId ?? entry.parentId };
  });
  let folders;
  let firstMatch;

  function updateToggle(count) {
    toggle.textContent = reviewing ? t("Back to results") : `${t("Review selected")} (${count})`;
    toggle.disabled = !count;
  }

  function render() {
    const term = search.value.trim().toLocaleLowerCase();
    const ancestors = new Set();
    let matches = 0, selected = 0;
    firstMatch = undefined;
    // Walk from children to parents to keep the context of a match, even for an empty folder.
    for (let i = rows.length - 1; i >= 0; --i) {
      const item = rows[i];
      const { entry, check, row, parent } = item;
      const match = reviewing ? check.checked : !term || (entry.url
        ? lookup.matches(entry, term, folders.describe(parent))
        : folders.describe(entry.id).toLocaleLowerCase().includes(term));
      if (check.checked) selected++;
      if (match) {
        firstMatch = check;
        matches++;
      }
      row.hidden = !match && !ancestors.has(entry.id);
      if (!row.hidden && parent != null) ancestors.add(parent);
      const implicit = reviewing && !row.hidden && !check.checked;
      check.disabled = check.hidden = implicit;
      if (implicit) {
        item.hint ??= document.createElement("small");
        item.hint.textContent = t("Included parent folder");
        check.parentElement.append(item.hint);
      } else item.hint?.remove();
    }
    updateToggle(selected);
    search.hidden = reviewing;
    if (reviewing) result.textContent = `${t("Checked entries")} · ${selected}`;
    else if (!term) result.textContent = "";
    else result.textContent = matches ? `${t("Matching entries")} · ${matches}` : t("No bookmarks in this view");
    view.element.hidden = !matches;
  }

  function focusEntry(check) {
    if (!check) return;
    check.focus();
    const label = check.parentElement;
    if (label.offsetHeight <= list.clientHeight) label.scrollIntoView?.({ block: "nearest" });
  }

  function resume() {
    reviewing = false;
    render();
    search.focus();
  }
  toggle.onclick = () => {
    if (reviewing) return resume();
    reviewing = true;
    render();
    element.scrollIntoView?.({ block: "start" });
    focusEntry(firstMatch);
  };
  search.oninput = () => {
    render();
    list.scrollTop = 0;
  };
  element.onkeydown = event => {
    if (event.isComposing || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "Escape" && (reviewing || (event.target === search && search.value))) {
      event.preventDefault();
      event.stopPropagation();
      if (reviewing) return resume();
      search.value = "";
      render();
      list.scrollTop = 0;
    } else if (list.contains(event.target) && ["Home", "End"].includes(event.key)) {
      const available = ({ row, check }) => !row.hidden && !check.disabled;
      const edge = event.key === "Home" ? rows.find(available) : rows.findLast(available);
      event.preventDefault();
      focusEntry(edge?.check);
    } else if (event.target === search && ["Enter", "ArrowDown"].includes(event.key) && firstMatch) {
      event.preventDefault();
      focusEntry(firstMatch);
    }
  };
  list.onchange = event => {
    if (!reviewing) return;
    const index = rows.findIndex(item => item.check === event.target);
    render();
    if (!firstMatch) return resume();
    const next = rows.find((item, i) => i > index && item.check.checked) ?? rows.findLast(item => item.check.checked);
    focusEntry(next.check);
  };
  function refreshLanguage() {
    view.refreshLanguage();
    folders = createBookmarkFolderIndex(tree.folders);
    search.placeholder = t("Search titles, addresses or folders");
    search.setAttribute("aria-label", search.placeholder);
    render();
  }
  refreshLanguage();
  return { ...view, element, search, refreshLanguage };
}
