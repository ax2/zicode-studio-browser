import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { getLocale, setLocale } from "../../i18n.js";
import { createBrowserModelAssistant } from "./browser-model-assistant.js";

const locale = getLocale();
const model = { provider: "fixture", modelId: "offline", fingerprint: "test" };
const snapshot = { models: [model], effectiveBrowserModel: model, revision: "v1" };
const reply = { text: "Two observations [1] [2].", model };
const url = "https://docs.example/guide";
const readAt = "2026-12-31T09:41:00Z";
let controller;

afterEach(() => {
  controller?.dispose();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  setLocale(locale);
});

function source(tab, selection, documentRevision) {
  return { tab, title: "Open", url, documentRevision, capturedAt: readAt, selection, selectionOnly: true };
}

async function setup() {
  setLocale("en");
  const tabs = [{ id: "other" }, { id: "b", group: { name: "Close" } }, { id: "a", group: { name: "Research" } }];
  const sources = [source("a", "12 guides", 11), { ...source("b", "Configuration", 13), selectionTruncated: true }];
  const verify = vi.fn(async () => {});
  const actions = { autoLoad: () => true, load: async () => snapshot, ask: vi.fn(async () => reply),
    save: vi.fn(async () => ({ ...snapshot, browser: model })), cancel: vi.fn() };
  const artifacts = { save: vi.fn(async () => ({ id: "saved" })) };
  controller = createBrowserModelAssistant({ actions, prompt: () => "Summary", artifacts, verifyComparison: verify,
    isCurrent: () => true, setBusy: vi.fn() });
  const { element, compare } = controller;
  document.body.append(element);
  element.append(compare.button);
  const getTabs = vi.fn(() => tabs);
  const set = entries => compare.setSources(entries, getTabs);
  set(sources);
  const view = within(element);
  const send = compare.button;
  await waitFor(() => expect(send.disabled).toBe(false));
  const answer = async () => {
    send.click();
    return await view.findByRole("list", { name: "Comparison sources" });
  };
  return { element, view, tabs, sources, actions, artifacts, send, set, verify, getTabs, answer };
}

it("ties each citation to the window at send time, not the order when chosen or when the reply arrived", async () => {
  const f = await setup();
  const pending = Promise.withResolvers();
  f.actions.ask.mockReturnValueOnce(pending.promise);
  f.tabs.unshift({ id: "skipped" });
  f.send.click();
  await waitFor(() => expect(f.actions.ask).toHaveBeenCalledOnce());
  f.tabs[2].group.name = "Renamed";
  f.tabs.reverse();
  f.set(null);
  pending.resolve(reply);
  const list = await f.view.findByRole("list", { name: "Comparison sources" });
  const rows = [...list.querySelectorAll("details")];
  expect(rows).toHaveLength(2);
  expect(rows.map(row => row.querySelector("summary").textContent)).toEqual([
    `[1] Open · Tab at send time 4 · Research ${url} · Selected text`,
    `[2] Open · Tab at send time 3 · Close ${url} · Selected text · Selected text was shortened`,
  ]);
  expect(rows.every(row => !row.open)).toBe(true);
  expect(document.activeElement).toBe(f.view.getByRole("textbox", { name: "Browser model answer" }));
  expect(f.getTabs).toHaveBeenCalledOnce();
  rows[1].open = true;
  const excerpt = within(rows[1]).getByRole("textbox", { name: "[2] Selected text" });
  expect(excerpt.readOnly).toBe(true);
  expect(excerpt.value).toBe("Configuration");
  expect(rows[1].textContent).toContain(readAt);
  expect(rows[1].textContent).toContain("Document revision · 13");
  const request = f.actions.ask.mock.calls[0][0];
  expect(request.prompt).not.toMatch(/Research|Close|Renamed|Tab at send time|skipped/);
  f.view.getByRole("button", { name: "Save analysis to Artifacts" }).click();
  await waitFor(() => expect(f.artifacts.save).toHaveBeenCalledOnce());
  const [analysis] = f.artifacts.save.mock.calls[0];
  expect(analysis.sources).toEqual(f.sources.map(({ tab, selection, ...metadata }) => metadata));
  expect(JSON.stringify(analysis)).not.toMatch(/Research|Close|Configuration|12 guides/);
  expect(f.actions.ask).toHaveBeenCalledOnce();
  expect(f.verify).toHaveBeenCalledOnce();
});

