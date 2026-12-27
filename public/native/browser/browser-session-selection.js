import { t } from "../studio-browser-sdk.js";
import { setupSessionFilter } from "./browser-session-filter.js";
import { sessionAddress } from "./browser-session-address.js";
import { readableAddress } from "./browser-readable-address.js";

// Both callers pass the exchange address after query and fragment removal.
// Only the label is decoded. Exports still select by ID and restores use the reviewed tabs.
export function sessionAddressLabel(url) {
  const address = document.createElement("bdi");
  address.dir = "ltr";
  address.setAttribute("translate", "no");
  address.textContent = readableAddress(url);
  if (address.textContent !== url) address.title = url;
  return address;
}

// Files can contain separate groups with the same name. Number only collisions,
// using the group's first occurrence so buttons and rows refer to the same set.
export function sessionGroupLabels(tabs) {
  const byName = new Map();
  for (const { group } of tabs) {
    if (!group) continue;
    if (!byName.has(group.name)) byName.set(group.name, new Set());
    byName.get(group.name).add(group.id);
  }
  const labels = new Map();
  for (const [name, ids] of byName) {
    let n = 0;
    for (const id of ids) labels.set(id, ids.size === 1 ? name : `${name} (${++n}/${ids.size})`);
  }
  return labels;
}

function groupChooser(labels, choose, make, btn) {
  const groups = make("div");
  groups.className = "browser-session-groups";
  if (labels.size <= 2) {
    for (const [id, name] of labels) {
      const button = btn("", () => choose(id));
      button.textContent = name;
      button.setAttribute("translate", "no");
      button.title = t("Select only this group");
      groups.append(button);
    }
  } else {
    const picker = make("select");
    picker.className = "ui-select";
    picker.setAttribute("aria-label", t("Select only this group"));
    const prompt = make("option", "Select only this group");
    prompt.value = "";
    prompt.disabled = true;
    prompt.selected = true;
    picker.append(prompt);
    for (const [id, name] of labels) {
      const option = make("option");
      option.value = id;
      option.textContent = name;
      option.setAttribute("translate", "no");
      picker.append(option);
    }
    picker.addEventListener("change", () => {
      if (labels.has(picker.value)) choose(picker.value);
    });
    groups.append(picker);
  }
  return groups;
}

export function createSessionSelection({ tabs, make, btn, save }) {
  const list = make("fieldset");
  list.append(make("legend", "Tabs to export"));
  const selection = make("div");
  selection.className = "browser-session-selection";
  const choices = [];
  for (const [index, tab] of tabs.entries()) {
    const { url } = sessionAddress(tab.url);
    if (!url || tab.localDocument || tab.localPdf) continue;
    // Never pass an address fallback title or an unfiltered URL to the matcher.
    const text = typeof tab.title === "string" ? tab.title.trim() : "";
    const title = text !== tab.url && !/^https?:\/\//i.test(text) ? text : "";
    choices.push({ id: tab.id, position: index + 1, title, url, group: tab.group });
  }
  const labels = sessionGroupLabels(choices);
  const tools = make("div");
  tools.className = "browser-session-tools";
  const rows = make("div");
  rows.className = "browser-session-rows";
  for (const choice of choices) {
    const row = make("label");
    row.setAttribute("translate", "no");
    const input = make("input");
    input.type = "checkbox";
    const details = make("span");
    details.className = "browser-session-tab";
    const title = make("span");
    if (choice.group) choice.group = { id: choice.group.id, name: labels.get(choice.group.id) };
    title.textContent = [String(choice.position), choice.group?.name, choice.title].filter(Boolean).join(" · ");
    details.append(title, sessionAddressLabel(choice.url));
    row.append(input, details);
    input.addEventListener("focus", () => row.scrollIntoView?.({ block: "nearest" }));
    rows.append(row);
    Object.assign(choice, { row, input });
  }
  const ids = () => choices.filter(choice => choice.input.checked).map(choice => choice.id);
  const groups = groupChooser(labels, id => {
    for (const choice of choices) choice.input.checked = choice.group?.id === id;
    update();
    const first = choices.find(choice => choice.input.checked);
    if (first) rows.scrollTop += first.row.getBoundingClientRect().top - rows.getBoundingClientRect().top;
  }, make, btn);
  list.append(tools, rows);
  const update = setupSessionFilter({ choices, tools, rows, selection, groups, save, make, btn });
  if (!choices.length) {
    tools.hidden = true;
    rows.replaceChildren(make("span", "No web tabs to export in this window."));
  }
  return { list, selection, ids };
}
