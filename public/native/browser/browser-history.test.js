import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, getByLabelText, getByRole, waitFor } from "@testing-library/dom";
import { getLocale, setLocale, t, translateDocument } from "../../i18n.js";
import { showBrowserHistory } from "./browser-history.js";
const descriptors = ["showModal", "close"].map(name => [name, Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, name)]);
beforeEach(() => {
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value() { this.open = true; } });
  Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value() { this.open = false; this.dispatchEvent(new Event("close")); } });
});
afterEach(() => {
  document.body.replaceChildren(); vi.restoreAllMocks();
  for (const [name, descriptor] of descriptors) { if (descriptor) Object.defineProperty(HTMLDialogElement.prototype, name, descriptor); else delete HTMLDialogElement.prototype[name]; }
});
const visit = id => ({ id, url: `https://example.org/${id}`, title: `Page ${id}`, visitedAt: "2026-11-05T01:00:00Z" });
const idle = dialog => waitFor(() => expect(dialog.querySelector("fieldset").disabled).toBe(false));
async function open({ handle, onOpen = vi.fn() } = {}) {
  const calls = []; const invoke = vi.fn(async (command, { request }) => {
    expect(command).toBe("browser_history"); calls.push(request);
    return handle ? handle(request) : { entries: [visit(2), visit(1)], nextBefore: null, latestId: 2 };
  });
  const onClose = vi.fn(); const dialog = showBrowserHistory({ invoke, onOpen, onClose }); await idle(dialog);return { dialog, calls, onOpen, onClose };
}
it("searches literal input, pages without replacing earlier results and displays hostile titles as text", async () => {
  const h = await open({ handle: r => ({ entries: r.before ? [visit(1)] : [{ ...visit(2), title: '<img src=x onerror="alert(1)">' }], nextBefore: r.before ? null : 2, latestId: 2 }) });
  expect(h.dialog.querySelector("img")).toBeNull();
  getByRole(h.dialog, "button", { name: t("Show older visits") }).click(); await idle(h.dialog);
  expect(h.dialog.querySelectorAll('[role="listitem"]')).toHaveLength(2);expect(h.calls.at(-1).before).toBe(2);
  fireEvent.input(getByLabelText(h.dialog, t("Search browsing history")), { target: { value: "%_" } }); fireEvent.submit(h.dialog.querySelector("form")); await idle(h.dialog);
  expect(h.calls.at(-1)).toEqual({ kind: "list", query: "%_", before: null });expect(h.dialog.querySelectorAll('[role="listitem"]')).toHaveLength(1);
});
it("keeps original visit names and fallback URLs through selection and removal review", async () => {
  const url = "https://reading.example/guide";
  const entries = ["Close", "关闭", "Bookmarks", ""].map((title, i) => ({ ...visit(4 - i), title, url }));
  const { dialog, calls } = await open({ handle: () => ({ entries, nextBefore: null, latestId: 4 }) });
  const action = label => getByRole(dialog, "button", { name: t(label) });
  const checkNames = expected => {
    translateDocument(dialog);
    const names = Array.from(dialog.querySelectorAll(".browser-history-details"), row => row.firstElementChild.textContent);
    expect(names).toEqual(expected);
  };
  checkNames(["Close", "关闭", "Bookmarks", url]);
  expect(getByRole(dialog, "button", { name: `${t("Open visited page")}: Close`, description: url }).title).toBe(url);
  action("Select visits").click();
  checkNames(["Close", "关闭", "Bookmarks", url]);
  const check = id => dialog.querySelector(`[data-visit-id="${id}"] input`);
  check(4).click();
  check(3).click();
  action("Review removal").click();
  checkNames(["Close", "关闭"]);
  action("Change selected visits").click();
  check(3).click();
  action("Review removal").click();
  checkNames(["Close"]);
  expect(calls.map(request => request.kind)).toEqual(["list"]);
  action("Confirm removal").click();
  await idle(dialog);
  expect(calls.slice(1)).toEqual([{ kind: "removeSelected", ids: [4] }]);
});

