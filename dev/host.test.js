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
    expect(render).toHaveBeenLastCalledWith("https://studio.example/");
    await control({ kind: "action", tab, action: "back" });
    expect(render).toHaveBeenLastCalledWith("about:blank");
    await control({ kind: "action", tab, action: "forward" });
    expect(render).toHaveBeenLastCalledWith("https://studio.example/");
    await expect(control({ kind: "navigate", tab, url: "file:///secret" })).rejects.toThrow();
    await expect(invoke("browser_window_command")).rejects.toThrow("Desktop only");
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
