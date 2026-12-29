import { t } from "../studio-browser-sdk.js";
import { showBookmarkOrder } from "./browser-bookmark-order.js";
import { createBookmarkPages } from "./browser-bookmark-pages.js";
import { currentBookmarks, showBookmarkCopies } from "./browser-bookmark-copies.js";
import { createBookmarkSearch } from "./browser-bookmark-search.js";
import { showBookmarkMove } from "./browser-bookmark-move.js";
import { createBookmarkDraftGuard } from "./browser-bookmark-draft.js";
import { isBookmarkRevisionConflict, offerBookmarkReload } from "./browser-bookmark-recovery.js";
import { createBookmarkTransfer } from "./browser-bookmark-transfer.js";
import { closeOnSearchEscape } from "./browser-manager-keyboard.js";
import { createBackgroundOpenButton } from "./browser-background-open.js";
import { bookmarkNameError, bookmarkUrlError, bookmarkUrlKey, createBookmarkFolderIndex, folderOptions, nextBookmarkPosition, orderBookmarkRows, removeBookmarkFolder } from "./browser-bookmarks-data.js";

export function showBrowserBookmarks({ invoke, current, currentSource, bookmarkWindow, editCurrent = false, editShortcut = false, onOpen, onClose }) {
  let library = { revision: 0, folders: [], bookmarks: [] }, editing = null, filter = "*", query = "", busy = false;
  let view = "original", listStart = 0;
  let currentPage = current, addCurrent, cancelChoice, hasConfirmedWrite = false;
  const el = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; };
  const dialog = el("dialog", "browser-bookmarks-dialog ui-panel"); dialog.setAttribute("aria-label", t("Bookmarks"));
  const guard = createBookmarkDraftGuard(dialog);
  dialog.canCloseBookmarkDraft = async () => {
    if (!guard.dirty() || await guard.confirm()) return true;
    guard.restoreFocus();
    return false;
  };
  const requestClose = async () => {
    if (cancelChoice) return cancelChoice();
    if (!guard.dirty() || await dialog.canCloseBookmarkDraft()) dialog.close();
  };
  dialog.addEventListener("cancel", event => { event.preventDefault(); void requestClose(); });
  const beginEdit = async (draft, isCurrent = () => true) => {
    if ((!guard.dirty() || await guard.confirm()) && isCurrent()) { editing = draft; render(); }
  };
  const heading = el("h2", "", t("Bookmarks"));
  const content = el("fieldset", "browser-bookmarks-content");
  const message = el("p"); message.setAttribute("role", "status");
  let recoveryFocus = null;
  const run = async action => {
    if (busy) return; busy = true; content.disabled = true; message.textContent = "";
    try { await action(); }
    catch (error) { message.textContent = t(String(error?.message ?? error)); }
    finally {
      busy = false; content.disabled = false; guard.restoreFocus();
      if (dialog.open && recoveryFocus?.isConnected && [dialog, document.body].includes(document.activeElement)) {
        recoveryFocus.focus();
      }
      recoveryFocus = null;
    }
  };
  const button = (label, action, className = "ui-button ui-button--secondary") => {
    const node = el("button", className, t(label)); node.type = "button";
    node.addEventListener("click", () => void run(action)); return node;
  };
  // Closing the manager is always possible, including during a slow metadata read.
  const close = el("button", "ui-button ui-button--secondary", t("Close")); close.type = "button"; close.addEventListener("click", () => void requestClose());
  const request = request => invoke("browser_bookmarks", { request });
  const save = async (folders, bookmarks, offset = listStart) => {
    const committed = await request({ kind: "save", expectedRevision: library.revision, folders, bookmarks });
    if (!dialog.open) return;
    library = committed;
    listStart = offset;
    hasConfirmedWrite = true;
    editing = null; render(); message.textContent = t("Bookmarks saved");
  };
  const transfer = createBookmarkTransfer({ invoke, getLibrary: () => library, save, isOpen: () => dialog.open, run, report: text => { message.textContent = text; } });
  const newBookmark = () => ({ kind: "bookmark", id: null, title: "", url: "https://", folderId: filter === "*" ? null : filter || null });
  const canBookmarkCurrent = () => Boolean(currentPage) && (currentSource?.isCurrent() ?? true);
  const editorField = () => content.querySelector(".browser-bookmark-editor input") ?? content.querySelector('input[type="search"]');
  const beginCurrent = (shortcut = false, initial = false) => {
    if (!canBookmarkCurrent()) {
      if (addCurrent) addCurrent.disabled = true;
      return;
    }
    const edit = found => {
      const draft = found ? { ...found, kind: "bookmark" } : { ...newBookmark(), title: currentPage.title || currentPage.url, url: currentPage.url };
      return beginEdit(shortcut ? { ...draft, shortcut: true } : draft, canBookmarkCurrent);
    };
    const matches = currentBookmarks(library.bookmarks, currentPage);
    if (matches.length <= 1) return edit(matches[0]);
    cancelChoice = showBookmarkCopies({
      matches, folders: library.folders, url: currentPage.url, content, heading, close, el,
      onPick(item) {
        cancelChoice = null;
        if (!dialog.open) return;
        const current = canBookmarkCurrent();
        if (!item || !current) {
          if (initial) dialog.close();
          else {
            addCurrent.disabled = !current;
            (current ? addCurrent : editorField())?.focus();
          }
          return;
        }
        void run(() => edit(item)).then(() => {
          if (dialog.open && editing?.id === item.id) editorField()?.focus();
        });
      },
    });
  };
  function folderLabel(tag, className, id, title) {
    const node = el(tag, className, title);
    // Only the root and "All bookmarks" are UI labels. Real folder names are user content.
    if (id && id !== "*") node.setAttribute("translate", "no");
    return node;
  }
  function folderSelect(label, value, excludedId = null, all = false) {
    const select = el("select", "ui-select"); select.setAttribute("aria-label", t(label));
    const add = (id, title) => { const option = folderLabel("option", "", id, title); option.value = id; select.append(option); };
    if (all) add("*", t("All bookmarks")); add("", t("Bookmarks root"));
    for (const folder of folderOptions(library.folders, excludedId)) add(folder.id, folder.title);
    select.value = value ?? ""; return select;
  }
  function renderEditor() {
    if (!editing) return null;
    const draft = { ...editing }, isFolder = draft.kind === "folder";
    const form = el("form", "browser-bookmark-editor"); form.setAttribute("aria-label", t(isFolder ? "Folder editor" : "Bookmark editor"));
    const title = el("input", "ui-input"); title.required = true; title.value = draft.title;
    const titleLabel = el("label", "", t(isFolder ? "Folder name" : "Bookmark name")); titleLabel.append(title);
    const parent = folderSelect(isFolder ? "Parent folder" : "Bookmark folder", isFolder ? draft.parentId : draft.folderId, isFolder ? draft.id : null);
    const parentLabel = el("label", "", t(isFolder ? "Parent folder" : "Bookmark folder")); parentLabel.append(parent);
    form.append(titleLabel);
    let url, shortcut;
    if (!isFolder) {
      url = el("input", "ui-input"); url.type = "url"; url.required = true; url.value = draft.url;
      const label = el("label", "", t("Bookmark URL")); label.append(url); form.append(label);
    }
    form.append(parentLabel);
    if (!isFolder) {
      shortcut = el("input"); shortcut.type = "checkbox"; shortcut.checked = !!draft.shortcut;
      const label = el("label", "", t("Show in website shortcuts"));
      label.prepend(shortcut); form.append(label);
    }
    const actions = el("div", "ui-toolbar");
    const submit = el("button", "ui-button ui-button--primary", t("Save")); submit.type = "submit";
    actions.append(submit, button("Cancel", () => beginEdit(null)));
    if (draft.id) actions.append(button(isFolder ? "Delete folder" : "Delete bookmark", async () => {
      if (!await guard.confirm()) return;
      if (isFolder) {
        const next = removeBookmarkFolder(library, draft.id);
        if (filter === draft.id) filter = draft.parentId ?? "";
        await save(next.folders, next.bookmarks);
      } else await save(library.folders, library.bookmarks.filter(item => item.id !== draft.id));
    }, "ui-button ui-button--danger"));
    const error = el("div", "browser-bookmark-help");
    error.id = "bookmark-error-" + crypto.randomUUID();
    error.setAttribute("role", "alert");
    error.hidden = true;
    form.append(error, actions);
    function invalid(field, reason) {
      error.textContent = reason;
      error.hidden = false;
      field.setAttribute("aria-invalid", "true");
      field.setAttribute("aria-describedby", error.id);
      field.focus();
    }
    form.addEventListener("input", () => {
      error.hidden = true;
      for (const field of form.querySelectorAll("[aria-invalid]")) {
        field.removeAttribute("aria-invalid");
        field.removeAttribute("aria-describedby");
      }
    });
    if (isFolder && draft.id) form.append(el("p", "browser-bookmark-help", t("Deleting this folder moves its bookmarks and subfolders to its parent.")));
    form.addEventListener("submit", event => {
      event.preventDefault(); if (!form.reportValidity()) return;
      const nameError = bookmarkNameError(title.value.trim(), isFolder);
      if (nameError) return invalid(title, nameError);
      const addressError = url && bookmarkUrlError(url.value.trim());
      if (addressError) return invalid(url, addressError);
      void run(async () => {
        if (submit.disabled) return;
        const id = draft.id ?? crypto.randomUUID();
        const parentId = parent.value || null;
        const previousParent = isFolder ? draft.parentId : draft.folderId;
        const position = draft.id && previousParent === parentId ? draft.position : nextBookmarkPosition(library, parentId);
        const placement = position === undefined ? {} : { position };
        const item = isFolder
          ? { id, title: title.value.trim(), parentId, ...placement }
          : { id, title: title.value.trim(), url: url.value.trim(), folderId: parentId, ...placement, ...(shortcut.checked ? { shortcut: true } : {}) };
        const list = isFolder ? library.folders : library.bookmarks;
        const next = draft.id ? list.map(old => old.id === id ? item : old) : [...list, item];
        try {
          await save(isFolder ? next : library.folders, isFolder ? library.bookmarks : next);
        } catch (error) {
          if (isFolder || !isBookmarkRevisionConflict(error)) throw error;
          if (!dialog.open || !form.isConnected) return;
          offerBookmarkReload({
            form, submit, parent, base: library, id: draft.id, button,
            read: () => request({ kind: "list" }),
            focusAfter: node => { recoveryFocus = node; },
            accept(latest, position) {
              const destination = parent.value;
              library = latest;
              draft.position = position;
              const updated = folderSelect("Bookmark folder", destination);
              parent.replaceChildren(...updated.options);
              parent.value = destination;
              render({ retainedEditor: form });
            },
          });
        }
      });
    });
    return form;
  }
  function render({ retainedEditor } = {}) {
    if (!dialog.isConnected) return;
    const toolbar = el("div", "ui-toolbar browser-bookmark-toolbar");
    addCurrent = button("Bookmark this page", beginCurrent);
    addCurrent.disabled = !canBookmarkCurrent();
    toolbar.append(addCurrent, button("New bookmark", () => beginEdit(newBookmark())),
      button("New folder", () => beginEdit({ kind: "folder", id: null, title: "", parentId: filter === "*" ? null : filter || null })));
    if (!editing) {
      if (bookmarkWindow) toolbar.append(button("Bookmark window tabs", () => bookmarkWindow({
        owner: dialog, library, save, run,
        readLibrary: () => request({ kind: "list" }),
        acceptLibrary(latest) { library = latest; render(); },
      })));
      const move = el("button", "ui-button ui-button--secondary", t("Move bookmarks"));
      move.type = "button";
      move.disabled = !library.bookmarks.length || !library.folders.length;
      move.addEventListener("click", () => {
        message.textContent = "";
        showBookmarkMove({ content, library, button, el, folderSelect, save, cancel: render });
      });
      toolbar.append(move, button("Reload bookmarks", async () => { library = await request({ kind: "list" }); render(); }), ...transfer.buttons);
    }
    const search = el("input", "ui-input"); search.type = "search"; search.value = query; search.placeholder = t("Search bookmarks"); search.setAttribute("aria-label", t("Search bookmarks"));
    closeOnSearchEscape(dialog, search, requestClose);
    if (filter !== "*" && filter && !library.folders.some(f => f.id === filter)) filter = "";
    const folders = folderSelect("Show folder", filter, null, true);
    const views = el("select", "ui-select");
    views.setAttribute("aria-label", t("Bookmark view"));
    for (const [id, title] of [["original", t("Original order")], ["title", t("Sort by title")],
      ["url", t("Sort by URL")], ["duplicates", t("Duplicate URLs")], ["shortcuts", t("Website shortcuts")]]) {
      const option = el("option", "", title);
      option.value = id;
      views.append(option);
    }
    views.value = view;
    const filters = el("div", "browser-bookmark-filters"); filters.append(search, folders, views);
    const list = el("div", "browser-bookmark-list"); list.setAttribute("role", "list");
    const reorder = el("button", "ui-button ui-button--secondary ui-button--sm", t("Arrange folder"));
    reorder.type = "button";
    reorder.addEventListener("click", () => {
      if (filter === "*" || query.trim() || view !== "original" || editing) return;
      showBookmarkOrder({ library, parent: filter || null, content, save, el, button, cancel: render, start: listStart });
    });
    const location = el("nav", "ui-toolbar browser-bookmark-location");
    location.setAttribute("aria-label", t("Bookmark location"));
    const index = createBookmarkFolderIndex(library.folders);
    const lookup = createBookmarkSearch();
    const describeLocation = parent => index.describe(parent);
    const locationLabel = parent => {
      const label = folderLabel("span", "browser-bookmark-path", parent, describeLocation(parent));
      label.title = label.textContent;
      return label;
    };
    const showFolderLink = () => view === "duplicates" || view === "shortcuts";
    const openFolder = (id, target) => {
      if (showFolderLink()) view = views.value = "original";
      filter = id;
      query = "";
      search.value = "";
      folders.value = id;
      renderLocation().focus();
      renderList(0, target);
    };
    const folderButton = (id, title, className, target) => {
      const link = folderLabel("button", className, id, title);
      link.type = "button";
      link.addEventListener("click", () => openFolder(id, target));
      return link;
    };
    function renderLocation() {
      location.replaceChildren();
      const path = [{ id: "*", title: t("All bookmarks") }];
      if (filter !== "*") path.push({ id: "", title: t("Bookmarks root") },
        ...index.path(filter).map(folder => ({ id: folder.id, title: index.name(folder) })));
      const currentFolder = path.pop();
      for (const folder of path) {
        const link = folderButton(folder.id, folder.title, "ui-button ui-button--sm ui-button--ghost");
        link.title = folder.title;
        const divider = el("span", "", "/"); divider.setAttribute("aria-hidden", "true");
        location.append(link, divider);
      }
      const current = folderLabel("span", "browser-bookmark-path", currentFolder.id, currentFolder.title);
      current.title = currentFolder.title;
      current.tabIndex = -1;
      current.setAttribute("aria-current", "location");
      location.append(current);
      return current;
    }
    const showLocation = () => showFolderLink() || filter === "*" || Boolean(query.trim());
    function folderRow(folder) {
      const row = el("div", "browser-bookmark-row"); row.setAttribute("role", "listitem"); row.dataset.folderId = folder.id;
      const title = index.name(folder);
      const name = folderButton(folder.id, title, "ui-button ui-button--secondary");
      name.setAttribute("aria-label", `${t("Open folder")}: ${title}`);
      const edit = button("Edit", () => beginEdit({ kind: "folder", ...folder })); edit.setAttribute("aria-label", `${t("Edit folder")}: ${title}`);
      const details = el("div", "browser-bookmark-details"); details.append(name);
      if (showLocation()) details.append(locationLabel(folder.parentId));
      row.append(details, edit);
      return row;
    }
    function bookmarkRow(bookmark, position) {
      const row = el("div", "browser-bookmark-row"); row.setAttribute("role", "listitem"); row.dataset.bookmarkId = bookmark.id;
      const details = el("div", "browser-bookmark-details");
      const open = button("", async () => { if (!await guard.confirm()) return; await onOpen(bookmark); dialog.close(); });
      open.setAttribute("translate", "no");
      open.textContent = bookmark.title;
      open.setAttribute("aria-label", `${t("Open bookmark")}: ${bookmark.title}`);
      const source = el("span", "browser-bookmark-url", lookup.address(bookmark.url));
      source.id = `browser-bookmark-url-${position}`;
      source.title = bookmark.url;
      details.append(open, source);
      let description = source.id, metadata = details;
      if (bookmark.shortcut) {
        const mark = el("span", "browser-bookmark-mark", t("Website shortcut"));
        mark.id = `browser-bookmark-mark-${position}`;
        description += ` ${mark.id}`;
        metadata = el("div", "browser-bookmark-metadata");
        metadata.append(mark);
        details.append(metadata);
      }
      if (showFolderLink()) {
        const path = describeLocation(bookmark.folderId);
        const link = folderButton(bookmark.folderId ?? "", path, "browser-bookmark-path ui-button ui-button--sm ui-button--ghost", bookmark);
        link.setAttribute("aria-label", `${t("Show folder")}: ${path}`);
        link.title = path;
        metadata.append(link);
      } else if (showLocation()) metadata.append(locationLabel(bookmark.folderId));
      const edit = button("Edit", () => beginEdit({ kind: "bookmark", ...bookmark })); edit.setAttribute("aria-label", `${t("Edit bookmark")}: ${bookmark.title}`);
      const actions = el("div", "ui-toolbar");
      const background = createBackgroundOpenButton(bookmark, { onOpen, run, message });
      for (const control of [open, background, edit]) control.setAttribute("aria-describedby", description);
      actions.append(background, edit);
      row.append(details, actions);
      return row;
    }
    const pages = createBookmarkPages(list, (rows, start) => {
      listStart = start;
      list.append(...rows.map((entry, i) => entry.url ? bookmarkRow(entry, start + i) : folderRow(entry)));
      if (!rows.length) {
        const empty = { duplicates: "No duplicate URLs in this view", shortcuts: "No website shortcuts in this view" };
        list.append(el("p", "", t(empty[view] ?? "No bookmarks in this view")));
      }
    });
    function renderList(start = 0, target) {
      const rows = bookmarkResults(library, index, lookup, { filter, term: query.trim().toLocaleLowerCase(), view });
      if (!showLocation() && view === "original" && !editing && rows.length > 1) location.append(reorder);
      else reorder.remove();
      const position = target ? rows.indexOf(target) : -1;
      pages.show(rows, position < 0 ? start : position);
      if (position >= 0) list.children[position - listStart].querySelector("button").focus();
    }
    views.addEventListener("change", () => { view = views.value; renderList(); });
    search.addEventListener("input", () => { query = search.value; renderList(); });
    folders.addEventListener("change", () => { filter = folders.value; renderLocation(); renderList(); });
    content.replaceChildren(toolbar);
    if (!editing) {
      transfer.refresh();
      content.append(transfer.limits, transfer.preview);
    }
    const editor = retainedEditor ?? renderEditor();
    // Keep the original input nodes and dirty baseline through a read-only refresh.
    if (!retainedEditor) guard.track(editor);
    if (editor) content.append(editor);
    content.append(filters, location, pages.nav, list);
    renderLocation();
    renderList(listStart);
  }
  const header = document.createElement("header");
  header.className = "browser-library-heading";
  header.append(heading, close);
  const retry = el("button", "ui-button ui-button--secondary", t("Reload bookmarks"));
  retry.type = "button";
  retry.addEventListener("click", () => void loadInitial());
  async function loadInitial() {
    if (busy) return;
    const previous = document.activeElement;
    let loaded = false;
    await run(async () => {
      message.textContent = t("Loading…");
      const saved = await request({ kind: "list" });
      if (!dialog.open) return;
      library = saved;
      message.textContent = "";
      if (editShortcut && !current) await beginEdit({ ...newBookmark(), shortcut: true });
      else if ((editShortcut || editCurrent) && canBookmarkCurrent()) await beginCurrent(editShortcut, true);
      else render();
      loaded = true;
    });
    if (!dialog.open) return;
    const active = document.activeElement;
    const restore = active === previous ||
      (previous === retry && [dialog, document.body].includes(active));
    if (!loaded) {
      if (!retry.isConnected) content.append(retry);
      if (restore) retry.focus({ preventScroll: true });
    } else if (restore) {
      editorField()?.focus({ preventScroll: true });
    }
  }
  dialog.append(header, content, message);
  dialog.addEventListener("close", () => { dialog.remove(); onClose(hasConfirmedWrite ? library : null); }, { once: true });
  document.body.append(dialog); dialog.showModal(); close.focus();
  void loadInitial();
  // Read the optional page details outside the saved-library loading state.
  if (currentSource) void currentSource.read().then(page => {
    if (!page || !dialog.open || !currentSource.isCurrent()) return;
    currentPage = page;
    if (addCurrent) addCurrent.disabled = false;
  });
  return dialog;
}