it.each([1, 2])("uses the English review and receipt for %i selected visits", async count => {
  const locale = getLocale();
  try {
    setLocale("en");
    const { dialog } = await open();
    const action = name => getByRole(dialog, "button", { name });
    action("Select visits").click();
    for (const field of Array.from(dialog.querySelectorAll("input[type=checkbox]")).slice(0, count)) field.click();
    action("Review removal").click();
    const selected = count === 1 ? "1 selected visit" : "2 selected visits";
    const description = `Remove ${selected}? Other visits, bookmarks and tabs will be kept.`;
    getByRole(dialog, "button", { name: "Confirm removal", description }).click();
    await idle(dialog);
    expect(getByRole(dialog, "status").textContent).toBe(`Removed ${selected}.`);
  } finally { setLocale(locale); }
});

it("requires explicit clear confirmation and sends the displayed watermark", async () => {
  const h = await open(); getByRole(h.dialog, "button", { name: t("Clear browsing history") }).click(); await idle(h.dialog);
  expect(h.calls.every(r => r.kind === "list")).toBe(true);
  getByRole(h.dialog, "button", { name: t("Cancel") }).click(); await idle(h.dialog);expect(h.calls).toHaveLength(1);
  getByRole(h.dialog, "button", { name: t("Clear browsing history") }).click(); await idle(h.dialog);
  getByRole(h.dialog, "button", { name: t("Confirm clear history") }).click(); await idle(h.dialog);
  expect(h.calls).toContainEqual({ kind: "clear", throughId: 2 });expect(h.dialog.textContent).toContain(t("Browsing history cleared"));
});
it("describes same-title visit actions by readable path and keeps the exact navigation target", async () => {
  const url = "https://docs.example/%E8%AE%BE%E8%AE%A1?q=%E4%B8%AD";
  const shown = "https://docs.example/设计?q=%E4%B8%AD";
  const entries = [{ ...visit(2), title: "Docs", url }, { ...visit(1), title: "Docs" }];
  const { dialog, onOpen } = await open({ handle: () => ({ entries, nextBefore: null, latestId: 2 }) });
  const address = dialog.querySelector(".browser-history-meta");
  expect(address.textContent).toBe(shown);
  expect(address.title).toBe(url);
  const openPage = getByRole(dialog, "button", { name: `${t("Open visited page")}: Docs`, description: shown });
  openPage.click();
  await waitFor(() => expect(onOpen).toHaveBeenCalledWith(entries[0]));
});

it("keeps keyboard search focused and gives clear confirmation a safe default", async () => {
  const h = await open();
  const search = getByLabelText(h.dialog, t("Search browsing history"));
  const clear = getByRole(h.dialog, "button", { name: t("Clear browsing history") });
  expect(document.activeElement).toBe(search);
  fireEvent.input(search, { target: { value: "Page" } });
  fireEvent.submit(h.dialog.querySelector("form"));
  await idle(h.dialog);
  expect(document.activeElement).toBe(search);
  expect(h.calls.at(-1).query).toBe("Page");
  fireEvent.input(search, { target: { value: "" } });
  search.dispatchEvent(new Event("search"));
  await idle(h.dialog);
  expect(h.calls.at(-1).query).toBe("");
  clear.focus();
  clear.click();
  await idle(h.dialog);
  const cancel = getByRole(h.dialog, "button", { name: t("Cancel") });
  expect(document.activeElement).toBe(cancel);
  cancel.click();
  await idle(h.dialog);
  expect(document.activeElement).toBe(clear);
  expect(h.calls.every(request => request.kind === "list")).toBe(true);
});
it("removes only the selected visit and preserves the search", async () => {
  const h = await open(); fireEvent.input(getByLabelText(h.dialog, t("Search browsing history")), { target: { value: "Page" } }); fireEvent.submit(h.dialog.querySelector("form")); await idle(h.dialog);
  getByRole(h.dialog, "button", { name: `${t("Remove visit")}: Page 1` }).click(); await idle(h.dialog);
  expect(h.calls).toContainEqual({ kind: "remove", id: 1 });expect(h.calls.at(-1)).toEqual({ kind: "list", query: "Page", before: null });
});
it("uses the unfiltered page returned by a successful visit deletion", async () => {
  const h = await open({ handle: request => request.kind === "remove"
    ? { entries: [visit(1)], nextBefore: null, latestId: 1 }
    : { entries: [visit(2), visit(1)], nextBefore: null, latestId: 2 } });
  getByRole(h.dialog, "button", { name: `${t("Remove visit")}: Page 2` }).click();
  await idle(h.dialog);
  expect(h.calls.map(request => request.kind)).toEqual(["list", "remove"]);
  expect(h.dialog.querySelector('[data-visit-id="2"]')).toBeNull();
  expect(h.dialog.querySelector('[data-visit-id="1"]')).not.toBeNull();
  expect(getByRole(h.dialog, "status").textContent).toBe(t("History visit removed"));
});

