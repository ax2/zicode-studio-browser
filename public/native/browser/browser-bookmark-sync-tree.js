import { randomId, t } from "../studio-browser-sdk.js";
import { bookmarkFolderLabel, bookmarkUrlError, createBookmarkFolderIndex, orderBookmarkRows } from "./browser-bookmarks-data.js";

const exclusionLabels = {
  changedOnBothDevices: "Both devices changed the same field. This bookmark will stay unchanged.",
  existingBookmark: "An entry with this ID already exists in this window.",
  existingParent: "This existing folder stays in place. You can select new entries inside it.",
  incompatibleFolder: "A folder conflict with an existing entry prevents adding this item.",
};

function element(tag, label) {
  const node = document.createElement(tag);
  if (label) {
    node.dataset.i18nText = label;
    node.textContent = t(label);
  }
  return node;
}

function folderPath(names) {
  if (!names) return null;
  return names.length ? names.map(bookmarkFolderLabel).join(" › ") : t("Bookmarks root");
}

const hasText = value => typeof value === "string" && Boolean(value.trim());
const hasPath = names => Array.isArray(names) && names.every(hasText);

function canReview(change, entry, folder) {
  if (!change) return false;
  const { kind, title, previousTitle, titleConflict, url, previousUrl, urlConflict, destination } = change;
  if ((titleConflict != null && typeof titleConflict !== "boolean") ||
      (urlConflict != null && typeof urlConflict !== "boolean")) return false;
  const hasTitle = title != null || previousTitle != null || titleConflict === true;
  const hasUrl = url != null || previousUrl != null || urlConflict === true;
  // The host copies changed values from this entry but resolves paths in the receiving library.
  const titleMatches = title === entry.title && hasText(previousTitle);
  if (folder) return kind === "folderTitle" && destination == null && !hasUrl && titleMatches;
  if (kind === "restore") return !hasTitle && !hasUrl && destination == null;
  if (kind !== "update") return false;
  if (hasTitle && !titleMatches) return false;
  if (hasUrl && (url !== entry.url || !hasText(previousUrl))) return false;
  if (destination != null && !(hasPath(destination.previous) && hasPath(destination.incoming))) return false;
  return hasTitle || hasUrl || destination != null;
}

// Keep these labels local. A send preview can omit siblings and renumber positions.
function duplicateBookmarkPositions(bookmarks) {
  const titles = new Map();
  for (const entry of bookmarks) {
    const title = entry.title.trim().replace(/\s+/gu, " ").normalize();
    if (!titles.has(title)) titles.set(title, new Map());
    const folders = titles.get(title);
    if (!folders.has(entry.folderId)) folders.set(entry.folderId, []);
    folders.get(entry.folderId).push(entry);
  }
  const positions = new Map();
  for (const folders of titles.values()) {
    for (const group of folders.values()) {
      if (folders.size === 1 && group.length === 1) continue;
      group.sort(orderBookmarkRows).forEach((entry, index) => {
        positions.set(entry.id, group.length === 1 ? "" : ` · ${index + 1}/${group.length}`);
      });
    }
  }
  return positions;
}

