import { t } from "../studio-browser-sdk.js";
import { closeOnSearchEscape } from "./browser-manager-keyboard.js";
import { createBrowserTabIcon } from "./browser-tab-icon.js";
import { createTabMatcher } from "./browser-tab-match.js";
import { createTabGroupLabel, tabGroupBadge } from "./browser-tab-group-labels.js";
import { handleTabSearchKey } from "./browser-tab-search-keys.js";

// Local views use about:blank or a host-only PDF address to load content.
// Keep the file name and type, never the transport address or document node.
function tabForSearch(tab) {
  if (!tab.localDocument && !tab.localPdf) return tab;
  const fileType = tab.localPdf ? "Local PDF" : "Local document";
  const unnamed = !tab.title || tab.title === tab.url;
  return {
    id: tab.id, group: tab.group, title: unnamed ? t("Untitled") : tab.title,
    fileType, unnamed, localFileLabel: t(fileType),
  };
}

export function showBrowserTabSearch({ getTabs, getActive, getIcon, onSelect, onClose, closed = false }) {
  const element = (tag, className = "", text = "") => {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
  };
  const label = (tag, key, className) => {
    const node = element(tag, className, t(key));
    node.dataset.i18nText = key;
    return node;
  };
  const dialog = element("dialog", "browser-tab-search-dialog browser-tab-lookup ui-panel");
  const heading = closed ? "Search closed tabs" : "Search tabs";
  dialog.dataset.i18nAriaLabel = heading;
  dialog.setAttribute("aria-label", t(heading));
  const input = element("input", "ui-input");
  input.type = "search";
  input.dataset.i18nPlaceholder = "Search titles, groups or addresses";
  input.dataset.i18nAriaLabel = input.dataset.i18nPlaceholder;
  input.placeholder = t(input.dataset.i18nPlaceholder);
  input.setAttribute("aria-label", input.placeholder);
  const results = element("div", "browser-tab-search-results");
  const message = element("p", "browser-tab-search-status");
  message.setAttribute("role", "status");
  const close = label("button", "Close", "ui-button ui-button--secondary ui-button--sm");
  close.type = "button";
  close.addEventListener("click", dismiss);
  const match = createTabMatcher();
  const localRows = [];
  let matches = [], chosen, busy = false;

  async function choose(id) {
    if (busy || !id || !dialog.open) return;
    busy = true;
    message.textContent = "";
    try {
      await onSelect(id);
      chosen = id;
      dismiss();
    } catch (error) {
      if (!dialog.open) return;
      if (!getTabs().some(tab => tab.id === id)) {
        render();
        input.focus();
      }
      message.replaceChildren(label("span", String(error?.message ?? error)));
    } finally {
      busy = false;
    }
  }

  function refreshFileLabels() {
    // Keep the original matches even if the query used the previous language's type name.
    for (const { button, title, url, fileType, unnamed } of localRows) {
      if (unnamed) title.textContent = t("Untitled");
      url.textContent = t(fileType);
      button.title = `${title.textContent}\n${url.textContent}`;
    }
  }

  function render() {
    const tabs = getTabs().map(tabForSearch);
    const groupLabel = createTabGroupLabel(tabs);
    matches = match(tabs, input.value, groupLabel);
    localRows.length = 0;
    results.replaceChildren();
    if (matches.length) {
      message.textContent = `${matches.length} / ${tabs.length}`;
      if (closed) message.append(" · ", label("span", "Newest first"));
    } else {
      message.replaceChildren(label("span", "No matching tabs"));
    }
    const active = getActive();
    for (const { tab, position, address } of matches) {
      const title = element("bdi", "browser-tab-search-title", tab.title || tab.url);
      title.setAttribute("translate", "no");
      const line = element("span", "browser-tab-search-name");
      if (tab.group?.name) {
        line.append(tabGroupBadge("browser-tab-search-group", tab.group, groupLabel(tab.group)));
      }
      line.append(title);
      const url = element("span", "browser-tab-search-url", address);
      url.dir = "ltr";
      const details = element("span", "browser-tab-search-details");
      details.append(line, url);
      const button = element("button", "ui-button ui-button--ghost browser-tab-search-result");
      button.type = "button";
      if (tab.localFileLabel) {
        localRows.push({ button, title, url, fileType: tab.fileType, unnamed: tab.unnamed });
        button.title = `${tab.title}\n${address}`;
      } else button.title = tab.url;
      if (!closed && tab.id === active) {
        button.setAttribute("aria-current", "true");
        line.append(label("span", "Current", "browser-tab-search-current"));
      }
      const ordinal = element("span", "browser-tab-search-position", String(position));
      button.append(ordinal, createBrowserTabIcon(tab.url, getIcon(tab.id)), details);
      button.addEventListener("click", () => void choose(tab.id));
      results.append(button);
    }
    results.scrollTop = 0;
  }

  function finish() {
    window.removeEventListener("zicode:locale-changed", refreshFileLabels);
    resize?.disconnect?.();
    dialog.remove();
    onClose(chosen);
  }

  function dismiss() {
    if (!dialog.open) return;
    // Native close is queued. Release the search before the next shortcut.
    dialog.removeEventListener("close", finish);
    dialog.close();
    finish();
  }

  closeOnSearchEscape(dialog, input, dismiss);
  dialog.addEventListener("cancel", event => {
    if (event.defaultPrevented) return;
    event.preventDefault();
    dismiss();
  });
  input.addEventListener("input", render);
  dialog.addEventListener("keydown", event =>
    handleTabSearchKey(event, input, results, () => void choose(matches[0]?.tab.id)));
  const resize = typeof ResizeObserver === "function" ? new ResizeObserver(() => {
    const target = document.activeElement;
    if (dialog.open && target?.parentElement === results) {
      target.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    }
  }) : null;
  resize?.observe(results);
  dialog.addEventListener("close", finish, { once: true });
  const footer = element("footer", "browser-tab-search-footer");
  footer.append(message, close);
  dialog.append(label("h2", heading), input, results, footer);
  document.body.append(dialog);
  render();
  dialog.showModal();
  window.addEventListener("zicode:locale-changed", refreshFileLabels);
  input.focus();
  return dialog;
}