it("only removes reviewed IDs, keeping the displayed query and newly loaded rows unchecked", async () => {
  let applied = false;
  const h = await open({ handle: r => {
    if (r.kind === "removeSelected") applied = true;
    if (applied) return { entries: [visit(2)], nextBefore: null, latestId: 2 };
    return r.before
      ? { entries: [visit(1)], nextBefore: null, latestId: 3 }
      : { entries: [visit(3), visit(2)], nextBefore: 2, latestId: 3 };
  } });
  const { dialog } = h;
  const action = key => getByRole(dialog, "button", { name: t(key) });
  const checks = () => [...dialog.querySelectorAll('input[type="checkbox"]')];
  fireEvent.input(getByRole(dialog, "searchbox"), { target: { value: "Page" } });
  fireEvent.submit(dialog.querySelector("form"));
  await idle(dialog);
  action("Select visits").click();
  expect(action("Review removal").disabled).toBe(true);
  action("Select all loaded visits").click();
  expect(checks().map(field => field.checked)).toEqual([true, true]);
  action("Show older visits").click();
  await idle(dialog);
  expect(checks().map(field => field.checked)).toEqual([true, true, false]);
  expect(document.activeElement).toBe(checks()[2]);
  checks()[1].click();
  checks()[2].click();
  action("Review removal").click();
  expect(document.activeElement).toBe(action("Change selected visits"));
  expect(dialog.textContent).not.toContain("Page 2");
  expect(dialog.textContent).not.toContain(t("Clear browsing history"));
  action("Change selected visits").click();
  expect(checks().map(field => field.checked)).toEqual([true, false, true]);
  expect(h.calls.every(r => r.kind === "list")).toBe(true);
  action("Review removal").click();
  const confirm = action("Confirm removal");
  confirm.click();
  confirm.click();
  await idle(dialog);
  expect(h.calls.slice(3)).toEqual([
    { kind: "removeSelected", ids: [3, 1] },
    { kind: "list", query: "Page", before: null },
  ]);
  expect(getByRole(dialog, "searchbox").value).toBe("Page");
  expect(dialog.querySelectorAll("[data-visit-id]")).toHaveLength(1);
  expect(dialog.querySelector('[data-visit-id="2"]')).not.toBeNull();
});

it.each(["keydown", "cancel"])("backs out of review and selection via %s and invalidates detached confirmation", async path => {
  const { dialog, calls } = await open();
  const action = key => getByRole(dialog, "button", { name: t(key) });
  const pressEscape = () => path === "keydown" ? fireEvent.keyDown(document.activeElement, { key: "Escape" })
    : dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
  action("Select visits").click();
  action("Select all loaded visits").click();
  action("Deselect all loaded visits").click();
  expect(action("Review removal").disabled).toBe(true);
  dialog.querySelector("input[type=checkbox]").click();
  action("Review removal").click();
  const confirm = action("Confirm removal");
  fireEvent.keyDown(document.activeElement, { key: "Escape", isComposing: true });
  fireEvent.keyDown(document.activeElement, { key: "Escape", repeat: true });
  expect(document.activeElement).toBe(action("Change selected visits"));
  expect(pressEscape()).toBe(false);
  expect(document.activeElement).toBe(action("Review removal"));
  expect(pressEscape()).toBe(false);
  expect(document.activeElement).toBe(action("Select visits"));
  confirm.click();
  await idle(dialog);
  expect(calls.map(r => r.kind)).toEqual(["list"]);
});

