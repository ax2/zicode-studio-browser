import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { getLocale, setLocale } from "../public/native/studio-browser-sdk.js";
import { setupBrowserApp } from "../public/native/browser/browser-app.js";
import { createHost } from "./host.js";
import { memory } from "./library.js";
import { offlineDrafts, sampleText, selectableSample } from "./samples.js";

const dialog = HTMLDialogElement.prototype;
const methods = ["showModal", "close"].map(key => [key, Object.getOwnPropertyDescriptor(dialog, key)]);
const locale = getLocale();
const docs = "https://docs.example/", reading = "https://reading.example/";
let app, network, report, render;
beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ x: 0, y: 0, width: 900, height: 580 });
  Object.defineProperty(dialog, "showModal", { configurable: true, value() { this.open = true; } });
  Object.defineProperty(dialog, "close", { configurable: true, value() {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  } });
  network = vi.spyOn(globalThis, "fetch").mockRejectedValue(Error("unexpected fetch"));
  report = vi.fn();
  render = vi.fn();
});
afterEach(async () => {
  for (const open of document.querySelectorAll("dialog[open]")) open.close();
  await app?.canDeactivate();
  document.body.replaceChildren();
  for (const [key, original] of methods) {
    if (original) Object.defineProperty(dialog, key, original);
    else delete dialog[key];
  }
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setLocale(locale);
});

async function start(zh, library = memory()) {
  setLocale(zh ? "zh-CN" : "en");
  const sample = document.createElement("article");
  const host = document.createElement("main");
  render.mockImplementation((url, range) => {
    if (!url) return sample.remove();
    const text = sampleText(url, zh);
    sample.replaceChildren(...(text ? [selectableSample(text, range, zh)] : []));
    host.querySelector(".browser-viewport").append(sample);
  });
  const onZoom = zoom => { sample.style.zoom = String(zoom); };
  app = setupBrowserApp({ ...createHost(library, render, report, { zh, onZoom }), ...offlineDrafts(zh) });
  document.body.append(host);
  app.renderContent(host);
  await app.openSource(docs, () => true);
  await waitFor(() => expect(render.mock.lastCall?.[0]).toBe(docs));
  return within(host);
}

it("preserves the presented page and selection while reordering tabs or changing settings", async () => {
  const page = await start(false);
  const field = page.getByRole("textbox", { name: "Sample text" });
  page.getByRole("button", { name: "Select first sentence" }).click();
  const end = field.selectionEnd;
  expect(end).toBeGreaterThan(0);
  const tab = page.getByRole("tab", { name: "docs.example" });
  fireEvent.keyDown(tab, { key: "ArrowLeft", altKey: true, shiftKey: true });
  await app.finishWindowWrites();
  expect(page.getAllByRole("tab")[0].textContent).toBe("docs.example");
  expect(field.isConnected).toBe(true);
  expect(field.selectionEnd).toBe(end);
  fireEvent.keyDown(document, { key: "=", ctrlKey: true });
  await app.finishWindowWrites();
  expect(field.isConnected).toBe(true);
  expect(field.selectionEnd).toBe(end);
  await app.openSource(reading, () => true);
  expect(field.isConnected).toBe(false);
  expect(page.getByRole("textbox", { name: "Sample text" }).value).toBe(sampleText(reading, false));
  await app.canDeactivate();
  expect(document.querySelector(".browser-viewport article")).toBeNull();
  expect(network).not.toHaveBeenCalled();
});

it("applies shortcuts to the active sample only and restores its scale if saving fails", async () => {
  const store = memory();
  let failSave = false;
  const page = await start(false, async request => {
    if (failSave && request.kind === "save") throw Error("Could not store test zoom");
    return store(request);
  });
  const field = page.getByRole("textbox", { name: "Sample text" });
  const zoom = () => page.getByRole("article").style.zoom;
  const press = async key => {
    fireEvent.keyDown(document, { key, ctrlKey: true });
    await app.finishWindowWrites();
  };
  expect(zoom()).toBe("1");
  await press("=");
  await press("+");
  expect(zoom()).toBe("1.25");
  expect(field.isConnected).toBe(true);
  failSave = true;
  await expect(press("-")).rejects.toThrow("Could not store test zoom");
  expect(zoom()).toBe("1.25");
  expect(page.getByText("Could not store test zoom")).toBeTruthy();
  failSave = false;
  await app.openSource(reading, () => true);
  expect(zoom()).toBe("1");
  await press("-");
  expect(zoom()).toBe("0.9");
  page.getByRole("tab", { name: "docs.example" }).click();
  await app.finishWindowWrites();
  expect(zoom()).toBe("1.25");
  await press("0");
  expect(zoom()).toBe("1");
  expect((await store({ kind: "state" })).session.tabs.map(tab => tab.zoom)).toEqual([1, 1, 0.9]);
  expect(network).not.toHaveBeenCalled();
});

