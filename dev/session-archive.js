import { sessionAddress } from "../public/native/browser/browser-session-address.js";
import { maxSessionTabs } from "../public/native/browser/browser-session-limits.js";

export { maxSessionTabs };
export const maxSessionBytes = 1024 * 1024;
export const staleSession = "The browser window changed. Reload this window before exchanging tabs.";

function checkGroup(id, name) {
  const uuid = typeof id === "string" && (/^[\da-f]{32}$/i.test(id) ||
    /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id.replace(/^urn:uuid:(.+)$|^\{(.+)\}$/, "$1$2")));
  if (!uuid ||
      typeof name !== "string" || !name || name.trim() !== name || [...name].length > 64 ||
      /[\p{Cc}\p{Cs}]/u.test(name)) throw Error("Invalid session file");
}

export function encodeSession(state, request) {
  if (state.private) throw Error("Session exchange requires a regular window");
  if (state.profileId !== request.profile || state.session.revision !== request.revision ||
      !Array.isArray(request.ids)) throw Error(staleSession);
  const selected = new Set(request.ids);
  if (selected.size !== request.ids.length) throw Error(staleSession);
  const tabs = [];
  for (const tab of state.session.tabs) {
    if (!selected.delete(tab.id)) continue;
    const { url } = sessionAddress(tab.url);
    if (!url || tab.localPdf || tab.localDocument) continue;
    if (tab.group) checkGroup(tab.group.id, tab.group.name);
    tabs.push({ url, group: tab.group?.name ?? null, group_id: tab.group?.id ?? null });
  }
  if (selected.size) throw Error(staleSession);
  if (!tabs.length) throw Error("No supported web addresses selected");
  if (tabs.length > maxSessionTabs) throw Error("Too many tabs in the session file");
  const blob = new Blob([JSON.stringify({ version: 1, tabs }, null, 2)], { type: "application/json;charset=utf-8" });
  if (blob.size > maxSessionBytes) throw Error("Session file is too large");
  return { blob, saved: tabs.length, skipped: request.ids.length - tabs.length };
}

function fields(value, allowed) {
  return value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).every(key => allowed.includes(key));
}

export function decodeSession(raw) {
  let archive;
  try { archive = JSON.parse(raw); }
  catch { throw Error("Invalid session file"); }
  if (!fields(archive, ["version", "tabs"]) || archive.version !== 1 || !Array.isArray(archive.tabs)) {
    throw Error("Invalid session file");
  }
  if (archive.tabs.length > maxSessionTabs) throw Error("Too many tabs in the session file");
  const tabs = [];
  const groups = new Map();
  const skipReasons = { unsupported: 0, credentials: 0, tooLong: 0 };
  for (const entry of archive.tabs) {
    if (!fields(entry, ["url", "group", "group_id"]) || typeof entry.url !== "string" ||
        /\p{Cs}/u.test(entry.url) || (entry.group != null && typeof entry.group !== "string") ||
        (entry.group_id != null && typeof entry.group_id !== "string")) throw Error("Invalid session file");
    const { url, reason } = sessionAddress(entry.url);
    if (reason) {
      skipReasons[reason]++;
      continue;
    }
    const tab = { id: crypto.randomUUID(), url, title: "", zoom: 1, muted: false };
    if (entry.group != null || entry.group_id != null) {
      checkGroup(entry.group_id, entry.group);
      const key = JSON.stringify([entry.group_id, entry.group]);
      if (!groups.has(key)) groups.set(key, crypto.randomUUID());
      tab.group = { id: groups.get(key), name: entry.group };
    }
    tabs.push(tab);
  }
  return { tabs, skipped: archive.tabs.length - tabs.length, skipReasons };
}
