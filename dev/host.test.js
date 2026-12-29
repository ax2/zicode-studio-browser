import { expect, it, vi } from "vitest";
import { createHost } from "./host.js";
import { memory } from "./library.js";

it("keeps the simulated page and its forward history local to each tab", async () => {
  const network = vi.spyOn(globalThis, "fetch").mockRejectedValue(Error("unexpected fetch"));
  try {
    const render = vi.fn();
    const { invoke } = createHost(memory(), render, vi.fn());
    const control = request => invoke("browser_control", { request });
    const tab = "a";
    await control({ kind: "create", tabId: tab, url: "about:blank" });
    await control({ kind: "present", tab });
    await control({ kind: "navigate", tab, url: "https://studio.example/" });
    await control({ kind: "create", tabId: "b", url: "https://docs.example/" });
    expect(render.mock.lastCall[0]).toBe("https://studio.example/");
    await control({ kind: "action", tab, action: "back" });
    expect(render.mock.lastCall[0]).toBe("about:blank");
    await control({ kind: "action", tab, action: "forward" });
    expect(render.mock.lastCall[0]).toBe("https://studio.example/");
    await expect(control({ kind: "navigate", tab, url: "file:///secret" })).rejects.toThrow();
    await expect(invoke("browser_window_command")).rejects.toThrow("Desktop only");
    expect(network).not.toHaveBeenCalled();
  } finally { network.mockRestore(); }
});

it("only scales the displayed tab, including settings changed while hidden", async () => {
  const onZoom = vi.fn();
  const render = vi.fn();
  const { invoke } = createHost(memory(), render, vi.fn(), { onZoom });
  const control = request => invoke("browser_control", { request });
  for (const [tabId, zoom] of [["a", 1.5], ["b", 1]]) {
    await control({ kind: "create", tabId, zoom, url: "https://docs.example/" });
  }
  await control({ kind: "present", tab: "a" });
  expect(onZoom).toHaveBeenLastCalledWith(1.5);
  await control({ kind: "setZoom", tab: "b", zoom: 5 });
  expect(onZoom).toHaveBeenCalledTimes(1);
  await control({ kind: "setZoom", tab: "a", zoom: 0.25 });
  expect(onZoom).toHaveBeenLastCalledWith(0.25);
  expect(render).toHaveBeenCalledTimes(1);
  await control({ kind: "hide" });
  onZoom.mockClear();
  await control({ kind: "setZoom", tab: "a", zoom: 1.75 });
  expect(onZoom).not.toHaveBeenCalled();
  await control({ kind: "present", tab: "b" });
  await control({ kind: "present", tab: "a" });
  expect(onZoom.mock.calls).toEqual([[5], [1.75]]);
});

it("does not leak a previous scale through malformed restored settings or invalid updates", async () => {
  const onZoom = vi.fn();
  const { invoke } = createHost(memory(), vi.fn(), vi.fn(), { onZoom });
  const control = request => invoke("browser_control", { request });
  for (const zoom of [1.2, 6, "200%", -1, null]) {
    await control({ kind: "create", tabId: "tab", zoom, url: "about:blank", restore: true });
    await control({ kind: "present", tab: "tab" });
  }
  expect(onZoom.mock.calls).toEqual([[1.2], [1], [1], [1], [1]]);
  await expect(control({ kind: "setZoom", tab: "tab", zoom: Number.NaN })).rejects.toThrow("Invalid page zoom");
  expect((await control({ kind: "pageSettings", tab: "tab" })).zoom).toBe(1);
  expect(onZoom).toHaveBeenCalledTimes(5);
});

it("keeps sample selections per tab, never copies shell text and forgets the range on reload", async () => {
  const store = memory(), render = vi.fn();
  const { invoke } = createHost(store, render, vi.fn(), { zh: false });
  const control = request => invoke("browser_control", { request });
  const url = "https://reading.example/";
  const read = async tab => (await invoke("browser_capture_page", { tab, expectedUrl: url })).page;
  for (const tabId of ["a", "b"]) await control({ kind: "create", tabId, url });
  await control({ kind: "present", tab: "a" });
  const range = render.mock.lastCall[1];
  const text = (await read("a")).text;
  const start = text.indexOf("18 guides");
  Object.assign(range, { start, end: start + 9, text: "Unrelated shell text" });
  await control({ kind: "present", tab: "b" });
  expect((await read("a")).selection).toBe("18 guides");
  expect((await read("b")).selection).toBe("");
  expect(JSON.stringify(await store({ kind: "state" }))).not.toContain("18 guides");
  await control({ kind: "present", tab: "a" });
  expect(render.mock.lastCall[1]).toBe(range);
  await control({ kind: "action", action: "reload", tab: "a" });
  range.start = 0;
  expect((await read("a")).selection).toBe("");
  expect(render.mock.lastCall[1]).not.toBe(range);
});

