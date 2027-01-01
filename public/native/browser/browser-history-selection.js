import { t } from "../studio-browser-sdk.js";

// The selection is local to a single displayed search. Loading older results
// extends the list but never expands the set the user has already checked.
export function selectHistoryVisits({ el, button, content, refresh, page, details, loadOlder, remove, cancel }) {
  const selected = new Set();
  const list = el("div", "browser-history-list");
  list.setAttribute("role", "list");
  let reviewedIds, scroll = 0, firstNew;
  const summary = el("p", "browser-history-selection-summary", () => {
    if (reviewedIds) return reviewedIds.length === 1
      ? t("Remove 1 selected visit? Other visits, bookmarks and tabs will be kept.")
      : t("Remove {count} selected visits? Other visits, bookmarks and tabs will be kept.")
        .replace("{count}", String(reviewedIds.length));
    return t("Selected {count} of {loaded} loaded visits.")
      .replace("{count}", String(selected.size)).replace("{loaded}", String(page().entries.length));
  });
  summary.id = "browser-history-visit-count";
  summary.setAttribute("role", "status");
  const toolbar = el("div", "ui-toolbar browser-history-toolbar");
  const actions = el("div", "ui-toolbar browser-history-toolbar");

  function action(name, handle, variant = "secondary") {
    const node = el("button", `ui-button ui-button--${variant}`, name);
    node.type = "button";
    node.addEventListener("click", handle);
    return node;
  }
  const dismiss = action("Cancel", cancel);
  const review = action("Review removal", showReview, "primary");
  const back = action("Change selected visits", () => showChoices(review));
  const all = action(() => selected.size === page().entries.length
    ? t("Deselect all loaded visits") : t("Select all loaded visits"), () => {
    const check = selected.size !== page().entries.length;
    selected.clear();
    if (check) for (const entry of page().entries) selected.add(entry.id);
    for (const box of list.querySelectorAll("input")) box.checked = check;
    updateCount();
  });
  const more = button("Show older visits", async () => {
    firstNew = null;
    const index = page().entries.length;
    await loadOlder();
    const row = list.children[index];
    firstNew = row?.querySelector("input");
    row?.scrollIntoView?.({ block: "nearest" });
  }, "secondary", () => firstNew ?? (more.hidden ? all : more));
  toolbar.append(all, more);

  function updateCount() {
    refresh(summary);
    refresh(all);
    review.disabled = !selected.size;
  }
  function renderRows(visits) {
    list.replaceChildren();
    for (const visit of visits) {
      const row = el("div", "browser-history-row browser-history-choice");
      row.dataset.visitId = visit.id;
      row.setAttribute("role", "listitem");
      if (reviewedIds) row.append(details(visit));
      else {
        const label = el("label");
        const field = el("input");
        field.type = "checkbox";
        field.checked = selected.has(visit.id);
        field.addEventListener("change", () => {
          if (reviewedIds || !field.isConnected) return;
          if (field.checked) selected.add(visit.id);
          else selected.delete(visit.id);
          updateCount();
        });
        label.append(field, details(visit));
        row.append(label);
      }
      list.append(row);
    }
  }
  function render() {
    more.hidden = !page().nextBefore;
    renderRows(page().entries);
    updateCount();
  }
  function showChoices(focus) {
    reviewedIds = undefined;
    actions.replaceChildren(review, dismiss);
    refresh(actions);
    refresh(more);
    content.replaceChildren(summary, toolbar, list, actions);
    render();
    list.scrollTop = scroll;
    focus.focus();
  }
  function showReview() {
    if (!selected.size || reviewedIds) return;
    const visits = page().entries.filter(entry => selected.has(entry.id));
    const ids = visits.map(entry => entry.id);
    scroll = list.scrollTop;
    reviewedIds = ids;
    const confirm = button("Confirm removal", () => {
      if (reviewedIds === ids && confirm.isConnected) return remove(ids);
    }, "danger", () => back);
    confirm.setAttribute("aria-describedby", summary.id);
    refresh(summary);
    refresh(back);
    actions.replaceChildren(confirm, back, dismiss);
    content.replaceChildren(summary, list, actions);
    renderRows(visits);
    list.scrollTop = 0;
    back.focus();
  }
  showChoices(all);
  return {
    render,
    escape() {
      if (reviewedIds) showChoices(review);
      else cancel();
    },
  };
}
