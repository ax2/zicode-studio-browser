import { t } from "../studio-browser-sdk.js";
import { readableAddress } from "./browser-readable-address.js";

export function indexComparisonTabs(tabs) {
  return new Map(tabs.map(({ id, group }, index) => [id, { group, position: index + 1 }]));
}

export function comparisonPosition(tab) {
  return tab ? t("Tab {number}").replace("{number}", String(tab.position)) : t("Browser tab is no longer available");
}

// Window positions are local UI state. Keep them off the sources passed to the draft and model.
export function createComparisonTabLabels(panel, getTabs) {
  const owners = new WeakMap();
  function marker(tab, citation) {
    if (!getTabs) return null;
    const node = document.createElement("span");
    node.className = "browser-comparison-tab";
    node.setAttribute("translate", "no");
    if (citation) node.id = `${panel.id}-source-${citation}`;
    owners.set(node, tab);
    return node;
  }
  function refresh() {
    if (!getTabs || panel.hidden) return;
    let changed = false;
    const tabs = indexComparisonTabs(getTabs());
    for (const node of panel.querySelectorAll(".browser-comparison-tab")) {
      const tab = tabs.get(owners.get(node));
      const label = comparisonPosition(tab);
      const group = tab?.group?.name;
      if (node.textContent === (group ? `${label} · ${group}` : label)) continue;
      changed = true;
      node.textContent = label;
      if (group) {
        const name = document.createElement("bdi");
        name.textContent = group;
        node.append(" · ", name);
      }
    }
    return changed;
  }
  return { marker, refresh };
}

export function comparisonTabDetails(source, marker) {
  const detail = document.createElement("span");
  detail.setAttribute("translate", "no");
  const address = document.createElement("bdi");
  address.dir = "ltr";
  address.textContent = readableAddress(source.url);
  if (address.textContent !== source.url) address.title = source.url;
  if (source.title) {
    const title = document.createElement("bdi");
    title.textContent = source.title;
    detail.append(title);
  }
  if (marker) {
    if (source.title) detail.append(" · ");
    detail.append(marker);
    address.className = "browser-comparison-address";
  } else if (source.title) detail.append(" — ");
  detail.append(address);
  return detail;
}