// Confirm only a complete preview. The host still resolves and validates the destination.
export function createBookmarkSyncTree(
  tree,
  { selectable = false, restoring = false, selectionExclusions = [], linkChanges = {}, onSelection = () => {}, catalogLabels } = {},
) {
  function invalid() {
    throw new Error(restoring ? "This bookmark version is unavailable. Review another version." : "Browser sync preview is unavailable");
  }
  if (!Array.isArray(tree?.folders) || !Array.isArray(tree.bookmarks) || !Array.isArray(selectionExclusions)) invalid();
  if (linkChanges != null && (typeof linkChanges !== "object" || Array.isArray(linkChanges))) invalid();
  const { bookmarks } = tree;
  const group = element("fieldset");
  group.className = "browser-bookmark-sync-tree";
  group.append(element("legend", selectable ? "Select bookmarks and folders" : "Bookmarks in this transfer"));
  const entries = new Map(), inputs = new Map();
  const decisions = new Map(), exclusions = new Map();
  const parents = new Map(), folderIds = new Set();
  const changes = new Map(Object.entries(linkChanges ?? {}));
  function add(entry, folder) {
    if (!hasText(entry?.id) || parents.has(entry.id) || !hasText(entry.title) || (!folder && !hasText(entry.url))) invalid();
    if (entry.position != null && (!Number.isInteger(entry.position) || entry.position < 0 || entry.position > 0xffffffff)) invalid();
    if (changes.has(entry.id) && !canReview(changes.get(entry.id), entry, folder)) invalid();
    if (folder) folderIds.add(entry.id);
    const parent = folder ? entry.parentId : entry.folderId;
    parents.set(entry.id, parent);
    if (!entries.has(parent)) entries.set(parent, []);
    entries.get(parent).push(entry);
  }
  for (const folder of tree.folders) add(folder, true);
  for (const bookmark of bookmarks) add(bookmark, false);
  const labels = catalogLabels ?? { folders: tree.folders, positions: duplicateBookmarkPositions(bookmarks) };
  const { folders } = labels;
  for (const item of selectionExclusions) {
    if (!parents.has(item?.id) || !hasText(item.reason) || changes.has(item.id)) invalid();
    exclusions.set(item.id, item.reason);
  }
  for (const id of changes.keys()) if (!parents.has(id)) invalid();
  let folderIndex = createBookmarkFolderIndex(folders);
  // Reformat paths and accessible names in place so choices and focus survive a locale change.
  const updates = [];
  function localize(update) {
    updates.push(update);
    update();
  }
  function refreshLanguage() {
    folderIndex = createBookmarkFolderIndex(folders);
    for (const update of updates) update();
  }
  const selection = () => [...inputs].filter(([, input]) => input.checked && !input.disabled).map(([id]) => id);
  const reminder = element("div");
  reminder.setAttribute("aria-live", "polite");
  reminder.setAttribute("aria-atomic", "true");
  function updateSelection() {
    const selected = selection();
    if (decisions.size) {
      // Follow the displayed tree, even if the user checked the last bookmark first.
      const missing = selected.flatMap(id => Object.values(decisions.get(id) ?? {})).filter(choice => !choice.value);
      reminder.replaceChildren();
      if (missing.length) {
        const jump = element("button");
        jump.type = "button";
        jump.className = "ui-button ui-button--secondary";
        const label = element("span", "Review unresolved fields");
        jump.append(label, ` (${missing.length})`);
        jump.onclick = () => {
          missing[0].focus({ preventScroll: true });
          missing[0].scrollIntoView?.({ block: "center" });
        };
        reminder.append(jump);
      }
    }
    onSelection(selected);
  }
  const ordered = [];
  function children(parent) {
    const list = element("ul");
    for (const entry of (entries.get(parent) ?? []).sort(orderBookmarkRows)) {
      ordered.push(entry);
      const row = element("li");
      const label = element(selectable ? "label" : "div");
      if (selectable) {
        const check = document.createElement("input");
        check.type = "checkbox";
        check.value = entry.id;
        check.disabled = exclusions.has(entry.id);
        check.onchange = () => {
          for (const choice of Object.values(decisions.get(entry.id) ?? {})) {
            choice.disabled = !check.checked;
            if (!check.checked) choice.value = "";
          }
          updateSelection();
        };
        inputs.set(entry.id, check);
        label.append(check);
      }
      const change = changes.get(entry.id);
      const title = element("span");
      const rename = change?.kind === "folderTitle";
      if (rename) {
        title.append(element("strong", "Review folder name"));
      } else if (change?.kind === "restore") {
        title.append(element("strong", "Restore a locally deleted bookmark"));
      } else if (change?.kind === "update") {
        title.append(element("strong", "Update this bookmark"));
      }
      const displayTitle = () => folderIds.has(entry.id) ? folderIndex.name(entry) : entry.title;
      if (title.hasChildNodes()) title.append(" ");
      const original = element("bdi");
      original.setAttribute("translate", "no");
      if (folderIds.has(entry.id)) localize(() => { original.textContent = displayTitle(); });
      else original.textContent = entry.title;
      title.append(original);
      label.append(title);
      const position = labels.positions.get(entry.id);
      const context = position === undefined ? null : element("small");
      if (context) {
        context.setAttribute("translate", "no");
        context.dir = "auto";
        localize(() => { context.textContent = folderIndex.describe(entry.folderId) + position; });
        label.append(context);
      }
      if (entry.url && !change?.url) {
        const url = element("code");
        url.textContent = entry.url;
        label.append(url);
      }
      row.append(label);
      if (rename || change?.kind === "update") {
        if (rename) row.append(element("small", restoring
          ? "Only the folder name is reviewed. Review the saved version again after the names match."
          : "Only the folder name is reviewed. Transfer blocked children again after the names match."));
        for (const [field, key, previous, next] of [
          ["Title", "title", change.previousTitle, change.title],
          ["URL", "url", change.previousUrl, change.url],
          ["Bookmark location", "destination", change.destination?.previous, change.destination?.incoming],
        ]) {
          if (next == null) continue;
          if (rename || key === "destination" || change[`${key}Conflict`]) {
            const block = element("div");
            block.className = "browser-bookmark-conflict";
            const name = element("strong", field);
            const choice = element("select");
            choice.className = "ui-select";
            choice.disabled = true;
            localize(() => {
              const parts = [displayTitle(), context?.textContent, t(field)];
              choice.setAttribute("aria-label", parts.filter(Boolean).join(" · "));
            });
            for (const [value, labelKey] of [
              ["", "Choose a value"], ["local", "Keep local value"],
              ["incoming", restoring ? "Use the saved version" : "Use incoming value"],
            ]) {
              const option = element("option", labelKey);
              option.value = value;
              choice.add(option);
            }
            choice.onchange = updateSelection;
            if (!decisions.has(entry.id)) decisions.set(entry.id, {});
            decisions.get(entry.id)[key] = choice;
            block.append(name, choice);
            const valueText = value => key === "destination" ? folderPath(value) : value;
            const values = [
              () => t("Local value") + " · " + valueText(previous),
              () => t(restoring ? "Saved version" : "Other device") + " · " + valueText(next),
            ];
            if (key === "destination" && valueText(previous) === valueText(next)) {
              values.push(() => t("The paths have identical folder names. Check the destination in the tree before choosing."));
            }
            const prefix = "bookmark-value-" + randomId();
            const descriptions = values.map((value, index) => {
              const line = element("small");
              line.id = prefix + "-" + index;
              localize(() => { line.textContent = value(); });
              block.append(line);
              return line.id;
            });
            choice.setAttribute("aria-describedby", descriptions.join(" "));
            row.append(block);
            continue;
          }
          const diff = element("small");
          localize(() => { diff.textContent = `${t(field)} · ${previous} → ${next}`; });
          label.append(diff);
        }
      }
      const exclusion = exclusionLabels[exclusions.get(entry.id)];
      if (selectable && exclusion) label.append(element("small", exclusion));
      if (folderIds.has(entry.id) && entries.has(entry.id)) row.append(children(entry.id));
      list.append(row);
    }
    return list;
  }
  if (tree.folders.length || bookmarks.length) {
    if (selectable) group.append(element("p", "Parent folders are included with selected entries."));
    group.append(children(null));
    if (decisions.size) group.append(reminder);
    // Duplicates are rejected above, so any unreachable row means a broken parent or cycle.
    if (ordered.length !== parents.size) invalid();
  } else {
    group.append(element("p", "This browser window has no bookmarks."));
  }
  function approval() {
    const bookmarkIds = selection();
    const reviewedChanges = bookmarkIds.filter(id => changes.has(id));
    const result = reviewedChanges.length ? { bookmarkIds, reviewedChanges } : { bookmarkIds };
    for (const id of reviewedChanges) {
      if (!decisions.has(id)) continue;
      const fields = Object.entries(decisions.get(id));
      if (fields.some(([, choice]) => !choice.value)) return null;
      result.conflictChoices ??= {};
      result.conflictChoices[id] = Object.fromEntries(fields.map(([key, choice]) => [key, choice.value]));
    }
    return result;
  }
  // The host includes ancestors implicitly. Only explicit checks belong in the request.
  function withParents(selected) {
    const included = new Set();
    for (let id of selected) {
      while (id != null && !included.has(id)) {
        included.add(id);
        id = parents.get(id);
      }
    }
    return included;
  }
  const countWithParents = selected => withParents(selected).size;

  // Compare the displayed order, not absolute positions: omitted siblings may leave gaps.
  function transferRows(selected) {
    const included = selected && withParents(selected);
    return ordered.filter(entry => !included || included.has(entry.id)).map(entry => {
      const folder = folderIds.has(entry.id);
      let url = null;
      if (!folder) {
        if (bookmarkUrlError(entry.url)) invalid();
        const address = new URL(entry.url);
        // Strip local-only information from the expectation, never from the returned preview.
        if (included) address.search = address.hash = "";
        url = address.href;
      }
      return [entry.id, parents.get(entry.id), folder, entry.title, url];
    });
  }
  return { element: group, labels, selection, approval, countWithParents, transferRows, refreshLanguage };
}