it("reads only local samples and binds each capture to its own navigation", async () => {
  const network = vi.spyOn(globalThis, "fetch").mockRejectedValue(Error("unexpected fetch"));
  try {
    const { invoke, listen } = createHost(memory(), vi.fn(), vi.fn(), { zh: false });
    const revisions = new Map();
    await listen("zicode:browser-event", ({ payload }) => {
      if (payload.kind === "navigationFinished") revisions.set(payload.tab, payload.documentRevision);
    });
    const control = request => invoke("browser_control", { request });
    const read = (tab, expectedUrl) => invoke("browser_capture_page", { tab, expectedUrl });
    const docs = "https://docs.example/guide", reading = "https://reading.example/";
    await control({ kind: "create", tabId: "a", url: docs });
    await control({ kind: "create", tabId: "b", url: reading });
    await control({ kind: "present", tab: "b" });
    const first = await read("a", docs);
    expect(first).toMatchObject({ tab: "a", documentRevision: revisions.get("a"), page: { url: docs, selection: "" } });
    expect(Number.isFinite(Date.parse(first.capturedAt))).toBe(true);
    expect(first.page.text).toContain("12");
    expect(first.page.links.some(link => link.url === reading)).toBe(true);
    const other = await read("b", reading);
    expect(other.page.text).toContain("18");
    expect(other.documentRevision).toBe(revisions.get("b"));
    expect(other.documentRevision).not.toBe(first.documentRevision);
    const article = await invoke("browser_read_article", { tab: "a", expectedUrl: docs });
    expect(article.documentRevision).toBe(first.documentRevision);
    expect(article.page.blocks[0].text).toBe(first.page.text);
    await expect(read("a", reading)).rejects.toThrow();
    await control({ kind: "action", action: "reload", tab: "a" });
    expect((await read("a", docs)).documentRevision).not.toBe(first.documentRevision);
    expect((await read("b", reading)).documentRevision).toBe(other.documentRevision);
    await control({ kind: "close", tab: "a" });
    await expect(read("a", docs)).rejects.toThrow();
    for (const url of ["about:blank", "https://docs.example/guide?private=1", "https://unknown.invalid/"]) {
      await control({ kind: "navigate", tab: "b", url });
      await expect(read("b", url)).rejects.toThrow();
      await expect(invoke("browser_read_article", { tab: "b", expectedUrl: url })).rejects.toThrow();
    }
    expect(network).not.toHaveBeenCalled();
  } finally { network.mockRestore(); }
});

it("separates memory stores and preserves newer visits and edits", async () => {
  const db = memory();
  const save = {kind:"save",expectedRevision:0,tabs:[],activeTab:null};
  await db(save);
  await expect(db(save)).rejects.toThrow("stale_session");
  const change = {kind:"bookmarks",request:{...save,folders:[],bookmarks:[]}};
  await db(change);
  await expect(db(change)).rejects.toThrow("stale_bookmarks");
  const visit = {kind:"visit",url:"https://docs.example/",title:"示例"};
  await db(visit);
  await db(visit);
  const result = await db({kind:"history", request:{kind:"clear",throughId:1}});
  expect(result.entries.map(item=>item.id)).toEqual([2]);
  expect((await memory()({kind:"state"})).session.revision).toBe(0);
});

it("restores only the selected record and bounds independent closed histories", async () => {
  const store = memory();
  const { invoke } = createHost(store, vi.fn(), vi.fn());
  const tabs = Array.from({ length: 53 }, (_, index) => ({
    id: crypto.randomUUID(), title: "同名", url: "https://studio.example/" + index,
  }));
  const save = (expectedRevision, tabs) => invoke("browser_save_session", {
    expectedRevision, tabs, activeTab: tabs[0]?.id ?? null,
  });
  await expect(save(0, [tabs[0], tabs[0]])).rejects.toThrow("invalid_tab");
  await save(0, tabs);
  const closed = await save(1, []);
  expect(closed.closedTabs).toHaveLength(50);
  expect(closed.closedTabs[0]).toEqual({ tab: tabs[3], index: 3 });
  await expect(save(1, [tabs[3]])).rejects.toThrow("stale_session");
  const selected = await save(2, [tabs[4]]);
  expect(selected.closedTabs.map(row => row.tab.id)).toEqual(
    tabs.slice(3).filter(item => item !== tabs[4]).map(item => item.id),
  );
  const again = await save(3, []);
  expect(again.closedTabs.at(-1)).toEqual({ tab: tabs[4], index: 0 });
  expect((await memory()({ kind: "state" })).session.closedTabs).toEqual([]);
});
