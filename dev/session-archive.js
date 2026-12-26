import { sessionAddress } from "../public/native/browser/browser-session-address.js";

export const maxSessionBytes = 1024 * 1024;
export const maxSessionTabs = 256;
export const staleSession = "The browser window changed. Reload this window before exchanging tabs.";

function checkGroup(id, name) {
  if (typeof id !== "string" || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id) ||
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