it("preserves the reviewed visits after a rejected batch, without falling back to a global clear", async () => {
  const { dialog, calls } = await open({ handle: r => {
    if (r.kind !== "list") throw Error("Selected visits changed. Cancel and refresh history.");
    return { entries: [visit(2), visit(1)], nextBefore: null, latestId: 2 };
  } });
  const action = key => getByRole(dialog, "button", { name: t(key) });
  action("Select visits").click();
  action("Select all loaded visits").click();
  action("Review removal").click();
  action("Confirm removal").click();
  await idle(dialog);
  expect(calls.map(r => r.kind)).toEqual(["list", "removeSelected"]);
  expect(dialog.textContent).toContain(t("Selected visits changed. Cancel and refresh history."));
  expect(document.activeElement).toBe(action("Change selected visits"));
  action("Change selected visits").click();
  expect(dialog.querySelectorAll('input:checked')).toHaveLength(2);
  action("Cancel").click();
  expect(dialog.querySelectorAll("[data-visit-id]")).toHaveLength(2);
  expect(calls).toHaveLength(2);
});

it.each(["remove", "removeSelected", "clear"])("remembers a successful %s while filtered history refresh fails", async kind => {
  let applied = false;
  let rejectRefresh = false;
  const refreshed = kind === "clear" ? [visit(3)] : [visit(1)];
  const h = await open({ handle: request => {
    if (request.kind === kind) {
      applied = true;
      rejectRefresh = true;
      return { entries: [visit(3)], nextBefore: null, latestId: 3 };
    }
    if (rejectRefresh) {
      rejectRefresh = false;
      throw Error("History refresh unavailable");
    }
    return { entries: applied ? refreshed : [visit(2), visit(1)],
      nextBefore: null, latestId: applied ? 3 : 2 };
  } });
  const { dialog } = h;
  const search = getByRole(dialog, "searchbox");
  fireEvent.input(search, { target: { value: "Page" } });
  fireEvent.submit(dialog.querySelector("form"));
  await idle(dialog);
  const clear = getByRole(dialog, "button", { name: t("Clear browsing history") });
  if (kind === "clear") {
    clear.click();
    await idle(dialog);
    getByRole(dialog, "button", { name: t("Confirm clear history") }).click();
  } else if (kind === "removeSelected") {
    getByRole(dialog, "button", { name: t("Select visits") }).click();
    getByRole(dialog, "checkbox", { name: /Page 2/ }).click();
    getByRole(dialog, "button", { name: t("Review removal") }).click();
    getByRole(dialog, "button", { name: t("Confirm removal") }).click();
  } else {
    getByRole(dialog, "button", { name: `${t("Remove visit")}: Page 2` }).click();
  }
  await idle(dialog);
  expect(dialog.querySelector('[data-visit-id="2"]')).toBeNull();
  expect(dialog.querySelector('[data-visit-id="3"]')).toBeNull();
  expect(Boolean(dialog.querySelector('[data-visit-id="1"]'))).toBe(kind !== "clear");
  expect(dialog.querySelector(".browser-history-confirm").hidden).toBe(true);
  expect(clear.disabled).toBe(kind === "clear");
  const receipt = kind === "removeSelected" ? t("Removed 1 selected visit.")
    : t(kind === "clear" ? "Browsing history cleared" : "History visit removed");
  expect(getByRole(dialog, "status").textContent).toContain(receipt);
  expect(getByRole(dialog, "status").textContent).toContain("History refresh unavailable");
  expect(search.value).toBe("Page");
  getByRole(dialog, "button", { name: t("Refresh history") }).click();
  await idle(dialog);
  const expected = kind === "removeSelected" ? { kind, ids: [2] }
    : kind === "clear" ? { kind, throughId: 2 } : { kind, id: 2 };
  expect(h.calls.filter(request => request.kind !== "list")).toEqual([expected]);
  expect(h.calls.at(-1)).toEqual({ kind: "list", query: "Page", before: null });
  expect(dialog.querySelector('[data-visit-id="3"]') !== null).toBe(kind === "clear");
});