function bookmarkResults(library, index, lookup, { filter, term, view }) {
  // Shortcut results have no folder rows. Include descendants even without a search term.
  const recursive = Boolean(term) || view === "shortcuts";
  const inView = parent => filter === "*" || (parent ?? "") === filter ||
    (recursive && (filter === "" || index.path(parent).some(folder => folder.id === filter)));
  const matches = b => inView(b.folderId) && lookup.matches(b, term);
  if (view === "shortcuts") return library.bookmarks.filter(bookmark => bookmark.shortcut && matches(bookmark));
  if (view === "duplicates") {
    // A matching entry brings its whole group into view, including other folders.
    const groups = new Map();
    for (const bookmark of library.bookmarks) {
      const key = bookmarkUrlKey(bookmark);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(bookmark);
    }
    return Array.from(groups.values()).filter(group => group.length > 1 && group.some(matches)).flat();
  }
  const rows = library.folders
    .filter(f => inView(f.parentId) && f.title.toLocaleLowerCase().includes(term))
    .concat(library.bookmarks.filter(matches));
  // Positions are relative to one folder, not a flat search across the library.
  if (filter !== "*" && !term) rows.sort(orderBookmarkRows);
  if (view === "url" || view === "title") {
    const collator = new Intl.Collator(document.documentElement.lang || undefined, { numeric: true });
    rows.sort((a, b) => collator.compare(a[view] ?? "", b[view] ?? ""));
  }
  return rows;
}
