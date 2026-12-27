import { t } from "../studio-browser-sdk.js";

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
    const tabs = new Map(getTabs().map(({ id, group }, index) => [id, { position: index + 1, name: group?.name }]));
    for (const node of panel.querySelectorAll(".browser-comparison-tab")) {
      const tab = tabs.get(owners.get(node));
      const label = tab ? t("Tab {number}").replace("{number}", String(tab.position)) : t("Browser tab is no longer available");
      if (node.textContent === (tab?.name ? `${label} · ${tab.name}` : label)) continue;
      node.textContent = label;
      if (tab?.name) {
        const name = document.createElement("bdi");
        name.textContent = tab.name;
        node.append(" · ", name);
      }
    }
  }
  return { marker, refresh };
}

export function comparisonTabDetails(source, marker) {
  const detail = document.createElement("span");
  detail.setAttribute("translate", "no");
  const address = document.createElement("bdi");
  address.dir = "ltr";
  address.textContent = source.url;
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
