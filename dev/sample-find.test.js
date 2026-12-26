import { afterEach, expect, it, vi } from "vitest";
import { createHost } from "./host.js";
import { memory } from "./library.js";
import { createSampleView } from "./sample-find.js";
import { sampleText, selectableSample } from "./samples.js";

const reading = "https://reading.example/";
afterEach(() => document.body.replaceChildren());

async function open(zh = false) {
  const report = vi.fn(), store = vi.fn(memory());
  const render = vi.fn((url, range) => {
    const text = sampleText(url, zh);
    document.body.replaceChildren(...(text ? [selectableSample(text, range, zh)] : []));
    if (text) return createSampleView(document.querySelector("textarea"));
  });
  const { invoke } = createHost(store, render, report, { zh });
  const send = (kind, data) => invoke("browser_control", { request: { kind, tab: "a", ...data } });
  await send("create", { tabId: "a", url: reading });
  await send("present");
  store.mockClear();
  const read = async () => (await invoke("browser_capture_page", { tab: "a", expectedUrl: reading })).page;
  return { report, store, render, send, read };
}

it.each([true, false])("selects the whole current sample synchronously without history or shell text (zh=%s)", async zh => {
  const { send, read, report, store, render } = await open(zh);
  const field = document.querySelector("textarea");
  document.querySelector("button").click();
  const partial = (await read()).selection;
  const full = sampleText(reading, zh);
  expect(partial.length).toBeLessThan(full.length);
  const address = document.createElement("input");
  address.value = "outside this sample";
  document.body.prepend(address);
  address.focus();
  await send("action", { action: "selectAll" });
  expect(document.activeElement).toBe(field);
  expect([field.selectionStart, field.selectionEnd]).toEqual([0, full.length]);
  expect(document.querySelector("output").textContent).toContain(String(full.length));
  expect((await read()).selection).toBe(full);
  expect(address.selectionStart).toBe(address.selectionEnd);
  document.querySelector("button").click();
  expect((await read()).selection).toBe("");
  expect(store).not.toHaveBeenCalled();
  expect(render).toHaveBeenCalledOnce();
  expect(report).not.toHaveBeenCalled();
});

it("keeps same-address selections local and rejects hidden and background targets", async () => {
  const { send, read } = await open();
  const select = () => send("action", { action: "selectAll" });
  await send("create", { tabId: "other", url: reading });
  await send("present", { tab: "other" });
  await expect(select()).rejects.toThrow(/sample page/);
  expect(document.querySelector("textarea").selectionEnd).toBe(0);
  await send("present");
  await select();
  await send("hide");
  await expect(select()).rejects.toThrow(/sample page/);
  await send("present", { tab: "other" });
  expect(document.querySelector("textarea").selectionEnd).toBe(0);
  await send("present");
  expect((await read()).selection).toBe(sampleText(reading, false));
  await send("action", { action: "reload" });
  expect((await read()).selection).toBe("");
});

it("does not select arbitrary, disconnected or missing content", async () => {
  const { send, read } = await open(true);
  const select = () => send("action", { action: "selectAll" });
  const field = document.querySelector("textarea");
  field.value = "unrelated text";
  await expect(select()).rejects.toThrow(/示例页/);
  field.value = sampleText(reading, true);
  field.remove();
  await expect(select()).rejects.toThrow(/示例页/);
  expect((await read()).selection).toBe("");
  for (const url of ["about:blank", "https://unknown.invalid/"]) {
    await send("navigate", { url });
    await expect(select()).rejects.toThrow(/示例页/);
  }
});

