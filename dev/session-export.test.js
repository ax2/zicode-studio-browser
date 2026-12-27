import { afterEach, expect, it, vi } from "vitest";
import { createHost } from "./host.js";
import { memory } from "./library.js";

const group = { id: "ecd463e2-3923-44bb-b706-9042e94109ef", name: "资料" };
const pages = [
  { id: "a", url: "https://DOCS.example:443/a?opt=1#intro", title: "internal", group, zoom: 2 },
  { id: "b", url: "https://docs.example/b", group, pinned: true },
  { id: "c", url: "https://user@docs.example/hidden" },
  { id: "d", url: "about:blank" },
  { id: "e", url: "https://studio-local-pdf.invalid/test" },
  { id: "f", url: "https://reading.example/list?opt=2#second", muted: true },
];

async function fixture(tabs = pages) {
  const store = memory();
  const { invoke } = createHost(store, vi.fn(), vi.fn());
  await store({ kind: "save", expectedRevision: 0, tabs, activeTab: tabs[0].id });
  const send = (ids, extra = {}) => invoke("browser_control", {
    request: { kind: "sessionTransfer", request: { kind: "export", profile: "sandbox", revision: 1, ids, ...extra } },
  });
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  const create = vi.fn(() => "blob:test");
  const revoke = vi.fn();
  class FileURL extends URL {}
  FileURL.createObjectURL = create;
  FileURL.revokeObjectURL = revoke;
  vi.stubGlobal("URL", FileURL);
  return { store, send, click, create, revoke };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("requests a single v1 download with only selected web URLs and group data in window order", async () => {
  const { store, send, click, create, revoke } = await fixture();
  const before = await store({ kind: "state" });
  vi.useFakeTimers();
  const receipt = await send(["f", "d", "c", "e", "a"]);
  expect(receipt).toMatchObject({ saved: 2, skipped: 3, downloadStarted: true });
  expect(click).toHaveBeenCalledOnce();
  expect(click.mock.instances[0].download).toBe("browser-session.json");
  expect(create).toHaveBeenCalledOnce();
  const blob = create.mock.calls[0][0];
  expect(blob.type).toContain("application/json");
  expect(revoke).not.toHaveBeenCalled();
  vi.runOnlyPendingTimers();
  expect(revoke).toHaveBeenCalledWith("blob:test");
  vi.useRealTimers();
  const file = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(JSON.parse(reader.result));
    reader.onerror = reject;
    reader.readAsText(blob);
  });
  expect(file).toEqual({ version: 1, tabs: [
    { url: "https://docs.example/a", group: group.name, group_id: group.id },
    { url: "https://reading.example/list", group: null, group_id: null },
  ] });
  expect(await store({ kind: "state" })).toEqual(before);
});

it("rejects stale or empty selections before creating a download", async () => {
  const { store, send, click, create } = await fixture();
  await expect(send([], {})).rejects.toThrow();
  await expect(send(["d", "e"])).rejects.toThrow("No supported web addresses");
  await expect(send(["a", "missing"])).rejects.toThrow("window changed");
  await expect(send(["a", "a"])).rejects.toThrow("window changed");
  await expect(send(["a"], { profile: "other" })).rejects.toThrow("window changed");
  await store({ kind: "save", expectedRevision: 1, tabs: pages, activeTab: "b" });
  await expect(send(["a"])).rejects.toThrow("window changed");
  expect(create).not.toHaveBeenCalled();
  expect(click).not.toHaveBeenCalled();
});

it("refuses an oversized archive before creating an object URL", async () => {
  const tabs = Array.from({ length: 80 }, (_, n) => ({ id: String(n), url: `https://docs.example/${"x".repeat(14500)}` }));
  const { send, create } = await fixture(tabs);
  await expect(send(tabs.map(tab => tab.id))).rejects.toThrow("Session file is too large");
  expect(create).not.toHaveBeenCalled();
});

it("releases the local file immediately when a download cannot be requested", async () => {
  const { send, click, revoke } = await fixture();
  click.mockImplementation(() => { throw Error("blocked"); });
  await expect(send(["a"])).rejects.toThrow("Cannot save session file");
  expect(revoke).toHaveBeenCalledWith("blob:test");
});
