import { t } from "../studio-browser-sdk.js";
import { bookmarkNameError, bookmarkUrlKey, folderOptions, nextBookmarkPosition } from "./browser-bookmarks-data.js";

function reviewDuplicates(imported, library) {
  const saved = new Set(library.bookmarks.map(bookmarkUrlKey));
  const seen = new Set();
  let withinFile = 0;
  let alreadySaved = 0;
  const unique = imported.bookmarks.filter(bookmark => {
    const url = bookmarkUrlKey(bookmark);
    if (seen.has(url)) {
      withinFile++;
      return false;
    }
    seen.add(url);
    if (!saved.has(url)) return true;
    alreadySaved++;
    return false;
  });
  return { unique, withinFile, alreadySaved };
}

export function createBookmarkTransfer({ invoke, getLibrary, save, isOpen, run, report }) {
  const preview = document.createElement("section");
  preview.className = "browser-bookmark-import ui-panel";
  preview.hidden = true;

  const limits = document.createElement("p");
  limits.className = "browser-bookmark-transfer-limits";
  limits.textContent = t("HTML imports allow up to 32 MiB, 50,000 links and 999 folders per file. The profile has a 4 MiB bookmark storage limit.");
  let pending;

  const button = (label, action) => {
    const node = document.createElement("button");
    node.type = "button";
    node.className = "ui-button ui-button--secondary";
    node.textContent = t(label);
    node.addEventListener("click", () => void run(action));
    return node;
  };

  function clear() {
    pending = null;
    preview.replaceChildren();
    preview.hidden = true;
  }

  function show(result) {
    preview.setAttribute("aria-label", t("Review bookmark import"));
    const summary = document.createElement("p");
    summary.setAttribute("aria-live", "polite");
    const option = document.createElement("label");
    option.className = "browser-bookmark-skip";
    const skip = document.createElement("input");
    skip.type = "checkbox";
    option.append(skip, t("Skip duplicate URLs"));
    const duplicates = document.createElement("p");
    const skipped = document.createElement("p");
    skipped.textContent = t("Skipped {count} unsupported or invalid links.").replace("{count}", String(result.skipped));
    const label = document.createElement("label");
    label.textContent = t("Import folder name");
    const title = document.createElement("input");
    title.className = "ui-input";
    title.value = t("Imported bookmarks");
    title.required = true;
    label.append(title);
    const nameWarning = document.createElement("div");
    nameWarning.setAttribute("role", "alert");
    nameWarning.hidden = true;
    title.addEventListener("input", () => {
      title.removeAttribute("aria-invalid");
      nameWarning.hidden = true;
    });

    let reviewedRevision;
    let analysis;
    let selected;
    function refresh() {
      const current = getLibrary();
      if (!analysis || current.revision !== reviewedRevision) {
        analysis = reviewDuplicates(result, current);
        reviewedRevision = current.revision;
      }
      const { unique, withinFile, alreadySaved } = analysis;
      selected = skip.checked ? unique : result.bookmarks;
      summary.textContent = t("Import {bookmarks} bookmarks and {folders} folders into a new folder.")
        .replace("{bookmarks}", String(selected.length)).replace("{folders}", String(result.folders.length));
      duplicates.textContent = skip.checked
        ? t("Duplicates to skip: {count} ({saved} already bookmarked, {file} repeated in this file).")
          .replace("{count}", String(withinFile + alreadySaved))
          .replace("{saved}", String(alreadySaved)).replace("{file}", String(withinFile))
        : t("Duplicate links to keep: {count}.").replace("{count}", String(withinFile + alreadySaved));
      confirm.disabled = !selected.length && !result.folders.length;
    }
    skip.addEventListener("change", refresh);

    const review = { refresh };
    const confirm = button("Import bookmarks", async () => {
      if (pending !== review || !isOpen()) return;
      const nameError = bookmarkNameError(title.value.trim(), true);
      if (nameError) {
        title.setAttribute("aria-invalid", "true");
        nameWarning.textContent = nameError;
        nameWarning.hidden = false;
        return;
      }
      const current = getLibrary();
      if (current.revision !== reviewedRevision) {
        refresh();
        report(t("Bookmarks changed. Review the updated counts before importing."));
        return;
      }
      const root = crypto.randomUUID();
      const importFolder = { id: root, title: title.value.trim(), parentId: null, position: nextBookmarkPosition(current, null) };
      const folders = [...current.folders, importFolder, ...result.folders.map(folder => ({ ...folder, parentId: folder.parentId ?? root }))];
      const bookmarks = [...current.bookmarks, ...selected.map(bookmark => ({ ...bookmark, folderId: bookmark.folderId ?? root }))];
      await save(folders, bookmarks);
      if (!isOpen()) return;
      clear();
      report(t("Bookmarks imported. Existing bookmarks were kept."));
    });
    const actions = document.createElement("div");
    actions.className = "ui-toolbar";
    actions.append(confirm, button("Cancel import", clear));

    refresh();
    pending = review;
    preview.replaceChildren(summary, option, duplicates, skipped, label, nameWarning, actions);
    preview.hidden = false;
  }

  const importButton = button("Import HTML…", async () => {
    clear();
    const result = await invoke("browser_bookmark_file", { request: { kind: "import" } });
    if (result && isOpen()) show(result);
  });
  const exportButton = button("Export HTML…", async () => {
    clear();
    const library = getLibrary();
    const expectedRevision = library.revision;
    const exportFile = async request => {
      if (!isOpen()) return;
      if (getLibrary().revision !== expectedRevision) {
        clear();
        report(t("Bookmarks changed. Open the bookmark chooser again."));
        return;
      }
      const result = await invoke("browser_bookmark_file", { request: { ...request, expectedRevision } });
      if (!result || !isOpen()) return;
      clear();
      const message = result.downloadStarted ? t("Download requested for {name}") : t("Bookmarks exported to {name}");
      report(message.replace("{name}", result.name));
    };
    if (!library.folders.length) return exportFile({ kind: "export" });

    const choices = document.createElement("div");
    choices.className = "browser-bookmark-export-folders";
    const summary = document.createElement("p");
    summary.setAttribute("role", "status");
    const heading = document.createElement("strong");
    heading.textContent = t("Choose folders to export with their contents");
    const selected = new Set();
    const all = button("Export all bookmarks", () => exportFile({ kind: "export" }));
    const confirm = button("Export selected folders", () => exportFile({ kind: "exportFolders", folderIds: [...selected] }));
    const children = new Map();
    for (const { parentId, id } of library.folders) {
      if (!children.has(parentId)) children.set(parentId, []);
      children.get(parentId).push(id);
    }
    const rows = new Map();
    function update() {
      const included = new Set(selected);
      const inherited = new Set();
      for (const id of included) {
        for (const child of children.get(id) ?? []) {
          inherited.add(child);
          included.add(child);
        }
      }
      for (const [id, input] of rows) {
        input.checked = included.has(id);
        input.disabled = inherited.has(id);
      }
      const count = library.bookmarks.filter(link => included.has(link.folderId)).length;
      summary.textContent = t("Selected folders: {folders}. Bookmarks: {links}.")
        .replace("{folders}", String(included.size)).replace("{links}", String(count));
      confirm.disabled = !selected.size;
      all.disabled = !!selected.size;
    }
    for (const { id, title } of folderOptions(library.folders)) {
      const label = document.createElement("label");
      label.setAttribute("translate", "no");
      label.className = "browser-bookmark-skip";
      const input = document.createElement("input");
      input.type = "checkbox";
      input.addEventListener("change", () => {
        if (input.checked) selected.add(id);
        else selected.delete(id);
        update();
      });
      rows.set(id, input);
      label.append(input, title);
      choices.append(label);
    }
    const actions = document.createElement("div");
    actions.className = "ui-toolbar";
    actions.append(confirm, all, button("Cancel export", clear));
    update();
    pending = { refresh() {
      if (getLibrary().revision === expectedRevision) return;
      clear();
      report(t("Bookmarks changed. Open the bookmark chooser again."));
    } };
    preview.setAttribute("aria-label", heading.textContent);
    preview.replaceChildren(heading, choices, summary, actions);
    preview.hidden = false;
  });
  return { buttons: [importButton, exportButton], limits, preview, refresh: () => pending?.refresh() };
}