it("localizes only interface labels, preserving literal text, expanded rows, focus and a reversed selection", async () => {
  const f = await setup();
  const mixed = { ...f.sources[0], selectionOnly: false, selection: "Open", text: "Selected text\n<script>literal</script>", textTruncated: true };
  f.set([mixed, f.sources[1]]);
  const list = await f.answer();
  const [first, second] = list.querySelectorAll("details");
  expect(first).toBeTruthy();
  first.open = true;
  const excerpt = within(first).getByRole("textbox", { name: "[1] Page content" });
  excerpt.focus();
  excerpt.setSelectionRange(2, 9, "backward");
  setLocale("zh-CN");
  expect(f.view.getByRole("list", { name: "对比来源" })).toBe(list);
  expect(first.open).toBe(true);
  expect(second.open).toBe(false);
  expect(first.textContent).toContain("网页内容较长，已截取部分内容。");
  expect(second.textContent).toContain("选中文字 · 所选文字较长，已截取部分内容。");
  expect(second.textContent).toContain("发送时的标签页 2 · Close");
  expect(second.textContent).toContain("Open");
  expect(within(first).getByRole("textbox", { name: "[1] 选中文字" }).value).toBe("Open");
  expect(within(first).getByRole("textbox", { name: "[1] 网页内容" })).toBe(excerpt);
  expect(document.activeElement).toBe(excerpt);
  expect([excerpt.selectionStart, excerpt.selectionEnd, excerpt.selectionDirection]).toEqual([2, 9, "backward"]);
  expect(excerpt.value).toBe(mixed.text);
  expect(list.querySelector("script")).toBeNull();
  setLocale("en");
  expect(second.textContent).toContain("Selected text was shortened");
  expect(f.verify).toHaveBeenCalledOnce();
  expect(f.actions.ask).toHaveBeenCalledOnce();
});

it("limits each view to the material used, even after changing scope or losing the tab", async () => {
  const f = await setup();
  f.tabs.pop();
  const [first, second] = f.sources;
  f.set([{ ...first, title: url }, { ...second, selectionOnly: false, selection: "", text: "Only the page" }]);
  const list = await f.answer();
  f.set([{ ...first, selectionOnly: false, text: "New body" }, second]);
  const rows = [...list.querySelectorAll("details")];
  expect(rows).toHaveLength(2);
  expect(rows[0].querySelector("summary").textContent).toBe(`[1] ${url} Selected text`);
  expect([...list.querySelectorAll("textarea")].map(input => input.value)).toEqual(["12 guides", "Only the page"]);
  expect(f.actions.ask).toHaveBeenCalledOnce();
});

it("reveals the focused excerpt on resize and releases the observer and source text on disposal", async () => {
  const f = await setup();
  const panel = document.createElement("aside");
  panel.className = "browser-assistant";
  document.body.append(panel);
  panel.append(f.element);
  Object.defineProperty(panel, "clientHeight", { value: 100 });
  const disconnect = vi.fn();
  let resize;
  vi.stubGlobal("ResizeObserver", class {
    constructor(fn) { resize = fn; }
    observe() {}
    disconnect = disconnect;
  });
  const list = await f.answer();
  list.querySelector("details").open = true;
  const excerpt = list.querySelector("textarea");
  excerpt.getBoundingClientRect = () => ({ top: 200, bottom: 260, height: 60 });
  resize();
  expect(panel.scrollTop).toBe(0);
  excerpt.focus();
  resize();
  expect(panel.scrollTop).toBe(180);
  panel.scrollTop = 100;
  panel.dispatchEvent(new Event("scroll"));
  expect(panel.scrollTop).toBe(100);
  controller.dispose();
  expect(disconnect).toHaveBeenCalledOnce();
  expect(list.childElementCount).toBe(0);
});

it.each(["summary", "model"])("keeps evidence on retry failure and removes it after a successful %s change", async mode => {
  const f = await setup();
  const list = await f.answer();
  const row = list.querySelector("details");
  expect(row).toBeTruthy();
  row.open = true;
  f.actions.ask.mockRejectedValueOnce(Error("module_model_request_timeout"));
  f.send.click();
  await waitFor(() => expect(f.element.textContent).toContain("timed out"));
  expect(row.open && row.isConnected).toBe(true);
  expect(row.querySelector("textarea").value).toBe("12 guides");
  if (mode === "summary") f.view.getByRole("button", { name: "Send page and summarize" }).click();
  else fireEvent.change(f.view.getByRole("combobox"), { target: { value: JSON.stringify(["fixture", "offline"]) } });
  await waitFor(() => expect(list.hidden).toBe(true));
  expect(row.isConnected).toBe(false);
  expect(list.childElementCount).toBe(0);
  expect(f.actions.ask).toHaveBeenCalledTimes(mode === "summary" ? 3 : 2);
});
