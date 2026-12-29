import { t } from "../studio-browser-sdk.js";
import { createTabMatcher } from "./browser-tab-match.js";

// Search only the display fields of exportable tabs. The caller has already
// removed query strings, fragments, credentials and address fallback titles.
export function setupSessionFilter({ choices, tools, rows, selection, groups, save, make, btn }) {
  const match = createTabMatcher();
  const search = make("input");
  search.type = "search";
  search.className = "ui-input ui-input--sm";
  search.placeholder = t("Title, group or web address");
  search.setAttribute("aria-label", t("Search tabs to export"));
  const empty = make("span", "No matching tabs");
  const count = make("span");
  count.setAttribute("aria-live", "polite");
  let reviewing = false, matches = choices;

  const checked = choice => choice.input.checked;
  const visible = () => reviewing ? choices.filter(checked) : matches;
  const select = btn("Select this window", () => markResults(true));
  const clear = btn("Clear selection", () => markResults(false));
  const review = btn("Show selected tabs", () => {
    reviewing = !reviewing;
    paint();
    if (reviewing) visible()[0]?.input.focus();
    else search.focus();
  });
  tools.append(search);
  rows.append(empty);
  selection.append(count, review, select, clear, groups);

  // Leaving the chosen option in place lets native arrow keys move to the next group.
  const picker = groups.querySelector("select");
  function clearGroup() {
    if (picker) picker.selectedIndex = 0;
  }

  function update() {
    const total = choices.filter(checked).length;
    const filtering = !reviewing && Boolean(search.value.trim());
    const result = filtering ? ` · ${t("Matching pages")} ${matches.length}` : "";
    count.textContent = `${t("Selected tabs")} · ${total} / ${choices.length}${result}`;
    save.disabled = review.disabled = !total;
    clear.disabled = !matches.some(checked);
    select.disabled = !matches.length || matches.every(checked);
    select.hidden = clear.hidden = reviewing;
    groups.hidden = reviewing || filtering || !groups.childElementCount;
    select.textContent = t(filtering ? "Select all results" : "Select this window");
    clear.textContent = t(filtering ? "Deselect results" : "Clear selection");
    review.textContent = t(reviewing ? "Return to search" : "Show selected tabs");
    search.hidden = reviewing;
  }

  function paint() {
    const shown = new Set(visible());
    for (const item of choices) item.row.hidden = !shown.has(item);
    empty.hidden = shown.size > 0;
    rows.scrollTop = 0;
    update();
  }

  function markResults(value) {
    for (const item of matches) item.input.checked = value;
    clearGroup();
    update();
    if (!value) matches[0]?.input.focus();
    else clear.focus({ preventScroll: true });
  }

  function filter() {
    matches = search.value.trim() ? match(choices, search.value).map(result => result.tab) : choices;
    paint();
  }

  search.addEventListener("input", filter);
  search.addEventListener("keydown", event => {
    if (event.isComposing || event.keyCode === 229 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    if (event.key === "Escape" && search.value) {
      search.value = "";
      filter();
    } else if (event.key === "Enter" || event.key === "ArrowDown") matches[0]?.input.focus();
    else return;
    event.preventDefault();
    event.stopPropagation();
  });
  rows.addEventListener("change", event => {
    const changed = choices.find(item => item.input === event.target);
    if (!changed) return;
    clearGroup();
    if (!reviewing) return update();
    const next = visible();
    const focus = next.find(item => item.position > changed.position) ?? next.at(-1);
    if (!next.length) reviewing = false;
    paint();
    (focus?.input ?? search).focus();
  });
  rows.addEventListener("keydown", event => {
    if (event.isComposing || event.keyCode === 229 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    const entries = visible();
    const index = entries.findIndex(item => item.input === event.target);
    if (index < 0) return;
    let target;
    switch (event.key) {
      case "Home": target = entries[0]; break;
      case "End": target = entries.at(-1); break;
      case "ArrowDown": target = entries[index + 1] ?? entries[index]; break;
      case "ArrowUp": target = entries[index - 1]; break;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
    (target?.input ?? (reviewing ? review : search)).focus();
  });
  paint();
  return update;
}
