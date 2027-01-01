import { t, randomId } from "../studio-browser-sdk.js";
import { setCaptureLabel as setLabel } from "./browser-capture-status.js";
import { showBrowserComparisonEvidence } from "./browser-comparison-evidence.js";
import { comparisonTabDetails, createComparisonTabLabels } from "./browser-comparison-tabs.js";
import { setupComparisonPicker } from "./browser-comparison-picker.js";

const maxPeers = 2;
const textLimit = 12000;
const selectionLimit = 4000;

function clipExcerpt(value, limit) {
  if (value.length <= limit) return value;
  // The budgets count UTF-16 units. Leave room for the entire character or omit it.
  const last = value.charCodeAt(limit - 1);
  return value.slice(0, last >= 0xd800 && last <= 0xdbff ? limit - 1 : limit);
}

export function comparisonSource(capture) {
  const { title, url, text, selection, truncated, textTruncated, selectionTruncated } = capture.page;
  const bodyShortened = Boolean(textTruncated) || text.length > textLimit;
  const selectionShortened = Boolean(selectionTruncated) || selection.length > selectionLimit;
  return {
    title, url, text: clipExcerpt(text, textLimit), selection: clipExcerpt(selection, selectionLimit),
    textTruncated: bodyShortened, selectionTruncated: selectionShortened,
    truncated: bodyShortened || selectionShortened || Boolean(truncated),
    tab: capture.tab, documentRevision: capture.documentRevision, capturedAt: capture.capturedAt,
  };
}