it("keeps the manager and records on failed navigation, then closes after actual success", async () => {
  const onOpen = vi.fn().mockRejectedValueOnce(Error("Blocked test")).mockResolvedValueOnce(); const h = await open({ onOpen });
  getByRole(h.dialog, "button", { name: `${t("Open visited page")}: Page 2` }).click(); await idle(h.dialog);
  expect(h.dialog.open).toBe(true);expect(h.dialog.textContent).toContain("Blocked test");expect(h.onClose).not.toHaveBeenCalled();
  getByRole(h.dialog, "button", { name: `${t("Open visited page")}: Page 2` }).click(); await waitFor(() => expect(h.onClose).toHaveBeenCalledOnce());
  expect(h.calls.every(r => r.kind === "list")).toBe(true);
});
it("can open successive history results in the background without closing the search", async () => {
  const h = await open();
  for (const id of [2, 1]) {
    getByRole(h.dialog, "button", { name: `${t("Open in background tab")}: Page ${id}` }).click();
    await idle(h.dialog);
    expect(h.onOpen).toHaveBeenLastCalledWith(visit(id), { background: true });
    expect(getByRole(h.dialog, "status").textContent).toBe(t("Opened in a background tab"));
  }
  expect(h.dialog.open).toBe(true);
  expect(h.onClose).not.toHaveBeenCalled();
  expect(h.calls).toHaveLength(1);
});
it("retains rows when deletion fails and still permits closing during a pending read", async () => {
  const h = await open({ handle: r => { if (r.kind !== "list") throw Error("Storage failed"); return { entries: [visit(1)], nextBefore: null, latestId: 1 }; } });
  getByRole(h.dialog, "button", { name: `${t("Remove visit")}: Page 1` }).click(); await idle(h.dialog);expect(h.dialog.textContent).toContain("Storage failed");expect(h.dialog.querySelectorAll('[role="listitem"]')).toHaveLength(1);
  const onClose = vi.fn(); const slow = showBrowserHistory({ invoke: () => new Promise(() => {}), onClose });
  getByRole(slow, "button", { name: t("Close") }).click();expect(onClose).toHaveBeenCalledOnce();expect(slow.isConnected).toBe(false);
});


it.each(["native cancel", "search Escape"])("discards only the clear review through %s and preserves filtered history", async path => {
  const history = await open();
  const { dialog } = history;
  const search = getByLabelText(dialog, t("Search browsing history"));
  fireEvent.input(search, { target: { value: "Page" } });
  fireEvent.submit(dialog.querySelector("form"));
  await idle(dialog);
  const clear = getByRole(dialog, "button", { name: t("Clear browsing history") });
  clear.click();
  await idle(dialog);
  const review = dialog.querySelector(".browser-history-confirm");
  const apply = getByRole(review, "button", { name: t("Confirm clear history") });
  if (path === "search Escape") {
    search.focus();
    fireEvent.keyDown(search, { key: "Escape" });
  } else {
    const cancel = new Event("cancel", { cancelable: true });
    if (dialog.dispatchEvent(cancel)) dialog.close();
  }
  expect(dialog.open).toBe(true);
  expect(review.hidden).toBe(true);
  expect(document.activeElement).toBe(clear);
  expect(search.value).toBe("Page");
  expect(dialog.querySelectorAll('[role="listitem"]')).toHaveLength(2);
  clear.click();
  await idle(dialog);
  apply.click();
  expect(history.calls).toHaveLength(2);
  getByRole(review, "button", { name: t("Cancel") }).click();
  const close = new Event("cancel", { cancelable: true });
  if (dialog.dispatchEvent(close)) dialog.close();
  expect(dialog.open).toBe(false);
  expect(history.onClose).toHaveBeenCalledOnce();
});


