import { searchProviders } from "./browser-address.js";

export const syncSettingLabels = { userAgent: "User-Agent", searchEngine: "Search engine", verticalTabs: "Tab layout" };

function invalidPreview() {
  throw new Error("Browser sync preview is unavailable");
}

function settingValue(field, value, node) {
  if (value === null) return node("span", "Inherited default");
  if (field === "verticalTabs" && typeof value === "boolean") {
    return node("span", value ? "Vertical tabs" : "Horizontal tabs");
  }
  if (field === "searchEngine") {
    const provider = searchProviders.find(([id]) => id === value);
    if (provider) return node("span", provider[1]);
  }
  if (field === "userAgent" && typeof value === "string" && /^[\x20-\x7e]{1,512}$/.test(value) && value.trim() === value) {
    const literal = node("span");
    literal.translate = false;
    literal.textContent = value;
    return literal;
  }
  invalidPreview();
}

// Assemble the entire review off-screen. Nothing can be approved if any row is invalid.
export function createSyncSettingsReview({ kind, changes, restoring }, { fields, versionCount }, node) {
  const sending = kind === "send";
  const remaining = new Set(sending ? fields : Object.keys(syncSettingLabels));
  if (!Array.isArray(changes) || !changes.length || changes.length > remaining.size) invalidPreview();
  if (restoring && changes.length !== versionCount) invalidPreview();
  const list = node("dl");
  for (const change of changes) {
    if (!remaining.delete(change?.field)) invalidPreview();
    const needsCurrent = !sending;
    if (Object.hasOwn(change, "current") !== needsCurrent) invalidPreview();
    const { field, current, value } = change;
    const description = node("dd");
    if (needsCurrent) description.append(settingValue(field, current, node), " → ");
    description.append(settingValue(field, value, node));
    list.append(node("dt", syncSettingLabels[field]), description);
  }
  if (sending && remaining.size) invalidPreview();
  return list;
}
