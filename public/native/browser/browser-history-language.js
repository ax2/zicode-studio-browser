import { getLocale, t } from "../studio-browser-sdk.js";

// Selection temporarily detaches the search form and its actions. Refresh each
// view in place when the locale changes or its existing controls return.
export function createHistoryLanguage() {
  const updates = new WeakMap();
  function bind(node, update) {
    updates.set(node, update);
    update();
    return node;
  }
  function refresh(root) {
    updates.get(root)?.();
    for (const node of root.querySelectorAll("*")) updates.get(node)?.();
  }
  function el(tag, className, label) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (label) bind(node, () => {
      const value = typeof label === "function" ? label() : t(label);
      if (node.textContent !== value) node.textContent = value;
    });
    return node;
  }
  return { bind, refresh, el };
}

export function visitTime(timestamp) {
  return new Date(timestamp).toLocaleString(getLocale());
}

export function labelVisitActions({ title, background, remove, same }, visit, host) {
  const name = visit.title || visit.url;
  title.setAttribute("aria-label", `${t("Open visited page")}: ${name}`);
  background.title = t("Open in background tab");
  background.setAttribute("aria-label", `${background.title}: ${name}`);
  remove.setAttribute("aria-label", `${t("Remove visit")}: ${name}`);
  same?.setAttribute("aria-label", `${t("Same site")}: ${host}`);
}