it("keeps paging and row updates on the displayed query when a newer search fails", async () => {
  const previous = "invoice $&_%";
  let newerReads = 0;
  let removed = false;
  const row = (id, title) => ({ ...visit(id), title });
  const history = await open({ handle: request => {
    if (request.kind === "remove") { removed = true; return null; }
    if (request.query === "newsletter") {
      if (request.before === null && ++newerReads === 1) throw Error("Search temporarily unavailable");
      return { entries: [row(9, "Newsletter")], nextBefore: null, latestId: 12 };
    }
    return { entries: request.before ? [row(3, "Earlier invoice")] : [row(removed ? 8 : 12, removed ? "Second invoice" : "Latest invoice")],
      nextBefore: request.before ? null : 6, latestId: 12 };
  } });
  const { dialog, calls } = history;
  const query = getByRole(dialog, "searchbox");
  const submit = async value => {
    fireEvent.input(query, { target: { value } });
    fireEvent.submit(dialog.querySelector("form"));
    await idle(dialog);
  };
  await submit(previous);
  await submit("newsletter");
  expect(getByRole(dialog, "status").textContent).toBe("Search temporarily unavailable");
  expect(dialog.querySelector('[data-visit-id="12"]')).not.toBeNull();

  getByRole(dialog, "button", { name: t("Show older visits") }).click();
  await idle(dialog);
  expect(calls.at(-1)).toEqual({ kind: "list", query: previous, before: 6 });
  expect(dialog.querySelector('[data-visit-id="3"]')).not.toBeNull();
  expect(dialog.querySelector('[data-visit-id="9"]')).toBeNull();
  const filter = dialog.querySelector(".browser-history-filter");
  expect(filter.hidden).toBe(false);
  expect(filter.textContent).toContain(previous);

  getByRole(dialog, "button", { name: t("Remove visit") + ": Latest invoice" }).click();
  await idle(dialog);
  expect(calls.at(-2)).toEqual({ kind: "remove", id: 12 });
  expect(calls.at(-1)).toEqual({ kind: "list", query: previous, before: null });
  expect(dialog.querySelector('[data-visit-id="8"]')).not.toBeNull();
  expect(filter.hidden).toBe(false);

  getByRole(dialog, "button", { name: t("Refresh history") }).click();
  await idle(dialog);
  expect(calls.at(-1)).toEqual({ kind: "list", query: "newsletter", before: null });
  expect(dialog.querySelectorAll("[data-visit-id]")).toHaveLength(1);
  expect(dialog.querySelector('[data-visit-id="9"]')).not.toBeNull();
  expect(filter.hidden).toBe(true);
});

it("identifies previously unfiltered history after a failed search", async () => {
  const { dialog } = await open({ handle: request => {
    if (request.query) throw Error("Unavailable");
    return { entries: [visit(1)], nextBefore: null, latestId: 1 };
  } });
  fireEvent.input(getByRole(dialog, "searchbox"), { target: { value: "new filter" } });
  fireEvent.submit(dialog.querySelector("form"));
  await idle(dialog);
  const filter = dialog.querySelector(".browser-history-filter");
  expect(filter?.hidden).toBe(false);
  expect(filter.textContent).toBe(t("Showing unfiltered history."));
});


