import { t } from "../studio-browser-sdk.js";
import { nextBookmarkPosition } from "./browser-bookmarks-data.js";

export function setupWindowBookmarkSave(options, form) {
  const { owner, run, save, readWindow, readLibrary, acceptLibrary } = options;
  const { dialog, items, name, selection, status, actions, confirm, cancel } = form;
  let base = options.library;
  const open = () => owner.open && dialog.open;
  const reload = document.createElement("button");
  reload.type = "button";
  reload.className = "ui-button ui-button--secondary";
  reload.textContent = t("Reload and keep selected tabs");
  status.id = `window-bookmarks-${crypto.randomUUID()}`;
  reload.setAttribute("aria-describedby", status.id);

  async function sameWindow() {
    const current = await readWindow();
    if (!open()) return false;
    if (JSON.stringify(current) === JSON.stringify(items)) return true;
    reload.remove();
    status.textContent = t("Window tabs changed. Cancel and review them again.");
    return false;
  }

  reload.addEventListener("click", () => void run(async () => {
    reload.disabled = true;
    try {
      if (!await sameWindow()) return;
      const latest = await readLibrary();
      if (!open() || !await sameWindow()) return;
      if (!Number.isSafeInteger(latest?.revision) || latest.revision <= base.revision ||
        !Array.isArray(latest.folders) || !Array.isArray(latest.bookmarks)) {
        throw Error("Invalid bookmark revision");
      }
      // The manager owns the revision used by save. Refresh its list as well as
      // our snapshot, without replacing the nested dialog or replaying the save.
      acceptLibrary(latest);
      base = latest;
      reload.remove();
      name.disabled = false;
      selection.setLocked(false);
      status.textContent += ` · ${t("Bookmarks reloaded. Check your selection before saving.")}`;
      name.focus();
    } catch {
      status.textContent = t("Could not reload bookmarks. Your selected tabs are still here.");
    } finally {
      reload.disabled = false;
      if (open() && name.disabled) {
        (reload.isConnected ? reload : cancel).focus();
      }
    }
  }));

  confirm.addEventListener("click", () => void run(async () => {
    const picked = selection.selected();
    const folderName = name.value.trim();
    if (!open() || name.disabled || confirm.disabled || !picked.length || !folderName || form.nameTooLong()) return;
    selection.setLocked(true);
    confirm.disabled = cancel.disabled = name.disabled = true;
    try {
      if (!await sameWindow()) return;
      const folder = { id: crypto.randomUUID(), title: folderName, parentId: null, position: nextBookmarkPosition(base, null) };
      const additions = picked.map(({ title, url }, position) => ({
        id: crypto.randomUUID(), folderId: folder.id, title, url, position,
      }));
      try {
        await save([...base.folders, folder], [...base.bookmarks, ...additions]);
      } catch (error) {
        const reason = error?.message ?? error;
        if (reason !== "Bookmarks changed; reload before saving" && reason !== "stale_bookmarks") throw error;
        if (!open()) return;
        status.textContent = t("Bookmarks changed. Reload to keep your folder name and selected tabs.");
        actions.prepend(reload);
        return;
      }
      dialog.close();
    } catch {
      status.textContent = t("Could not save the folder. Cancel and reload bookmarks.");
    } finally {
      cancel.disabled = false;
      if (open()) (reload.isConnected ? reload : cancel).focus();
    }
  }));
}
