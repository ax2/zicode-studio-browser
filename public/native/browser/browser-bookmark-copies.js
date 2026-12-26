import { t } from "../studio-browser-sdk.js";
import { createBookmarkPages } from "./browser-bookmark-pages.js";
import { readableAddress } from "./browser-readable-address.js";
import { bookmarkUrlKey, createBookmarkFolderIndex } from "./browser-bookmarks-data.js";

export function currentBookmarks(bookmarks, page) {
  const key = bookmarkUrlKey(page);
  return bookmarks.filter(item => item.url === key || bookmarkUrlKey(item) === key);
}

// Keep the original fields mounted, including unsaved edits and the manager's
// filters. Choosing a copy still goes through the normal draft guard.
export function showBookmarkCopies({ matches, folders, url, content, heading, close, el, onPick }) {
  const index = createBookmarkFolderIndex(folders);
  const section = el("section", "browser-bookmark-copies");
  const title = t("Choose a bookmark to edit");
  section.setAttribute("aria-label", title);
  const address = el("p", "browser-bookmark-url", readableAddress(url));
  address.title = url;
  address.translate = false;
  const list = el("div", "browser-bookmark-list");
  const finish = item => {
    if (!section.isConnected) return;
    section.remove();
    content.hidden = false;
    heading.textContent = t("Bookmarks");
    close.textContent = t("Close");
    onPick(item);
  };
  const pages = createBookmarkPages(list, (rows, start) => {
    for (const [i, item] of rows.entries()) {
      const choice = el("button", "ui-button ui-button--secondary browser-bookmark-copy");
      choice.type = "button";
      choice.title = item.url;
      const number = el("span", "browser-bookmark-position", String(start + i + 1));
      const details = el("span", "browser-bookmark-details");
      details.translate = false;
      details.append(el("strong", "", item.title), el("span", "browser-bookmark-path", index.describe(item.folderId)));
      if (item.url !== url) details.append(el("span", "browser-bookmark-url", item.url));
      choice.append(number, details);
      if (item.shortcut) choice.append(el("span", "browser-bookmark-shortcut", t("Website shortcut")));
      choice.addEventListener("click", () => finish(item));
      list.append(choice);
    }
  });
  pages.show(matches);
  section.append(address, pages.nav, list);
  heading.textContent = title;
  close.textContent = t("Cancel");
  content.hidden = true;
  content.after(section);
  list.querySelector("button").focus();
  return () => finish(null);
}
