import { t } from "../studio-browser-sdk.js";
import { createBookmarkSearch } from "./browser-bookmark-search.js";
import { labelControl } from "./browser-control-labels.js";

export const newTabShortcutLimit = 12;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

// Search all the marked bookmarks but only mount the visible page. The menu
// and new tab keep their own activation and lifetime checks.
export function createWebsiteShortcutList(items, { grid = false, open }) {
  const size = grid ? newTabShortcutLimit : 6;
  const lookup = createBookmarkSearch();
  const panel = element("div", "browser-shortcut-list");
  const header = element("div", "browser-shortcut-header");
  const heading = element(grid ? "h2" : "strong", "", t("Website shortcuts"));
  heading.dataset.i18nText = "Website shortcuts";
  header.append(heading);
  panel.append(header);

  const list = element("div", grid ? "browser-new-tab-shortcut-grid" : "browser-shortcut-rows");
  list.setAttribute("translate", "no");
  const summary = element("span", "browser-shortcut-range");
  summary.setAttribute("role", "status");
  const empty = element("p", "browser-shortcut-empty", t("No matching website shortcuts"));
  empty.dataset.i18nText = "No matching website shortcuts";
  empty.setAttribute("role", "status");
  let matches = items, start = 0;

  function step(delta, label) {
    const button = element("button", "ui-button ui-button--sm ui-button--secondary", delta < 0 ? "←" : "→");
    button.type = "button";
    labelControl(button, label, "title", "aria-label");
    button.addEventListener("click", () => {
      const focused = document.activeElement === button;
      show(start + delta);
      if (focused && button.disabled) (delta < 0 ? next : previous).focus();
    });
    return button;
  }
  const previous = step(-size, "Previous shortcuts");
  const next = step(size, "Next shortcuts");

  function show(offset) {
    start = Math.max(0, Math.floor(offset / size) * size);
    const end = Math.min(start + size, matches.length);
    previous.disabled = start === 0;
    next.disabled = end >= matches.length;
    summary.textContent = matches.length ? `${start + 1}–${end} / ${matches.length}` : "";
    empty.hidden = matches.length > 0;
    list.replaceChildren();
    list.scrollTop = 0;
    for (const item of matches.slice(start, end)) {
      const button = element("button", "ui-button ui-button--secondary browser-shortcut-link");
      if (!grid) button.classList.add("browser-site-shortcut");
      button.type = "button";
      button.title = item.url;
      const title = element("strong", "", item.title);
      title.dir = "auto";
      const address = element("span");
      const visible = lookup.address(item.url).replace(/^https:\/\//i, "");
      const path = visible.indexOf("/", visible.startsWith("http://") ? 7 : 0);
      if (path > 0) address.append(visible.slice(0, path), document.createElement("wbr"), visible.slice(path));
      else address.textContent = visible;
      address.dir = "ltr";
      button.append(title, address);
      button.addEventListener("click", () => {
        if (button.isConnected && list.contains(button)) open(item);
      });
      list.append(button);
    }
  }

  function focusAt(index) {
    const target = Math.max(0, Math.min(index, matches.length - 1));
    if (target < start || target >= start + size) show(target);
    list.children[target - start]?.focus();
  }
  list.addEventListener("keydown", event => {
    if (event.isComposing || event.keyCode === 229 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const index = start + Array.prototype.indexOf.call(list.children, event.target);
    let target;
    switch (event.key) {
      case "Home": target = 0; break;
      case "End": target = matches.length - 1; break;
      case "PageDown": target = index + size; break;
      case "PageUp": target = index - size; break;
      case "ArrowDown": if (grid) return; target = index + 1; break;
      case "ArrowUp": if (grid) return; target = index - 1; break;
      default: return;
    }
    event.preventDefault();
    focusAt(target);
  });

  if (items.length > size) {
    const controls = element("div", "browser-shortcut-pager");
    controls.append(summary, previous, next);
    header.append(controls);
    const search = element("input", "ui-input browser-shortcut-search");
    search.type = "search";
    labelControl(search, "Search website shortcuts", "placeholder", "aria-label");
    search.addEventListener("input", () => {
      const term = search.value.trim().toLocaleLowerCase();
      matches = term ? items.filter(item => lookup.matches(item, term)) : items;
      show(0);
    });
    search.addEventListener("keydown", event => {
      if (event.isComposing || event.keyCode === 229 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.key !== "ArrowDown" && event.key !== "Enter") return;
      event.preventDefault();
      if (matches.length) focusAt(start);
    });
    panel.append(search);
  }
  panel.append(empty, list);
  show(0);
  return panel;
}