it("cycles matching words in either direction without re-rendering the page or saving a query", async () => {
  const { send, report, store, render } = await open();
  await send("findStart", { text: "AND" });
  expect(await send("findStatus")).toEqual({ count: 2, active: 1 });
  const field = document.querySelector("textarea");
  const layer = document.querySelector(".demo-sample-highlights");
  expect(layer.getAttribute("aria-hidden")).toBe("true");
  expect(layer.textContent).toBe(field.value);
  expect(layer.querySelectorAll("mark")).toHaveLength(2);
  for (const [backward, active] of [[true, 2], [false, 1], [false, 2], [false, 1]]) {
    await send("findStep", { backward });
    expect(await send("findStatus")).toEqual({ count: 2, active });
    expect(layer.querySelector(".current")).toBe(layer.querySelectorAll("mark")[active - 1]);
  }
  await send("findStart", { text: "AND", caseSensitive: true });
  expect(await send("findStatus")).toEqual({ count: 0, active: 0 });
  expect(layer.textContent).toBe("");
  await send("findStep", { backward: true });
  expect(await send("findStatus")).toEqual({ count: 0, active: 0 });
  expect(render).toHaveBeenCalledTimes(1);
  expect(store).not.toHaveBeenCalled();
  expect(report).not.toHaveBeenCalled();
});

it("finds only literal text within the current sample body", async () => {
  const { send } = await open();
  for (const [text, count] of [[".", 2], [".*", 0], ["", 0], ["Reading list", 1], ["reading.example", 0], ["Select first sentence", 0]]) {
    await send("findStart", { text });
    expect((await send("findStatus")).count).toBe(count);
  }
  await send("navigate", { url: "https://unknown.invalid/reading" });
  await send("findStart", { text: "reading" });
  expect((await send("findStatus")).count).toBe(0);
});

it("preserves a Chinese manual selection while finding a different term and clearing results", async () => {
  const { send, read } = await open(true);
  document.querySelector("button").click();
  const original = await read();
  expect(original.selection).toContain("18 篇指南");
  expect(original.selection).not.toContain("离线");
  await send("findStart", { text: "离线" });
  expect(await send("findStatus")).toEqual({ count: 1, active: 1 });
  expect(document.querySelector("mark").textContent).toBe("离线");
  expect(await read()).toEqual(original);
  await send("findStop");
  expect(await send("findStatus")).toEqual({ count: 0, active: 0 });
  expect(document.querySelector("mark")).toBeNull();
  await send("focusPage");
  expect(document.activeElement).toBe(document.querySelector("textarea"));
  expect(await read()).toEqual(original);
});

it("resets on document changes and ignores late commands from another tab", async () => {
  const { send } = await open();
  await send("findStart", { text: "and" });
  await send("present");
  expect((await send("findStatus")).count).toBe(2);
  expect(document.querySelectorAll("mark")).toHaveLength(2);
  await send("action", { action: "reload" });
  expect((await send("findStatus")).count).toBe(0);
  expect(document.querySelector("mark")).toBeNull();
  await send("findStart", { text: "and" });
  await send("create", { tabId: "b", url: reading });
  await send("present", { tab: "b" });
  await send("findStart", { tab: "b", text: "guides" });
  await send("findStart", { text: "and" });
  await send("findStep");
  await send("findStop");
  expect(await send("findStatus", { tab: "b" })).toEqual({ count: 1, active: 1 });
  await send("close", { tab: "b" });
  await send("present");
  expect((await send("findStatus")).count).toBe(0);
});

it("does not transfer a selection or matches to a new tab with the same URL", async () => {
  const { send, read } = await open(true);
  document.querySelector("button").click();
  const original = await read();
  await send("findStart", { text: "离线" });
  await send("create", { tabId: "b", url: reading });
  await send("present", { tab: "b" });
  expect(document.querySelector("mark")).toBeNull();
  expect(document.querySelector("textarea").selectionEnd).toBe(0);
  await send("findStart", { tab: "b", text: "了" });
  expect(document.querySelectorAll("mark")).toHaveLength(2);
  await send("present");
  expect(document.querySelector("mark")).toBeNull();
  expect(document.querySelector("textarea").selectionEnd).toBe(original.selection.length);
  expect(await read()).toEqual(original);
});