it("does not offer paging or clearing before the first successful history read", async () => {
  const { dialog, calls } = await open({ handle: () => { throw Error("History unavailable"); } });
  expect(getByRole(dialog, "status").textContent).toBe("History unavailable");
  expect(dialog.querySelector(".browser-history-filter").hidden).toBe(true);
  expect(getByRole(dialog, "button", { name: t("Clear browsing history") }).disabled).toBe(true);
  expect(dialog.querySelector(".browser-history-content > button").hidden).toBe(true);
  expect(calls).toEqual([{ kind: "list", query: "", before: null }]);
});
it("combines local days, exact hostname and query, pages and resets an empty result without opening tabs", async () => {
  const { dialog, calls, onOpen } = await open({ handle: request => {
    if (request.filters?.host && !request.before) return { entries: [visit(9)], nextBefore: 9, latestId: 10 };
    if (request.before) return { entries: [visit(2)], nextBefore: null, latestId: 10 };
    if (request.filters) return { entries: [], nextBefore: null, latestId: 10 };
    return { entries: [{ ...visit(10), url: "https://EXAMPLE.org:8443/?next=https://other.test" }], nextBefore: null, latestId: 10 };
  } });
  getByRole(dialog, "searchbox").value = " docs ";
  getByLabelText(dialog, t("Visited from")).value = "2026-01-01";
  getByLabelText(dialog, t("Visited through")).value = "2026-01-15";
  const click = async name => { getByRole(dialog, "button", { name }).click(); await idle(dialog); };
  await click(t("Same site") + ": example.org");
  const filters = { from: "2026-01-01", to: "2026-01-15", host: "example.org" };
  expect(calls.at(-1)).toEqual({ kind: "list", query: "docs", before: null, filters });
  await click(t("Show older visits"));
  expect(calls.at(-1)).toEqual({ kind: "list", query: "docs", before: 9, filters });
  expect(dialog.querySelectorAll("[data-visit-id]")).toHaveLength(2);
  await click(t("Remove site filter") + ": example.org");
  expect(calls.at(-1)).toEqual({ kind: "list", query: "docs", before: null, filters: { from: filters.from, to: filters.to } });
  expect(dialog.querySelectorAll("[data-visit-id]")).toHaveLength(0);
  await click(t("Reset filters"));
  expect(calls.at(-1)).toEqual({ kind: "list", query: "", before: null });
  expect(dialog.querySelector("[data-visit-id='10']")).not.toBeNull();
  expect(onOpen).not.toHaveBeenCalled();
});
it("rejects reversed day ranges without changing the displayed page", async () => {
  const { dialog, calls } = await open();
  getByLabelText(dialog, t("Visited from")).value = "2026-02-01";
  getByLabelText(dialog, t("Visited through")).value = "2026-01-31";
  fireEvent.submit(dialog.querySelector("form"));
  await idle(dialog);
  expect(getByRole(dialog, "status").textContent).toBe(t("Start date must not follow end date."));
  expect(calls).toHaveLength(1);
  expect(dialog.querySelectorAll("[data-visit-id]")).toHaveLength(2);
});
it("keeps the displayed date and hostname for paging after a failed filter change", async () => {
  const { dialog, calls } = await open({ handle: request => {
    if (request.filters?.to) throw Error("Unavailable");
    return { entries: [visit(request.before ? 1 : 3)], nextBefore: request.before ? null : 3, latestId: 3 };
  } });
  getByLabelText(dialog, t("Visited from")).value = "2026-01-01";
  getByRole(dialog, "button", { name: t("Same site") + ": example.org" }).click();
  await idle(dialog);
  getByLabelText(dialog, t("Visited through")).value = "2026-05-01";
  fireEvent.submit(dialog.querySelector("form"));
  await idle(dialog);
  expect(dialog.querySelector(".browser-history-filter").textContent).toContain("example.org");
  getByRole(dialog, "button", { name: t("Show older visits") }).click();
  await idle(dialog);
  expect(calls.at(-1)).toEqual({ kind: "list", query: "", before: 3,
    filters: { from: "2026-01-01", host: "example.org" } });
  expect(dialog.querySelectorAll("[data-visit-id]")).toHaveLength(2);
});
