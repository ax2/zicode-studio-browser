import { repeatedVisitPositions } from "./browser-history-identity.js";
import { t } from "../studio-browser-sdk.js";
import { closeOnSearchEscape } from "./browser-manager-keyboard.js";
import { createBackgroundOpenButton } from "./browser-background-open.js";
import { createHistoryLanguage, labelVisitActions, visitTime } from "./browser-history-language.js";
import { selectHistoryVisits } from "./browser-history-selection.js";
import { readableAddress } from "./browser-readable-address.js";

export function showBrowserHistory({ invoke, onOpen, onClose }) {
  let page = { entries: [], nextBefore: null, latestId: 0, query: null }, submittedQuery = { query: "" }, busy = false;
  const { el, bind, refresh } = createHistoryLanguage();
  const dialog = el("dialog", "browser-history-dialog ui-panel");
  bind(dialog, () => dialog.setAttribute("aria-label", t("Browsing history")));
  let selection = null;
  const content = el("fieldset", "browser-history-content");
  const message = el("p"); message.setAttribute("role", "status");
  const filter = el("p", "browser-history-filter ui-muted"); filter.hidden = true;
  const run = async (work, nextFocus) => {
    if (busy) return;
    const previous = document.activeElement;
    busy = true;
    content.disabled = true;
    message.textContent = "";
    try { await work(); }
    catch (error) {
      if (message.textContent) message.append(" · ");
      message.append(el("span", "", String(error?.message ?? error)));
    }
    finally {
      busy = false;
      content.disabled = false;
      renderFilter();
      const active = document.activeElement;
      if (dialog.open && (active === previous || active === dialog || active === document.body)) {
        const target = nextFocus ? nextFocus() : previous;
        const available = target instanceof HTMLElement && dialog.contains(target) &&
          !target.matches(":disabled") && !target.closest("[hidden]");
        (available ? target : search).focus({ preventScroll: true });
      }
    }
  };
  const button = (label, work, variant = "secondary", nextFocus) => {
    const node = el("button", `ui-button ui-button--${variant}`, label); node.type = "button";
    node.addEventListener("click", () => void run(work, nextFocus)); return node;
  };
  const request = request => invoke("browser_history", { request });
  const form = el("form", "browser-history-search");
  const search = el("input", "ui-input"); search.type = "search"; search.maxLength = 256;
  bind(search, () => {
    search.placeholder = t("Search browsing history");
    search.setAttribute("aria-label", search.placeholder);
  });
  closeOnSearchEscape(dialog, search, () => { if (!discardClear()) dialog.close(); });
  const submit = el("button", "ui-button ui-button--secondary", "Search"); submit.type = "submit"; form.append(search, submit);
  const dates = el("div", "browser-history-dates");
  const dateInput = label => {
    const field = el("label");
    const input = el("input", "ui-input");
    input.type = "date";
    field.append(el("span", "", label), input);
    dates.append(field);
    return input;
  };
  const from = dateInput("Visited from");
  const to = dateInput("Visited through");
  const reset = button("Reset filters", () => {
    search.value = from.value = to.value = "";
    return submitFilters();
  }, "secondary", () => search);
  dates.append(reset);
  form.append(dates);
  const site = button(null, () => submitFilters(), "secondary", () => search);
  site.hidden = true;
  const toolbar = el("div", "ui-toolbar browser-history-toolbar");
  const confirm = el("div", "browser-history-confirm"); confirm.hidden = true;
  const list = el("div", "browser-history-list"); list.setAttribute("role", "list");
  function renderFilter() {
    const host = submittedQuery.filters?.host;
    site.hidden = !host;
    site.textContent = host ? `${host} ×` : "";
    site.setAttribute("aria-label", host ? `${t("Remove site filter")}: ${host}` : t("Remove site filter"));
    filter.hidden = page.query === null || page.query === submittedQuery;
    if (!filter.hidden) {
      filter.textContent = page.query.query ? t("Showing earlier results for “{query}”.").replace("{query}", () => page.query.query)
        : page.query.filters ? t("Showing previous filters.") : t("Showing unfiltered history.");
      if (page.query.filters) filter.textContent += ` ${Object.values(page.query.filters).join(" · ")}`;
    }
  }
  let positions = new Map();
  function applyPage(result, query, before = null) {
    page = { ...result, query, entries: before ? [...page.entries, ...result.entries] : result.entries };
    positions = repeatedVisitPositions(page.entries);
    hideClear();
    render();
    if (!before) list.scrollTop = 0;
  }
  async function load(query, before = null) {
    const result = await request({ kind: "list", ...query, before });
    if (dialog.open) applyPage(result, query, before);
  }
  async function mutateHistory(change) {
    const query = page.query;
    const result = await request(change);
    if (!dialog.open) return;
    const cleared = change.kind === "clear";
    if (change.kind === "removeSelected") {
      selection = null;
      showResults();
      const count = change.ids.length;
      message.replaceChildren(el("span", "", () => count === 1 ? t("Removed 1 selected visit.")
        : t("Removed {count} selected visits.").replace("{count}", String(count))));
    } else message.replaceChildren(el("span", "", cleared ? "Browsing history cleared" : "History visit removed"));
    // The host returns the updated unfiltered page with the write receipt.
    if (!query.query && !query.filters) {
      applyPage(result, query);
      return;
    }
    const removed = new Set(change.ids ?? [change.id]);
    const filtered = cleared
      ? { entries: [], latestId: 0, nextBefore: null }
      : { ...page, latestId: Math.min(page.latestId, result?.latestId ?? page.latestId),
        entries: page.entries.filter(visit => !removed.has(visit.id)) };
    applyPage(filtered, query);
    await load(query);
  }
  function submitFilters(host) {
    if (from.value && to.value && from.value > to.value) throw Error("Start date must not follow end date.");
    const filters = {};
    if (from.value) filters.from = from.value;
    if (to.value) filters.to = to.value;
    if (host) filters.host = host;
    submittedQuery = { query: search.value.trim() };
    if (Object.keys(filters).length) submittedQuery.filters = filters;
    return load(submittedQuery);
  }
  const submitSearch = () => run(() => submitFilters(submittedQuery.filters?.host), () => search);
  form.addEventListener("submit", event => { event.preventDefault(); void submitSearch(); });
  search.addEventListener("search", () => { if (!search.value && (submittedQuery.query || page.query?.query)) void submitSearch(); });
  const more = button("Show older visits", () => load(page.query, page.nextBefore));
  more.hidden = true;
  function hideClear() {
    confirm.hidden = true;
    confirm.replaceChildren();
  }
  function discardClear() {
    if (busy || confirm.hidden) return false;
    hideClear();
    clear.focus({ preventScroll: true });
    return true;
  }
  const cancelClear = button("Cancel", hideClear, "secondary", () => clear);
  const clear = button("Clear browsing history", () => {
    const throughId = page.latestId;
    refresh(cancelClear);
    const details = el("p", "", "Remove all visits recorded so far, including results outside this search? Bookmarks, tabs and site data will be kept.");
    details.id = "browser-history-clear-description";
    const apply = button("Confirm clear history", async () => {
      if (!dialog.open || confirm.hidden || apply.parentNode !== confirm) return;
      await mutateHistory({ kind: "clear", throughId });
    }, "danger");
    apply.setAttribute("aria-describedby", details.id);
    cancelClear.setAttribute("aria-describedby", details.id);
    confirm.replaceChildren(details, apply, cancelClear);
    confirm.hidden = false;
  }, "secondary", () => cancelClear);
  clear.disabled = true;
  const choose = el("button", "ui-button ui-button--secondary", "Select visits");
  choose.type = "button";
  choose.disabled = true;
  choose.addEventListener("click", () => {
    if (busy || selection || !page.entries.length) return;
    hideClear();
    message.textContent = "";
    const scroll = list.scrollTop;
    selection = selectHistoryVisits({
      el, button, content, refresh, page: () => page, details: visit => visitDetails(visit),
      loadOlder: () => load(page.query, page.nextBefore),
      remove: ids => mutateHistory({ kind: "removeSelected", ids }),
      cancel() {
        selection = null;
        message.textContent = "";
        showResults();
        render();
        list.scrollTop = scroll;
        choose.focus();
      },
    });
  });
  toolbar.append(site, button("Refresh history", () => load(submittedQuery)), choose, clear);
  function visitDetails(visit, title = el("span", "browser-history-choice-title"), controls = []) {
    const details = el("span", "browser-history-details");
    // The page title can be the only distinction between visits to the same URL.
    title.setAttribute("translate", "no");
    title.textContent = visit.title || visit.url;
    const url = el("span", "browser-history-meta");
    url.setAttribute("translate", "no");
    url.textContent = readableAddress(visit.url);
    url.id = `browser-history-url-${visit.id}`;
    url.title = visit.url;
    const position = positions.get(visit.id);
    if (position) {
      const marker = el("span", "browser-history-position");
      marker.textContent = `#${position} · `;
      url.prepend(marker);
    }
    for (const control of controls) control.setAttribute("aria-describedby", url.id);
    const time = el("time", "browser-history-meta", () => visitTime(visit.visitedAt));
    time.dateTime = visit.visitedAt;
    details.append(title, url, time);
    return details;
  }
  function render() {
    if (selection) return selection.render();
    choose.disabled = !page.entries.length;
    list.replaceChildren(); clear.disabled = !page.latestId; more.hidden = !page.nextBefore;
    if (!page.entries.length) list.append(el("p", "", "No browsing history found"));
    for (const visit of page.entries) {
      const row = el("div", "browser-history-row"); row.dataset.visitId = visit.id; row.setAttribute("role", "listitem");
      const title = button(null, async () => { await onOpen(visit); dialog.close(); });
      title.title = visit.url;
      const remove = button("Remove visit", () => mutateHistory({ kind: "remove", id: visit.id }));
      const actions = el("div", "ui-toolbar");
      const host = URL.canParse(visit.url) && new URL(visit.url).hostname;
      const same = host && host !== page.query.filters?.host
        ? button("Same site", () => submitFilters(host), "secondary", () => site) : null;
      if (same) actions.append(same);
      const background = createBackgroundOpenButton(visit, { onOpen, run, message });
      bind(row, () => labelVisitActions({ title, background, remove, same }, visit, host));
      actions.append(background, remove);
      row.append(visitDetails(visit, title, [title, background, remove]), actions); list.append(row);
    }
  }
  const close = el("button", "ui-button ui-button--secondary", "Close"); close.type = "button"; close.addEventListener("click", () => dialog.close());
  function showResults() {
    content.replaceChildren(form, filter, toolbar, confirm, list, more);
    refresh(form);
    refresh(toolbar);
    refresh(more);
    renderFilter();
    content.scrollTop = 0;
  }
  showResults();
  dialog.append(el("h2", "", "Browsing history"), content, message, close);
  // A second native dialog cancel can be non-cancelable in Chromium. Handle
  // keyboard steps here and keep cancel for other platform close gestures.
  dialog.addEventListener("keydown", event => {
    if (!selection || event.key !== "Escape" || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    event.stopPropagation();
    if (!busy && !event.repeat) selection.escape();
  });
  dialog.addEventListener("cancel", event => {
    if (!event.cancelable) return;
    if (selection) {
      event.preventDefault();
      if (!busy) selection.escape();
    } else if (discardClear()) event.preventDefault();
  });
  function refreshLanguage() {
    if (!dialog.open) return;
    refresh(dialog);
    renderFilter();
  }
  dialog.addEventListener("close", () => {
    window.removeEventListener("zicode:locale-changed", refreshLanguage);
    dialog.remove();
    onClose?.();
  }, { once: true });
  document.body.append(dialog);
  dialog.showModal();
  window.addEventListener("zicode:locale-changed", refreshLanguage);
  close.focus({ preventScroll: true });
  void run(() => load(submittedQuery), () => search);
  return dialog;
}