it("invalidates a reviewed comparison if a background source closes while the assistant is collapsed", async () => {
  const page = await start(false);
  await app.openSource(reading, () => true);
  page.getByRole("button", { name: "Read page" }).click();
  (await page.findByRole("button", { name: "Compare open tabs" })).click();
  const group = page.getByRole("group", { name: "Compare open tabs" });
  const panel = within(group);
  panel.getByRole("checkbox", { name: /docs\.example/ }).click();
  panel.getByRole("button", { name: "Read selected tabs" }).click();
  const prepare = panel.getByRole("button", { name: "Prepare comparison draft" });
  await waitFor(() => expect(prepare.disabled).toBe(false));
  const reviewed = group.querySelectorAll("details");
  expect(reviewed).toHaveLength(2);
  reviewed[1].open = true;
  reviewed[1].querySelector("summary").focus();
  const fold = page.getByRole("button", { name: "Collapse assistant" });
  const expand = () => page.getByRole("button", { name: "Expand browser assistant" }).click();
  fold.click();
  prepare.click();
  expand();
  expect(prepare.disabled).toBe(false);
  expect(reviewed[1].open).toBe(true);
  expect(document.activeElement).toBe(reviewed[1].querySelector("summary"));
  fold.click();
  page.getByRole("tab", { name: "docs.example" }).parentElement.querySelector(".browser-tab-close").click();
  await app.finishWindowWrites();
  expand();
  expect(prepare.disabled).toBe(true);
  expect(reviewed[1].isConnected).toBe(false);
  expect(group.textContent).toContain("A selected tab changed");
  expect(page.getByRole("complementary").contains(document.activeElement)).toBe(true);
  expect(document.querySelector("dialog[open]")).toBeNull();
  expect(network).not.toHaveBeenCalled();
});

it("compares two local samples in the real sidebar, then clears the read-only draft", async () => {
  const page = await start(false);
  await app.openSource(reading, () => true);
  const trigger = page.getByRole("button", { name: "Read page" });
  trigger.click();
  (await page.findByRole("button", { name: "Compare open tabs" })).click();
  const panel = within(page.getByRole("group", { name: "Compare open tabs" }));
  panel.getByRole("checkbox", { name: /docs\.example/ }).click();
  panel.getByRole("button", { name: "Read selected tabs" }).click();
  const prepare = panel.getByRole("button", { name: "Prepare comparison draft" });
  await waitFor(() => expect(prepare.disabled).toBe(false));
  expect(document.querySelector("dialog[open]")).toBeNull();
  prepare.click();
  const preview = await within(document.body).findByRole("dialog", { name: "Offline draft preview" });
  const draft = within(preview).getByRole("textbox", { name: "Draft content" });
  expect(draft.readOnly).toBe(true);
  const data = JSON.parse(draft.value.slice(draft.value.indexOf("{")));
  expect(data.sources).toMatchObject([
    { citation: "[1]", url: reading, text: expect.stringContaining("18 guides") },
    { citation: "[2]", url: docs, text: expect.stringContaining("12 guides") },
  ]);
  expect(data.sources[0].documentRevision).not.toBe(data.sources[1].documentRevision);
  expect(draft.selectionStart).toBe(0);
  await waitFor(() => expect(trigger.getAttribute("aria-expanded")).toBe("false"));
  within(preview).getByRole("button", { name: "Close" }).click();
  expect(preview.isConnected).toBe(false);
  expect(draft.value).toBe("");
  expect(document.activeElement).toBe(trigger);
  trigger.click();
  (await page.findByRole("button", { name: "Save to Notes" })).click();
  const clip = within(page.getByRole("group", { name: "Save to Notes" }));
  await waitFor(() => expect(clip.getByRole("status").textContent).toMatch(/destination changed/));
  expect(clip.getByRole("button", { name: "Save page to notebook" }).disabled).toBe(true);
  expect(network).not.toHaveBeenCalled();
  expect(report).not.toHaveBeenCalled();
});

