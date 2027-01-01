import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { getLocale, setLocale, t } from "../../i18n.js";
import { setupBrowserApp } from "./browser-app.js";

const original = getLocale();
const source = { id: "source", title: "Manual", url: "https://docs.example/" };
const capture = {
  tab: source.id, documentRevision: 3, capturedAt: "2026-12-31T12:00:00Z",
  page: { title: source.title, url: source.url, text: "Review the whole manual.", selection: "Review" },
};
let app;

afterEach(async () => {
  await app?.canDeactivate();
  app = undefined;
  document.body.replaceChildren();
  setLocale(original);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function open(modelGateway) {
  setLocale("en");
  const root = document.createElement("main");
  document.body.append(root);
  vi.stubGlobal("ResizeObserver", class { observe() {} });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function () {
    const width = root.querySelector(".browser-assistant:not([hidden])") ? 550 : 900;
    return this.classList.contains("browser-viewport")
      ? { x: 30, y: 80, width, height: 580 } : { x: 0, y: 0, width: 0, height: 0 };
  });
  const target = { sceneId: "fixture", workspaceId: "test", sessionId: "one", runtimeMode: "ai" };
  const read = vi.fn(async () => capture);
  const handoff = vi.fn();
  const widths = [];
  let emit;
  const invoke = vi.fn(async (command, args) => {
    if (command === "browser_get_state") return {
      startupMode: "browser", session: { revision: 0, activeTab: source.id, tabs: [source] },
    };
    if (command === "browser_capture_page") return read();
    const request = args?.request;
    if (request?.kind === "status") return { surfaceRevision: 0, tabs: [{ ...source, documentRevision: 3 }] };
    if (request?.kind === "present") widths.push(request.bounds.width);
    return {};
  });
  app = setupBrowserApp({
    invoke, getTarget: () => target, onPrepareDraft: handoff, modelGateway,
    listen: async (_name, callback) => { emit = payload => callback({ payload }); },
  });
  app.renderContent(root);
  const present = width => waitFor(() => expect(widths.at(-1)).toBe(width));
  await present(900);
  const view = within(root);
  const trigger = view.getByRole("button", { name: "Read page" });
  trigger.click();
  await present(550);
  const host = view.getByRole("complementary", { name: "Browser assistant" });
  const panel = within(host);
  const question = panel.getByRole("textbox", { name: "Question about this page" });
  const fold = panel.getByRole("button", { name: "Collapse assistant" });
  return { view, host, panel, read, trigger, fold, question, target, handoff, emit, present, invoke };
}

it("resumes the same selection, question and cursor in a resized surface without reading again", async () => {
  const { view, host, panel, read, trigger, fold, question, handoff, present, invoke } = await open();
  const scope = panel.getByRole("checkbox", { name: "Use only selected text for AI and Chat drafts" });
  scope.click();
  fireEvent.input(question, { target: { value: "Review only these words" } });
  question.setSelectionRange(3, 9, "backward");
  question.focus();
  fold.focus();
  const icon = () => trigger.querySelector("svg path").getAttribute("d");
  const initial = icon();
  expect(initial).toBeTruthy();
  host.scrollTop = 84;
  fold.click();
  await present(900);
  expect(host.hidden).toBe(true);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(trigger);
  expect(view.getByRole("button", { name: "Expand browser assistant" })).toBe(trigger);
  expect(icon()).not.toBe(initial);
  setLocale("zh-CN");
  expect(trigger.title).toBe("展开网页助手");
  expect(trigger.getAttribute("aria-label")).toBe(trigger.title);
  trigger.click();
  await present(550);
  expect(host.hidden).toBe(false);
  expect(host.scrollTop).toBe(84);
  expect(icon()).toBe(initial);
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  expect(trigger.title).toBe(t("Read page"));
  expect(document.activeElement).toBe(question);
  expect(question.value).toBe("Review only these words");
  expect([question.selectionStart, question.selectionEnd, question.selectionDirection]).toEqual([3, 9, "backward"]);
  expect(scope.checked).toBe(true);
  expect(host.querySelector(".browser-capture-text").value).toBe("Review");
  expect(read).toHaveBeenCalledTimes(1);
  expect(handoff).not.toHaveBeenCalled();
  expect(invoke.mock.calls.some(([, args]) => args?.request?.kind === "hide")).toBe(false);
  fireEvent.keyDown(question, { key: "Escape" });
  expect(host.childElementCount).toBe(0);
  expect(document.activeElement).toBe(trigger);
  trigger.click();
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
});

it.each([
  { kind: "navigationStarted" },
  { kind: "navigationFinished", documentRevision: 4, success: true },
])("drops a collapsed preview on $kind even at the same URL", async event => {
  const { trigger, host, fold, emit, read, question } = await open();
  fold.click();
  emit({ ...event, tab: source.id });
  expect(trigger.title).toBe("Read page");
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(host.hidden).toBe(true);
  expect(question.isConnected).toBe(false);
  expect(read).toHaveBeenCalledTimes(1);
});

it("rejects a switch to another conversation without reading into it", async () => {
  const { fold, host, trigger, question, target, read, handoff } = await open();
  fireEvent.input(question, { target: { value: "Keep this in session one" } });
  fold.click();
  target.sessionId = "two";
  trigger.click();
  expect(host.hidden).toBe(true);
  expect(question.isConnected).toBe(false);
  expect(trigger.title).toBe("Read page");
  expect(document.body.textContent).toContain("Page or conversation changed. Read the page again.");
  expect(read).toHaveBeenCalledTimes(1);
  expect(handoff).not.toHaveBeenCalled();
  trigger.click();
  await waitFor(() => expect(host.hidden).toBe(false));
  expect(host.querySelector(".browser-capture-question textarea").value).toBe("");
});

it("ignores a replacement read that was in flight when the assistant collapsed", async () => {
  const { trigger, fold, question, host, read } = await open();
  let resolve;
  read.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  trigger.click();
  await waitFor(() => expect(resolve).toBeTypeOf("function"));
  fold.click();
  resolve({ ...capture, page: { ...capture.page, text: "Replacement text" } });
  await app.finishWindowWrites();
  expect(host.hidden).toBe(true);
  trigger.click();
  expect(host.hidden).toBe(false);
  expect(document.activeElement).toBe(question);
  expect(host.querySelector(".browser-capture-text").value).toBe("Selected text\nReview\n\nReview the whole manual.");
  expect(read).toHaveBeenCalledTimes(2);
});

it("only hands off the reviewed selection after expanding and explicitly requesting a draft", async () => {
  const { fold, panel, trigger, handoff, read } = await open();
  panel.getByRole("checkbox", { name: "Use only selected text for AI and Chat drafts" }).click();
  const prepare = panel.getByRole("button", { name: "Prepare chat draft" });
  fold.click();
  prepare.click();
  expect(read).toHaveBeenCalledTimes(1);
  expect(handoff).not.toHaveBeenCalled();
  trigger.click();
  expect(handoff).not.toHaveBeenCalled();
  read.mockResolvedValueOnce({ ...capture, page: { ...capture.page, selection: "whole manual" } });
  prepare.click();
  await waitFor(() => expect(handoff).toHaveBeenCalledTimes(1));
  expect(read).toHaveBeenCalledTimes(2);
  const { prompt } = handoff.mock.calls[0][0];
  expect(JSON.parse(prompt.slice(prompt.indexOf("{")))).toMatchObject({ selectionOnly: true, selection: "Review" });
  expect(prompt).not.toContain("whole manual");
});

it("waits for both model and notebook setup without blocking edits or dropping a saved preference", async () => {
  const models = Promise.withResolvers(), books = Promise.withResolvers(), save = Promise.withResolvers();
  const model = { provider: "fixture", modelId: "local", name: "Local" };
  const data = { revision: "a", models: [model], effectiveBrowserModel: model };
  const call = vi.fn(operation => {
    if (operation === "get_module_models") return models.promise;
    if (operation === "save_module_model") return save.promise;
    throw Error("Unexpected model call");
  });
  const fetch = vi.fn(() => books.promise);
  vi.stubGlobal("fetch", fetch);
  const { panel, host, fold, question, trigger, read } = await open({ call });
  await waitFor(() => expect(call).toHaveBeenCalledTimes(1));
  expect(fold.disabled).toBe(true);
  expect(question.disabled).toBe(false);
  expect(panel.getByRole("button", { name: "Close" }).disabled).toBe(false);
  panel.getByRole("button", { name: "Save to Notes" }).click();
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  const modelSelect = panel.getByRole("combobox", { name: "Browser model" });
  models.resolve({ ok: true, data });
  await waitFor(() => expect(modelSelect.disabled).toBe(false));
  expect(fold.disabled).toBe(true);
  books.resolve(Response.json({ snapshot: { notebooks: [{ id: "example", title: "Reading" }] } }));
  await waitFor(() => expect(fold.disabled).toBe(false));
  expect(panel.getByRole("option", { name: "Reading" })).toBeTruthy();
  const next = JSON.stringify([model.provider, model.modelId]);
  fireEvent.change(modelSelect, { target: { value: next } });
  expect(fold.disabled).toBe(true);
  fold.click();
  expect(host.hidden).toBe(false);
  save.resolve({ ok: true, data: { ...data, revision: "b", browser: model } });
  await waitFor(() => expect(fold.disabled).toBe(false));
  fold.click();
  expect(host.hidden).toBe(true);
  trigger.click();
  expect(modelSelect.value).toBe(next);
  expect(modelSelect.disabled).toBe(false);
  expect(call.mock.calls.map(([op]) => op)).toEqual(["get_module_models", "save_module_model"]);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(read).toHaveBeenCalledTimes(1);
});

it("keeps a pending draft visible after a background lookup fails", async () => {
  const lookup = Promise.withResolvers(), review = Promise.withResolvers();
  const call = vi.fn(() => lookup.promise);
  const { panel, fold, read, host, trigger } = await open({ call });
  await waitFor(() => expect(call).toHaveBeenCalledTimes(1));
  read.mockReturnValueOnce(review.promise);
  panel.getByRole("button", { name: "Prepare chat draft" }).click();
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  lookup.resolve({ ok: false, error: "module_model_unavailable" });
  await waitFor(() => expect(host.textContent).not.toContain("Loading models…"));
  expect(fold.disabled).toBe(true);
  panel.getByRole("button", { name: "Cancel draft preparation" }).click();
  expect(fold.disabled).toBe(false);
  fold.click();
  expect(host.hidden).toBe(true);
  trigger.click();
  expect(panel.getByRole("button", { name: "Load Pi models" }).disabled).toBe(false);
  expect(call).toHaveBeenCalledTimes(1);
  review.resolve(capture);
});

it("keeps cancellation available while the reviewed draft is being checked", async () => {
  const { fold, host, panel, read, handoff } = await open();
  let resolve;
  read.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  panel.getByRole("button", { name: "Prepare chat draft" }).click();
  await waitFor(() => expect(resolve).toBeTypeOf("function"));
  expect(fold.disabled).toBe(true);
  fold.click();
  expect(host.hidden).toBe(false);
  panel.getByRole("button", { name: "Cancel draft preparation" }).click();
  expect(fold.disabled).toBe(false);
  fold.click();
  resolve(capture);
  await app.finishWindowWrites();
  expect(host.hidden).toBe(true);
  expect(handoff).not.toHaveBeenCalled();
});
