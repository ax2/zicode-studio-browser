import { expect, it } from "vitest";
import { memory } from "./library.js";

const left = { id: "left", url: "https://docs.example/", title: "Docs", zoom: 1, muted: false };
const right = {
  id: "right", url: "https://reading.example/", title: "Reading", group: { id: "g", name: "Notes" },
};
const save = (expectedRevision, tabs, activeTab = tabs[0]?.id ?? null) => ({
  kind: "save", expectedRevision, tabs, activeTab,
});

it("establishes an empty session once, then skips identical valid saves", async () => {
  const store = memory();
  const initial = await store(save(0, []));
  expect(initial.revision).toBe(1);
  await expect(store(save(1, []))).resolves.toEqual(initial);
  await expect(store(save(0, []))).rejects.toThrow("stale_session");
});

it("does not invalidate a second window for reordered object keys or lose closed history", async () => {
  const store = memory();
  await store(save(0, [left, right], right.id));
  const closed = await store(save(1, [right]));
  const same = { group: { name: "Notes", id: "g" }, title: "Reading", url: right.url, id: right.id };
  const duplicate = await store(save(2, [same]));
  expect(duplicate).toEqual(closed);
  expect(duplicate.closedTabs).toEqual([{ tab: left, index: 0 }]);
  duplicate.tabs[0].group.name = "Unsaved title";
  duplicate.closedTabs.length = 0;
  expect((await store({ kind: "state" })).session).toEqual(closed);
  expect((await store(save(2, [left, right]))).revision).toBe(3);
  await expect(store(save(2, [left, right]))).rejects.toThrow("stale_session");
  await expect(store(save(3, [left, left]))).rejects.toThrow("invalid_tab");
});

it("persists changes to active tab, order, URL, title, settings, group identity and name", async () => {
  const store = memory();
  let rev = 0;
  async function change(tabs, active) {
    const saved = await store(save(rev, tabs, active));
    rev++;
    expect(saved).toEqual({ revision: rev, tabs, activeTab: active, closedTabs: [] });
    expect(await store(save(rev, structuredClone(tabs), active))).toEqual(saved);
  }
  await change([left, right], left.id);
  await change([left, right], right.id);
  await change([right, left], right.id);
  let current = right;
  for (const update of [
    { url: "https://reading.example/?second" }, { title: "Next" }, { zoom: 1.25 }, { muted: true },
    { group: { id: "other", name: "Notes" } }, { group: { id: "other", name: "Work" } },
    { group: null }, { pinned: true },
  ]) {
    current = { ...current, ...update };
    await change([current, left], right.id);
  }
});

it("rejects a 257th saved tab without changing the session or its closed history", async () => {
  const store = memory();
  const tabs = Array.from({ length: 256 }, (_, i) => ({ ...left, id: String(i) }));
  const previous = await store(save(0, [right]));
  const full = await store(save(previous.revision, tabs));
  expect(full.closedTabs).toEqual([{ tab: right, index: 0 }]);
  await expect(store(save(previous.revision, [...tabs, right]))).rejects.toThrow("stale_session");
  await expect(store(save(full.revision, [...tabs, right]))).rejects.toThrow("invalid_tab");
  expect((await store({ kind: "state" })).session).toEqual(full);
  const smaller = await store(save(full.revision, tabs.slice(1)));
  expect((await store(save(smaller.revision, [...smaller.tabs, right]))).tabs).toHaveLength(256);
});
