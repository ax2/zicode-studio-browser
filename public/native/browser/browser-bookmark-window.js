import { t } from "../studio-browser-sdk.js";
import { nextBookmarkPosition } from "./browser-bookmarks-data.js";
import { createWindowBookmarkSelection } from "./browser-bookmark-window-selection.js";

// Match the browser's public-web address policy without resolving hosts or fetching pages.
function ordinaryHost(hostname) {
  const host = hostname.replace(/\.+$/, "");
  if (host.startsWith("[")) {
    const [first, second] = host.slice(1, -1).split(":").map(value => Number.parseInt(value || "0", 16));
    return first >= 0x2000 && first <= 0x3fff && first !== 0x2002 &&
      !(first === 0x2001 && (second <= 0x1ff || second === 0xdb8)) && !(first === 0x3fff && second < 0x1000);
  }
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    const [a, b, c] = host.split(".").map(Number);
    return a > 0 && a < 224 && a !== 10 && a !== 127 &&
      !(a === 100 && b >= 64 && b <= 127) && !(a === 169 && b === 254) &&
      !(a === 172 && b >= 16 && b <= 31) && !(a === 192 && (b === 168 || (b === 0 && [0, 2].includes(c)))) &&
      !(a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) && !(a === 203 && b === 0 && c === 113);
  }
  return host.includes(".") && !/\.(?:localhost|local|internal|invalid|test)$/.test(host);
}

const bytes = value => new TextEncoder().encode(value).length;

export function bookmarkCandidates(tabs) {
  const candidates = [];
  for (const tab of tabs) {
    if (tab.private || tab.localDocument || tab.localPdf || tab.popupOpener || tab.popupRequest) continue;
    if (!/^https?:\/\//i.test(tab.url) || !URL.canParse(tab.url)) continue;
    const url = new URL(tab.url);
    if (url.username || url.password || !ordinaryHost(url.hostname) || bytes(tab.url) > 16384) continue;
    const title = tab.title?.trim() || tab.url;
    candidates.push({ id: tab.id, url: tab.url, title: bytes(title) <= 4096 ? title : tab.url.slice(0, 1024) });
  }
  return candidates;
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export async function showWindowBookmarks({ owner, library, save, run, readWindow }) {
  const items = await readWindow();
  if (!owner.open) return;
  if (!items) throw Error(t("Window tabs changed. Cancel and review them again."));
  const dialog = element("dialog", "browser-bookmarks-dialog browser-bookmark-window ui-panel");
  const title = t("Bookmark window tabs");
  dialog.setAttribute("aria-label", title);
  const name = element("input", "ui-input");
  name.placeholder = t("New folder name");
  name.setAttribute("aria-label", name.placeholder);
  const status = element("p", "browser-bookmark-help");
  status.setAttribute("role", "status");
  const actions = element("div", "ui-toolbar");
  const cancel = element("button", "ui-button", t("Cancel"));
  const confirm = element("button", "ui-button ui-button--primary", t("Create folder and save selected tabs"));
  cancel.type = confirm.type = "button";
  const selection = createWindowBookmarkSelection(items, element, (count, matches) => {
    const tooLong = bytes(name.value.trim()) > 256;
    const summary = `${t("Selected tabs")} · ${count} / ${items.length}`;
    const result = matches === null ? "" : ` · ${t("Matching tabs")} ${matches}`;
    status.textContent = tooLong ? t("Use a shorter folder name.") : summary + result;
    confirm.disabled = !name.value.trim() || tooLong || !count;
  });
  name.addEventListener("input", selection.refresh);
  cancel.addEventListener("click", () => dialog.close());
  const close = () => dialog.close();
  owner.addEventListener("close", close, { once: true });
  dialog.addEventListener("close", () => {
    owner.removeEventListener("close", close);
    dialog.remove();
  }, { once: true });
  dialog.addEventListener("cancel", event => { if (cancel.disabled) event.preventDefault(); });
  confirm.addEventListener("click", () => void run(async () => {
    const picked = selection.selected();
    const folderName = name.value.trim();
    if (!picked.length || !folderName || bytes(folderName) > 256 || !dialog.open) return;
    selection.lock();
    confirm.disabled = cancel.disabled = name.disabled = true;
    try {
      const current = await readWindow();
      if (!owner.open || !dialog.open) return;
      if (JSON.stringify(current) !== JSON.stringify(items)) {
        status.textContent = t("Window tabs changed. Cancel and review them again.");
        return;
      }
      const folder = { id: crypto.randomUUID(), title: folderName, parentId: null, position: nextBookmarkPosition(library, null) };
      const additions = picked.map(({ title, url }, position) => ({
        id: crypto.randomUUID(), folderId: folder.id, title, url, position,
      }));
      await save([...library.folders, folder], [...library.bookmarks, ...additions]);
      dialog.close();
    } catch {
      status.textContent = t("Could not save the folder. Cancel and reload bookmarks.");
    } finally {
      cancel.disabled = false;
    }
  }));
  dialog.append(element("h2", "", title));
  if (items.length) {
    const label = element("label", "", t("New folder name"));
    label.append(name);
    actions.append(cancel, confirm);
    dialog.append(label, selection.tools, selection.list, status);
    selection.render();
  } else {
    dialog.append(element("p", "", t("No ordinary web tabs to bookmark in this window.")));
    actions.append(cancel);
  }
  dialog.append(actions);
  owner.append(dialog);
  dialog.showModal();
  (items.length ? name : cancel).focus();
}