export function createBrowserCompare({
  capture, selectionScope, peers, readSource, prepare, setBusy, isOpen, onPrepared, opensChat, direct,
  canStart = () => true, sourcesCurrent = () => true, getTabs,
}) {
  const panel = document.createElement("fieldset"); panel.className = "browser-compare"; panel.hidden = true;
  panel.id = `browser-compare-${randomId()}`;
  const tabLabels = createComparisonTabLabels(panel, getTabs);
  const legend = document.createElement("legend"); setLabel(legend, "Compare open tabs"); panel.append(legend);
  const button = document.createElement("button"); button.type = "button"; button.className = "ui-button ui-button--secondary";
  setLabel(button, "Compare open tabs");
  button.setAttribute("aria-controls", panel.id);
  button.setAttribute("aria-expanded", "false");
  const hint = document.createElement("p");
  setLabel(hint, peers.length ? (direct ? "Choose one or two loaded tabs and review their excerpts." :
    "Choose one or two loaded tabs. Review the sources before preparing a draft.") : "Open another web page before comparing tabs.");
  if (!peers.length) hint.tabIndex = -1;
  panel.append(hint);

  let pending = null, review, picker;
  function setExpanded(expanded) {
    if (expanded === !panel.hidden) return;
    const restoreFocus = !expanded && panel.contains(document.activeElement);
    panel.hidden = !expanded;
    button.setAttribute("aria-expanded", String(expanded));
    if (expanded) {
      tabLabels.refresh();
      review?.refreshLanguage();
      if (picker) {
        picker.refresh();
        picker.focus();
      } else (panel.querySelector("input") ?? hint).focus();
    } else {
      if (restoreFocus) button.focus({ preventScroll: true });
      cancelRead();
    }
  }
  const collapse = () => setExpanded(false);
  button.addEventListener("click", () => setExpanded(panel.hidden));
  if (!peers.length) return { button, panel, collapse };

  const choices = document.createElement("div"); choices.className = "browser-compare-choices";
  choices.setAttribute("role", "group"); choices.setAttribute("aria-label", t("Other loaded tabs"));
  choices.dataset.i18nAriaLabel = "Other loaded tabs";
  const inputs = peers.map(source => {
    const label = document.createElement("label");
    const input = document.createElement("input"); input.type = "checkbox";
    const detail = comparisonTabDetails(source, tabLabels.marker(source.tab));
    input.addEventListener("focus", () => {
      if (input.matches(":focus-visible")) label.scrollIntoView?.({ block: "nearest" });
    });
    label.append(input, detail); choices.append(label);
    return { input, source, label };
  });
  const status = document.createElement("p"); status.setAttribute("role", "status");
  const preview = document.createElement("div"); preview.className = "browser-compare-preview";
  const toolbar = document.createElement("div"); toolbar.className = "ui-toolbar";
  const read = document.createElement("button"); read.type = "button"; read.className = "ui-button ui-button--secondary";
  setLabel(read, "Read selected tabs");
  const draft = document.createElement("button"); draft.type = "button"; draft.className = "ui-button ui-button--primary";
  setLabel(draft, opensChat ? "Open Chat and prepare comparison draft" : "Prepare comparison draft");
  const cancel = document.createElement("button"); cancel.type = "button"; cancel.className = "ui-button ui-button--secondary";
  setLabel(cancel, "Cancel comparison");
  toolbar.append(read);
  if (direct) toolbar.append(direct.button);
  if (prepare) toolbar.append(draft);
  toolbar.append(cancel);
  panel.append(choices, toolbar);
  picker = setupComparisonPicker({ choices, inputs, getTabs, limit: maxPeers, read });
  if (direct) panel.append(direct.notice);
  panel.append(status, preview);
  const selectionOnlyTabs = new Set();
  if (selectionScope?.checked) selectionOnlyTabs.add(capture.tab);
  let watchedSources, reviewed = null;
  // Both views refer to the same capture. Peers keep their own scope across reads.
  selectionScope?.addEventListener("change", () => {
    if (selectionScope.checked === selectionOnlyTabs.has(capture.tab)) return;
    if (selectionScope.checked) selectionOnlyTabs.add(capture.tab); else selectionOnlyTabs.delete(capture.tab);
    if (review) {
      review.refreshCurrentSource();
      refreshReview();
    }
  });
  const selected = () => inputs.filter(({ input }) => input.checked);
  function update() {
    const count = selected().length;
    const blocked = Boolean(pending) || !canStart();
    // Keep the disclosure usable while this panel owns the read, so it can cancel the read.
    if (pending?.trigger === read) button.disabled = false;
    read.disabled = blocked || count < 1;
    draft.disabled = blocked || !reviewed;
    review?.setDisabled(blocked);
    direct?.setSources(reviewed, getTabs);
    cancel.hidden = !pending;
    cancel.classList.toggle("hidden", cancel.hidden);
    for (const { input } of inputs) input.disabled = blocked || (!input.checked && count >= maxPeers);
    picker?.update(blocked);
  }
  function clearReview() {
    watchedSources = undefined;
    review = undefined;
    reviewed = null;
    preview.replaceChildren();
    update();
  }
  function checkSources() {
    if (tabLabels.refresh()) picker?.refresh();
    review?.refreshLanguage();
    if (!watchedSources || sourcesCurrent(watchedSources)) return true;
    const focused = document.activeElement;
    const restore = preview.contains(focused) || [draft, direct?.button, cancel].includes(focused);
    clearReview();
    setLabel(status, "A selected tab changed. Reopen the page preview and try again.");
    if (pending) finish(pending);
    if (restore && !panel.hidden && isOpen()) read.focus();
    return false;
  }
  function refreshReview() {
    const only = selectionOnlyTabs.has(capture.tab);
    if (selectionScope && selectionScope.checked !== only) {
      selectionScope.checked = only;
      selectionScope.dispatchEvent(new Event("change"));
    }
    reviewed = review.material();
    update();
  }
  function finish(job, returnFocus = true) {
    if (pending !== job) return;
    if (!review) watchedSources = undefined;
    const restoreFocus = returnFocus && isOpen() && document.activeElement === cancel;
    pending = null;
    setBusy(false);
    update();
    if (restoreFocus) job.trigger.focus({ preventScroll: true });
  }
  async function work(trigger, message, operation) {
    if (pending || !canStart() || trigger.disabled || !isOpen()) return;
    const job = { trigger };
    const current = () => pending === job;
    pending = job;
    setBusy(true);
    update();
    setLabel(status, message);
    cancel.focus();
    try { await operation(current, () => { job.handingOff = true; }); }
    catch (error) {
      if (current() && isOpen()) {
        delete status.dataset.i18nText;
        status.textContent = t(String(error?.message ?? error));
      }
    }
    finally { finish(job); }
  }
  function cancelWork(returnFocus = true) {
    if (!pending) return;
    setLabel(status, "Comparison cancelled. Your selections are kept.");
    finish(pending, returnFocus);
  }
  function cancelRead() {
    // Handing off a prepared draft can itself switch applications.
    if (pending && !pending.handingOff) cancelWork(false);
  }
  cancel.addEventListener("click", () => cancelWork());
  panel.addEventListener("keydown", event => {
    if (!pending || event.key !== "Escape" || event.isComposing || event.keyCode === 229) return;
    event.preventDefault(); event.stopPropagation();
    cancelWork();
  });
  for (const { input } of inputs) input.addEventListener("change", () => {
    if (pending) return;
    setLabel(status, "");
    clearReview();
  });
  read.addEventListener("click", () => {
    const targets = selected().map(({ source }) => source);
    void work(read, "Reading selected tabs…", async current => {
      clearReview();
      // Watch every chosen tab while awaiting the others, then bind it to the revision we read.
      const sources = [comparisonSource(capture), ...targets];
      watchedSources = sources;
      if (!checkSources()) return;
      for (const [index, source] of targets.entries()) {
        const page = await readSource(source);
        if (!current() || !isOpen()) return;
        sources[index + 1] = comparisonSource(page);
        if (!checkSources()) return;
      }
      review = showBrowserComparisonEvidence(preview, sources, selectionOnlyTabs, Boolean(direct), refreshReview, tabLabels.marker);
      tabLabels.refresh();
      refreshReview();
      setLabel(status, direct ? "Review the excerpts before sending." : "Review the sources, then prepare an unsent draft.");
    });
  });
  draft.addEventListener("click", () => {
    const sources = reviewed;
    if (!sources) return;
    void work(draft, "Preparing comparison draft…", async (current, onHandoff) => {
      await prepare(sources, current, onHandoff);
      if (current()) onPrepared();
    });
  });
  update();
  return { button, panel, collapse, update, checkSources, cancelRead };
}
