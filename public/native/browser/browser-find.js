import { t } from "../studio-browser-sdk.js";
import { createFindControls } from "./browser-find-controls.js";

// Serial native operations and an epoch prevent late results from a previous
// query, navigation or tab from changing the visible search state.
export function createBrowserFind({ control, getTab, available, address, isPdf = () => false, restoreFocus = async () => {}, report = () => {} }) {
  let tab = null, epoch = 0, timer, poll, tail = Promise.resolve();
  let matches = null, findError = null, returnToAddress = false;
  const { element, input, counter, matchCase, previous, next, isShortcut, resetComposition } =
    createFindControls({ search, step, dismiss });
  const valid = (id, version) => tab === id && epoch === version && getTab()?.id === id && !element.hidden;
  const enqueue = work => { const result = tail.then(work); tail = result.catch(() => {}); return result; };
  function refreshMatchControls() {
    const pdf = tab !== null && isPdf(tab);
    const hadStepFocus = document.activeElement === previous || document.activeElement === next;
    previous.hidden = next.hidden = pdf;
    previous.disabled = next.disabled = pdf || !matches?.count;
    if (pdf && hadStepFocus) input.focus({ preventScroll: true });
    if (findError !== null) {
      if (counter.textContent !== findError) counter.textContent = findError;
      return;
    }
    if (!matches) return;
    if (!matches.count) { counter.textContent = t("No matches"); return; }
    const position = `${matches.active} / ${matches.count}`;
    counter.textContent = pdf && matches.count > 1 ? `${position} · ${t("First PDF match")}` : position;
  }
  function showFailure(error, id, version) {
    if (!valid(id, version)) return;
    findError = t(String(error?.message ?? error));
    refreshMatchControls();
  }
  async function readStatus(id, version) {
    if (!valid(id, version)) return;
    try {
      const result = await control({ kind: "findStatus", tab: id });
      if (!valid(id, version)) return;
      matches = result;
      findError = null;
      refreshMatchControls();
    } catch (error) {
      showFailure(error, id, version);
    }
  }
  function monitor(id, version) {
    clearTimeout(poll);
    poll = setTimeout(() => {
      if (!valid(id, version)) return;
      void enqueue(async () => {
        if (!valid(id, version)) return;
        if (!document.hidden) await readStatus(id, version);
        if (valid(id, version)) monitor(id, version);
      });
    }, 350);
  }
  function search() {
    clearTimeout(timer); clearTimeout(poll); const version = ++epoch, id = tab, text = input.value, caseSensitive = matchCase.getAttribute("aria-pressed") === "true";
    matches = findError = null; refreshMatchControls(); counter.textContent = text ? "…" : "";
    const run = () => { timer = null; return enqueue(async () => {
      if (!valid(id, version)) return;
      try {
        if (!text) { await control({ kind: "findStop", tab: id }); return; }
        await control({ kind: "findStart", tab: id, text, caseSensitive });
      } catch (error) {
        showFailure(error, id, version);
        return;
      }
      await readStatus(id, version);
      if (valid(id, version)) monitor(id, version);
    }); };
    timer = setTimeout(() => void run(), 120);
  }
  function step(backward) {
    if (!tab || !input.value || isPdf(tab)) return;
    if (timer) { search(); return; }
    if (!matches?.count) return;
    const id = tab, version = epoch;
    void enqueue(async () => {
      if (!valid(id, version) || isPdf(id) || !matches?.count) return;
      try {
        await control({ kind: "findStep", tab: id, backward });
      } catch (error) {
        // The native action may already have moved. Let status polling recover
        // the current position without issuing another directional action.
        showFailure(error, id, version);
        return;
      }
      await readStatus(id, version);
    });
  }
  async function close({ stopNative = true } = {}) {
    const id = tab; tab = null; matches = findError = null; resetComposition(); returnToAddress = false; epoch++; clearTimeout(timer); timer = null; clearTimeout(poll); element.hidden = true;
    if (id && stopNative) await enqueue(() => control({ kind: "findStop", tab: id })).catch(report);
  }
  async function dismiss() {
    const id = tab, toAddress = returnToAddress, focused = document.activeElement;
    const ownedFocus = element.contains(focused) || focused === document.body;
    const stopped = close(), version = epoch;
    const current = () => ownedFocus && id !== null && epoch === version && element.hidden && !tab && available() &&
      getTab()?.id === id && document.hasFocus() &&
      (document.activeElement === focused || document.activeElement === document.body);
    await stopped;
    if (!current()) return;
    try { await restoreFocus(id, { toAddress, current }); }
    catch (error) { if (current()) report(error); }
  }
  function open({ fromPage = false } = {}) {
    const selected = getTab();
    if (!available() || !selected) return;
    if (tab !== selected.id) {
      void close();
      tab = selected.id;
      input.value = "";
      counter.textContent = "";
    }
    if (fromPage || !element.contains(document.activeElement)) {
      returnToAddress = !fromPage && document.activeElement === address;
    }
    element.hidden = false;
    refreshMatchControls();
    input.focus();
    input.select();
  }
  const keydown = event => { if (!available() || !isShortcut(event)) return; event.preventDefault(); event.stopPropagation(); open(); };
  document.addEventListener("keydown", keydown, true);
  return { element, open, close, refreshMatchControls,
    destroy() { document.removeEventListener("keydown", keydown, true); return close(); } };
}
