import { afterEach, expect, it, vi } from "vitest";
import { memory } from "./library.js";

afterEach(() => vi.useRealTimers());

function historyFixture() {
  const db = memory();
  const send = request => db({ kind: "history", request });
  const list = (query = "", extra) => send({ kind: "list", query, ...extra });
  const visit = (title = "Sample", site = "docs.example", path = "/guide") => db({ kind: "visit", title, url: `https://${site}${path}` });
  return { visit, send, list };
}

it("reports the latest surviving visit without reusing IDs after a clear", async () => {
  const { visit, send, list } = historyFixture();
  const first = await visit(), second = await visit();
  expect((await list("absent")).latestId).toBe(second);
  expect((await send({ kind: "remove", id: second })).latestId).toBe(first);
  expect(await send({ kind: "clear", throughId: first })).toEqual({ entries: [], latestId: 0, nextBefore: null });
  const newer = await visit();
  expect(newer).toBeGreaterThan(second);
  const page = await send({ kind: "clear", throughId: second });
  expect(page.entries.map(e => e.id)).toEqual([newer]);
  expect((await send({ kind: "remove", id: newer })).latestId).toBe(0);
});

it("searches each history field literally and matches the exact hostname", async () => {
  const { visit, list } = historyFixture();
  const match = await visit("Saved 100%_!");
  await visit("saved 100X", "other.docs.example");
  expect((await list("saved 100")).entries).toHaveLength(2);
  expect((await list("%_!")).entries.map(e => e.id)).toEqual([match]);
  expect((await list("100%_! https")).entries).toHaveLength(0);
  expect((await list("GUIDE", { filters: { host: "DOCS.EXAMPLE" } })).entries.map(e => e.id)).toEqual([match]);
});

it("finds readable paths while keeping raw escapes and query strings literal", async () => {
  const { visit, list } = historyFixture();
  const path = "/%e8%ae%be%E8%AE%A1/Guide%2F%25_!";
  const exact = await visit("Page", "docs.example", path);
  const mixed = await visit("Page", "docs.example", "/设%E8%AE%A1/Guide");
  const reversed = await visit("Page", "docs.example", "/%E8%AE%BE计/Guide");
  const raw = await visit("Page", "docs.example", "/设计/Guide");
  await visit("Page", "docs.example", `/?q=${path}`);
  await visit("Page", "docs.example", `/#${path}`);
  await visit("Page", "docs.example", "/%FF%E2%80%AE%C2%A0");
  const ids = async query => (await list(query)).entries.map(v => v.id);
  expect(await ids("设计/GUIDE")).toEqual([raw, reversed, mixed, exact]);
  expect(await ids("DOCS.example/设计/guide%2f%25_!")).toEqual([exact]);
  expect(await ids("设计/Guide/")).toEqual([]);
  expect(await ids("\u202e")).toEqual([]);
  expect(await ids("\u00a0")).toEqual([]);
  expect(await ids("%E8%AE%BE")).toHaveLength(4);
  expect((await list("设计")).entries.at(-1).url).toBe(`https://docs.example${path}`);
});

it("counts only readable path matches before choosing the next history cursor", async () => {
  const { visit, list } = historyFixture();
  const ids = [];
  for (let i = 0; i < 53; i++) {
    ids.unshift(await visit("Page", "docs.example", "/%E4%B8%AD"));
    await visit("Page", "docs.example", "/?q=%E4%B8%AD");
    await visit("Page", "other.example", "/%E4%B8%AD");
  }
  const filters = { host: "docs.example" };
  const first = await list("中", { filters });
  expect(first.entries.map(e => e.id)).toEqual(ids.slice(0, 50));
  expect(first.nextBefore).toBe(ids[49]);
  const last = await list("中", { before: first.nextBefore, filters });
  expect(last.entries.map(e => e.id)).toEqual(ids.slice(50));
  expect(last.nextBefore).toBeNull();
  expect(last.latestId).toBe(159);
});

it("removes only explicit visit IDs and keeps unselected, newer and unrelated visits", async () => {
  const { visit, send, list } = historyFixture();
  const first = await visit(), keep = await visit(), second = await visit();
  const other = await visit("Other", "other.example");
  const newer = await visit();
  const receipt = await send({ kind: "removeSelected", ids: [second, first] });
  expect(receipt.entries.map(e => e.id)).toEqual([newer, other, keep]);
  expect(receipt.latestId).toBe(newer);
  expect(await list()).toEqual(receipt);
});

it("rejects missing, stale, ambiguous and invalid selections without a partial delete", async () => {
  const { visit, send, list } = historyFixture();
  const first = await visit(), gone = await visit();
  await send({ kind: "remove", id: gone });
  const before = await list();
  for (const ids of [[], [first, gone], [first, first], [first, -1], [first, 0], [first, "2"], [first, 2.5], null]) {
    const message = ids?.includes(gone) ? "Selected visits changed" : "Invalid history selection";
    await expect(send({ kind: "removeSelected", ids })).rejects.toThrow(message);
    expect(await list()).toEqual(before);
  }
});

it("counts matches toward a page and applies inclusive local days before the lookahead", async () => {
  const { visit, list } = historyFixture();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 25, 23, 59));
  await visit("示例");
  vi.setSystemTime(new Date(2026, 11, 26, 0, 1));
  const ids = [];
  for (let i = 0; i < 53; i++) {
    ids.unshift(await visit("示例"));
    await visit("Other");
  }
  const filters = { from: "2026-12-26", to: "2026-12-26" };
  const first = await list("示例", { filters });
  expect(first.entries.map(e => e.id)).toEqual(ids.slice(0, 50));
  expect(first.nextBefore).toBe(ids[49]);
  const last = await list("示例", { filters, before: first.nextBefore });
  expect(last.entries.map(e => e.id)).toEqual(ids.slice(50));
  expect(last.nextBefore).toBeNull();
  expect(last.latestId).toBe(107);
});
