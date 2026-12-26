import { t } from "../studio-browser-sdk.js";
import { createBookmarkFolderIndex } from "./browser-bookmarks-data.js";

export function isBookmarkRevisionConflict(error) {
  const reason = error?.message ?? error;
  return reason === "Bookmarks changed; reload before saving" || reason === "stale_bookmarks";
}

function sameFolder(before, after, id) {
  if (!id) return true;
  const previous = before.path(id), current = after.path(id);
  return previous.length > 0 && previous.length === current.length &&
    previous.every((entry, i) => entry.id === current[i].id && entry.title === current[i].title);
}

function checkReload(base, latest, id, destination) {
  if (!Number.isSafeInteger(latest?.revision) || latest.revision <= base.revision ||
    !Array.isArray(latest.folders) || !Array.isArray(latest.bookmarks)) {
    return { error: t("Could not reload bookmarks. Your edits are still here. Try again.") };
  }
  const original = id && base.bookmarks.find(item => item.id === id);
  const current = id && latest.bookmarks.find(item => item.id === id);
  if (id && (!original || !current || original.title !== current.title || original.url !== current.url ||
    (original.folderId ?? null) !== (current.folderId ?? null) || !!original.shortcut !== !!current.shortcut)) {
    return { error: t("This bookmark changed or was deleted. Your edits are still here. Nothing was saved.") };
  }
  const before = createBookmarkFolderIndex(base.folders), after = createBookmarkFolderIndex(latest.folders);
  if (!sameFolder(before, after, original?.folderId) || !sameFolder(before, after, destination)) {
    return { error: t("A bookmark folder changed or was deleted. Your edits are still here. Nothing was saved.") };
  }
  // An unrelated insertion can change this row's sort position without editing it.
  return { position: current?.position };
}

export function offerBookmarkReload({ form, submit, parent, base, id, button, read, accept, focusAfter }) {
  form.querySelector(".browser-bookmark-recovery")?.remove();
  submit.disabled = true;
  const notice = document.createElement("div");
  notice.className = "browser-bookmark-help browser-bookmark-recovery";
  const status = document.createElement("span");
  status.setAttribute("role", "status");
  status.id = `bookmark-reload-${crypto.randomUUID()}`;
  status.textContent = t("Bookmarks changed in another window. Reload before saving.");
  const reload = button("Reload and keep edits", async () => {
    let latest, check;
    try {
      latest = await read();
      if (!form.isConnected || !form.closest("dialog[open]")) return;
      check = checkReload(base, latest, id, parent.value);
    } catch {
      if (!form.isConnected || !form.closest("dialog[open]")) return;
      check = { error: t("Could not reload bookmarks. Your edits are still here. Try again.") };
    }
    if (check.error) {
      status.textContent = check.error;
      focusAfter(reload);
      return;
    }
    accept(latest, check.position);
    reload.remove();
    status.textContent = t("Latest bookmarks loaded. Review your edits and save again.");
    submit.disabled = false;
    focusAfter(submit);
  });
  reload.setAttribute("aria-describedby", status.id);
  notice.append(status, reload);
  form.append(notice);
  focusAfter(reload);
}
