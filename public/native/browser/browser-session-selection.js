import { t } from "../studio-browser-sdk.js";
import { sessionAddress } from "./browser-session-address.js";

export function createSessionSelection({ tabs, make, btn, save }) {
  const list = make("fieldset");
  list.append(make("legend", "Tabs to export"));
  const selection = make("div");
  selection.className = "browser-session-selection";
  const count = make("span");
  count.setAttribute("aria-live", "polite");
  const choices = [];
  const groups = new Set();
  const ids = () => choices.filter(choice => choice.input.checked).map(choice => choice.id);
  function update() {
    const selected = ids().length;
    count.textContent = `${t("Selected tabs")} · ${selected} / ${choices.length}`;
    save.disabled = selected === 0;
    clear.disabled = selected === 0;
  }
  function choose(matches) {
    for (const choice of choices) choice.input.checked = matches(choice);
    update();
  }
  const all = btn("Select this window", () => choose(() => true));
  const clear = btn("Clear selection", () => {
    choose(() => false);
    choices[0]?.input.focus();
  });
  selection.append(all, clear);
  for (const [index, tab] of tabs.entries()) {
    const { url } = sessionAddress(tab.url);
    if (!url || tab.localDocument || tab.localPdf) continue;
    const group = tab.group;
    if (group && !groups.has(group.id)) {
      const button = btn("", () => choose(choice => choice.groupId === group.id));
      button.textContent = group.name;
      groups.add(group.id);
      selection.append(button);
    }
    const label = make("label");
    const input = make("input");
    input.type = "checkbox";
    const details = make("span");
    details.className = "browser-session-tab";
    const title = make("span");
    // Some pages fall back to their full address as the tab title.
    const name = tab.title && tab.title !== tab.url && !/^https?:\/\//i.test(tab.title) ? tab.title : "";
    title.textContent = [String(index + 1), group?.name, name].filter(Boolean).join(" · ");
    const address = make("bdi");
    address.dir = "ltr";
    address.textContent = url;
    details.append(title, address);
    label.append(input, details);
    input.addEventListener("focus", () => label.scrollIntoView?.({ block: "nearest" }));
    list.append(label);
    choices.push({ id: tab.id, groupId: group?.id, input });
  }
  if (!choices.length) {
    all.disabled = true;
    list.append(make("span", "No web tabs to export in this window."));
  }
  selection.append(count);
  list.addEventListener("change", update);
  update();
  return { list, selection, ids };
}
