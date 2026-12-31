import { expect, it, vi } from "vitest";
import { createBrowserTabActivation } from "./browser-tab-activation.js";

const full = "This window can hold up to 256 tabs. Close some tabs and try again.";
const tab = id => ({ id, url: "about:blank" });
const page = { id: "new", url: "https://docs.example/new" };
const temporary = [
  { ...tab("popup"), popupOpener: "0" },
  { ...tab("pdf"), localPdf: true },
  { ...tab("document"), localDocument: true },
];

function setup(count, extra = []) {
  let items = Array.from({ length: count }, (_, n) => tab(String(n))).concat(extra);
  let active = "0";
  const events = [];
  const hooks = {
    getTabs: () => items,
    getActive: () => active,
    prepare: vi.fn(async item => { events.push(["prepare", item.id]); }),
    persist: vi.fn(async (next, id) => { events.push(["persist", next.length, id]); }),
    commit: vi.fn(async (next, id) => {
      items = next;
      active = id;
      events.push(["commit", next.length, id]);
    }),
    discard: vi.fn(async id => { events.push(["discard", id]); }),
  };
  return { ...createBrowserTabActivation(hooks), ...hooks, events };
}

it.each([
  ["blank", tab("new"), {}],
  ["linked page", page, { background: true }],
  ["reopened tab", page, { insert: (items, item) => [item, ...items] }],
])("rejects a %s before preparing its view when the saved window is full", async (_, candidate, options) => {
  const h = setup(256);
  const before = [...h.getTabs()];
  await expect(h.add(candidate, options)).rejects.toThrow(full);
  expect(h.events).toEqual([]);
  expect(h.getTabs()).toEqual(before);
  expect(h.getActive()).toBe("0");
});

it("permits selection, then admits a new page only once a slot is available", async () => {
  const h = setup(256);
  await h.select("10");
  expect(h.getActive()).toBe("10");
  h.events.length = 0;
  await expect(h.add(page)).rejects.toThrow(full);
  h.getTabs().pop();
  await h.add(page, { background: true });
  expect(h.getTabs()).toHaveLength(256);
  expect(h.getTabs().at(-1)).toBe(page);
  await expect(h.add(tab("another"))).rejects.toThrow(full);
  expect(h.events).toEqual([["prepare", "new"], ["persist", 256, "10"], ["commit", 256, "10"]]);
});

it("does not count popup, PDF or document views against the saved window", async () => {
  const h = setup(255, temporary);
  await h.add(page);
  expect(h.getTabs()).toHaveLength(259);
  await expect(h.add(tab("another"))).rejects.toThrow(full);
  expect(h.prepare).toHaveBeenCalledOnce();
  const next = setup(256);
  for (const transient of temporary) await next.add(transient);
  expect(next.getTabs().slice(-3)).toEqual(temporary);
});

it("ignores cancelled work before checking space in the current window", async () => {
  const h = setup(256);
  await h.add(page, { current: () => false });
  expect(h.events).toEqual([]);
});

it("discards a prepared view once if the last slot is taken while it is being prepared", async () => {
  const h = setup(255);
  h.prepare.mockImplementationOnce(async () => { h.getTabs().push(tab("other")); });
  await expect(h.add(page)).rejects.toThrow(full);
  expect(h.events).toEqual([["discard", "new"]]);
  expect(h.getTabs().at(-1).id).toBe("other");
  expect(h.getActive()).toBe("0");
});

it("reports unrelated invalid writes as their original error", async () => {
  const h = setup(255);
  h.persist.mockRejectedValueOnce(Error("invalid_tab"));
  await expect(h.add(page)).rejects.toThrow("invalid_tab");
  expect(h.discard).toHaveBeenCalledWith("new");
  expect(h.commit).not.toHaveBeenCalled();
});
