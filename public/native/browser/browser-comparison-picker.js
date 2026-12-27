import { t } from "../studio-browser-sdk.js";
import { setCaptureLabel } from "./browser-capture-status.js";
import { comparisonPosition, indexComparisonTabs } from "./browser-comparison-tabs.js";
import { createTabMatcher } from "./browser-tab-match.js";

// Filter the existing controls. Reading and invalidation still use the full, ordered set.
export function setupComparisonPicker({ choices, inputs, getTabs, limit, read }) {
  if (inputs.length < 4) return;
  const match = createTabMatcher();
  const search = document.createElement("input");
  search.type = "search";
  search.className = "ui-input browser-compare-search";
  const searchKey = "Search titles, groups or addresses";
  search.placeholder = t(searchKey);
  search.setAttribute("aria-label", t(searchKey));
  search.dataset.i18nAriaLabel = search.dataset.i18nPlaceholder = searchKey;
  choices.id = `${choices.parentElement.id}-choices`;
  search.setAttribute("aria-controls", choices.id);

  const tools = document.createElement("div");
  tools.className = "ui-toolbar browser-compare-filter";
  const count = document.createElement("span");
  count.setAttribute("aria-live", "polite");
  count.setAttribute("aria-atomic", "true");
  count.id = `${choices.parentElement.id}-selection`;
  read.setAttribute("aria-describedby", count.id);
  const review = document.createElement("button");
  review.type = "button";
  review.className = "ui-button ui-button--secondary ui-button--sm";
  review.setAttribute("aria-describedby", count.id);
  review.setAttribute("aria-controls", choices.id);
  tools.append(count, review);
  choices.before(search);
  choices.after(tools);

  let reviewing = false;
  function results(tabs) {
    if (!search.value.trim()) return inputs;
    const candidates = inputs.map(({ source }) => ({
      title: source.title, url: source.url, group: tabs.get(source.tab)?.group,
    }));
    return match(candidates, search.value).map(({ position }) => inputs[position - 1]);
  }
  function paint() {
    const selected = inputs.filter(item => item.input.checked);
    const active = document.activeElement;
    const focused = inputs.find(item => item.input === active);
    const leftReview = reviewing && !selected.length;
    if (leftReview) reviewing = false;
    const tabs = indexComparisonTabs(getTabs?.() ?? []);
    const shown = new Set(reviewing ? selected : results(tabs));
    for (const item of inputs) {
      const hidden = !shown.has(item);
      if (item.label.hidden !== hidden) item.label.hidden = hidden;
    }
    search.hidden = reviewing;
    review.disabled = search.disabled || !selected.length;
    const action = reviewing ? "Back to tab search" : "Review selected pages";
    if (review.dataset.i18nText !== action) setCaptureLabel(review, action);
    const outside = selected.filter(item => !shown.has(item)).length;
    let message = `${t("Selected tabs")} ${selected.length} / ${limit}`;
    if (getTabs && selected.length) {
      const labels = selected.map(({ source }) => comparisonPosition(tabs.get(source.tab)));
      message += ` · ${labels.join(" + ")}`;
    }
    if (outside) message += ` · ${t("{count} outside results").replace("{count}", String(outside))}`;
    if (!shown.size) message += ` · ${t("No matching tabs")}`;
    if (message !== count.textContent) count.textContent = message;
    if (leftReview || (focused && !shown.has(focused))) focus();
  }
  function focus() {
    if (reviewing) inputs.find(item => item.input.checked)?.input.focus();
    else search.focus();
  }
  function toggleReview() {
    reviewing = !reviewing;
    choices.scrollTop = 0;
    paint();
    focus();
  }
  function filter() {
    choices.scrollTop = 0;
    paint();
  }
  function keydown(event) {
    if (search.disabled || event.defaultPrevented || event.isComposing || event.keyCode === 229 ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const { key, target } = event;
    if (key === "Escape" && (reviewing || search.value)) {
      event.preventDefault();
      event.stopPropagation();
      if (reviewing) return toggleReview();
      search.value = "";
      filter();
      search.focus();
      return;
    }
    if (!["Home", "End", "ArrowUp", "ArrowDown", "Enter"].includes(key)) return;
    const available = inputs.filter(item => !item.label.hidden && !item.input.disabled).map(item => item.input);
    const index = available.indexOf(target);
    let destination;
    if (target === search) {
      if (key === "ArrowUp") destination = available.at(-1);
      else if (key === "ArrowDown" || key === "Enter") destination = available[0];
      else return;
    } else if (index >= 0) {
      if (key === "Home") destination = available[0];
      else if (key === "End") destination = available.at(-1);
      else if (key === "ArrowDown") destination = available[index + 1] ?? available[index];
      else if (key === "ArrowUp") destination = available[index - 1] ?? (reviewing ? available[0] : search);
      else return;
    } else return;
    event.preventDefault();
    event.stopPropagation();
    (destination ?? review).focus();
  }
  search.addEventListener("input", filter);
  search.addEventListener("keydown", keydown);
  choices.addEventListener("keydown", keydown);
  review.addEventListener("keydown", keydown);
  review.addEventListener("click", toggleReview);
  return {
    focus,
    refresh: paint,
    update(blocked) {
      search.disabled = blocked;
      paint();
    },
  };
}