it("keeps a question example editable until the selected passage is explicitly previewed", async () => {
  const page = await start(false);
  page.getByRole("button", { name: "Select first sentence" }).click();
  page.getByRole("button", { name: "Read page" }).click();
  const scope = await page.findByRole("checkbox", { name: "Use only selected text for AI and Chat drafts" });
  scope.click();
  const input = page.getByRole("textbox", { name: "Question about this page" });
  page.getByRole("button", { name: "Extract facts" }).click();
  expect(document.activeElement).toBe(input);
  expect(document.querySelector("dialog[open]")).toBeNull();
  expect(input.value).toContain("units");
  const edited = `${input.value} Include the guide count.`;
  fireEvent.input(input, { target: { value: edited } });
  page.getByRole("button", { name: "Prepare chat draft" }).click();
  const draft = await within(document.body).findByRole("textbox", { name: "Draft content" });
  expect(draft.value).toContain(edited);
  const source = JSON.parse(draft.value.slice(draft.value.indexOf("{")));
  expect(source).toMatchObject({ selectionOnly: true, url: docs, selection: expect.stringContaining("12 guides") });
  expect(source).not.toHaveProperty("text");
  expect(draft.value).not.toContain("All examples run offline.");
  expect(network).not.toHaveBeenCalled();
  expect(report).not.toHaveBeenCalled();
});

it("reviews selected excerpts from two samples without including either page body", async () => {
  const page = await start(false);
  const body = within(document.body);
  const field = () => body.getByRole("textbox", { name: "Sample text" });
  expect(field().readOnly).toBe(true);
  const startAt = field().value.indexOf("12 guides");
  field().setSelectionRange(startAt, startAt + 9);
  field().dispatchEvent(new Event("select"));
  await app.openSource(reading, () => true);
  await waitFor(() => expect(field().value).toContain("18 guides"));
  body.getByRole("button", { name: "Select first sentence" }).click();
  const first = field().value.slice(0, field().value.indexOf(".") + 1);
  expect(field().selectionEnd).toBe(first.length);
  page.getByRole("button", { name: "Read page" }).click();
  (await page.findByRole("checkbox", { name: "Use only selected text for AI and Chat drafts" })).click();
  page.getByRole("button", { name: "Compare open tabs" }).click();
  const panel = within(page.getByRole("group", { name: "Compare open tabs" }));
  panel.getByRole("checkbox", { name: /docs\.example/ }).click();
  panel.getByRole("button", { name: "Read selected tabs" }).click();
  await waitFor(() => expect(panel.getByRole("button", { name: "Prepare comparison draft" }).disabled).toBe(false));
  for (const details of document.querySelectorAll(".browser-compare-preview details")) details.open = true;
  panel.getByRole("checkbox", { name: /Use only selected text · .*docs\.example/ }).click();
  panel.getByRole("button", { name: "Prepare comparison draft" }).click();
  const draft = await body.findByRole("textbox", { name: "Draft content" });
  const { sources } = JSON.parse(draft.value.slice(draft.value.indexOf("{")));
  expect(sources.map(row => row.selection)).toEqual([first, "12 guides"]);
  for (const row of sources) {
    expect(row.selectionOnly).toBe(true);
    expect(row).not.toHaveProperty("text");
  }
  expect(draft.value).not.toContain("All examples run offline.");
  expect(network).not.toHaveBeenCalled();
});

it("clears a selected sentence and ignores events from a detached sample", () => {
  const range = { start: 0, end: 0 };
  const element = selectableSample(sampleText(docs, true), range, true);
  document.body.append(element);
  const page = within(element);
  const field = page.getByRole("textbox", { name: "示例正文" });
  page.getByRole("button", { name: "选取首句" }).click();
  expect(field.value.slice(range.start, range.end)).toBe("开发手册初稿收录了 12 篇指南，涵盖安装、配置与调试。");
  page.getByRole("button", { name: "清除选区" }).click();
  expect(range.start).toBe(range.end);
  element.remove();
  field.setSelectionRange(0, 4);
  field.dispatchEvent(new Event("select"));
  expect(range.start).toBe(range.end);
});

it("opens another local sample from reading mode and previews its Chinese summary request", async () => {
  const page = await start(true);
  const menu = document.querySelector(".browser-options");
  menu.open = true;
  await waitFor(() => expect(menu.querySelector(".browser-page-controls").disabled).toBe(false));
  within(menu).getByRole("button", { name: "阅读模式" }).click();
  const reader = await within(document.body).findByRole("dialog", { name: "阅读模式" });
  expect(reader.textContent).toContain("12 篇指南");
  within(reader).getByRole("button", { name: "阅读清单" }).click();
  await waitFor(() => expect(render.mock.lastCall?.[0]).toBe(reading));
  page.getByRole("button", { name: "读取网页" }).click();
  (await page.findByRole("button", { name: "准备总结草稿" })).click();
  const draft = await within(document.body).findByRole("textbox", { name: "草稿内容" });
  expect(draft.value).toContain("18 篇指南");
  expect(draft.value).not.toContain(docs);
  expect(network).not.toHaveBeenCalled();
  expect(report).not.toHaveBeenCalled();
});
