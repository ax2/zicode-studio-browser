import { expect, it, vi } from "vitest";
import { memory } from "./library.js";
import { withSessionRecovery } from "./session-recovery.js";
import { createSessionTransfer } from "./session-transfer.js";
import { t } from "../public/native/studio-browser-sdk.js";

function file(count = 1, url = "https://docs.example/guide?skip=flag#top") {
  const data = new TextEncoder().encode(JSON.stringify({ version: 1, tabs: Array(count).fill({ url }) }));
  return { name: "tabs.json", size: data.length, arrayBuffer: async () => data.buffer };
}

const apply = review => ({ kind: "apply", reviewId: review.reviewId, confirmed: true });
const cancel = review => ({ kind: "cancel", reviewId: review.reviewId });

async function setup() {
  const store = memory();
  const tabs = ["left", "right", "closed"].map(id => ({ id, url: `https://docs.example/${id}` }));
  await store({ kind: "save", expectedRevision: 0, tabs, activeTab: "right" });
  await store({ kind: "save", expectedRevision: 1, tabs: tabs.slice(0, 2), activeTab: "right" });
  const read = () => store({ kind: "state" });
  const before = await read();
  const window = { profileId: before.profileId, revision: before.session.revision };
  const choose = vi.fn(async () => file());
  const library = vi.fn(store);
  const now = vi.fn(() => 10);
  const transfer = createSessionTransfer(library, { choose, now });
  const preview = () => transfer({ kind: "preview" }, window);
  return { library, store, read, before, window, choose, now, transfer, preview };
}

it("requires explicit confirmation, then appends the reviewed copy exactly once", async () => {
  const { preview, before, transfer, read } = await setup();
  const review = await preview();
  const added = structuredClone(review.tabs[0]);
  expect(review).toMatchObject({ profile: "Sandbox", tabs: [{ url: "https://docs.example/guide" }] });
  expect(await read()).toEqual(before);
  review.tabs[0].url = "https://other.example/";
  await expect(transfer({ ...apply(review), confirmed: false })).rejects.toThrow();
  expect(await read()).toEqual(before);
  const [first, second] = await Promise.allSettled([transfer(apply(review)), transfer(apply(review))]);
  expect(first.status).toBe("fulfilled");
  expect(second.status).toBe("rejected");
  expect(first.value).toEqual({ ...before.session, revision: 3, tabs: [...before.session.tabs, added] });
  await expect(transfer(apply(review))).rejects.toThrow();
  expect((await read()).session).toEqual(first.value);
});

it("discards a cancelled, superseded, foreign or expired review without a write", async () => {
  const { preview, transfer, choose, before, read, now } = await setup();
  choose.mockResolvedValueOnce(null);
  expect(await preview()).toBeNull();
  const old = await preview();
  const review = await preview();
  await expect(transfer(apply(old))).rejects.toThrow();
  await expect((await setup()).transfer(apply(review))).rejects.toThrow();
  await transfer(cancel(review));
  await expect(transfer(apply(review))).rejects.toThrow();
  const expired = await preview();
  now.mockReturnValue(300010);
  await expect(transfer(apply(expired))).rejects.toThrow("expired");
  expect(await read()).toEqual(before);
});

it("does not let an older picker supersede a newer preview", async () => {
  const { preview, choose, transfer } = await setup();
  let finish;
  choose.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const old = preview();
  const current = await preview();
  finish(file(3));
  await expect(old).resolves.toBeNull();
  await expect(transfer(apply(current))).resolves.toMatchObject({ revision: 3 });
});

it("checks the original window both at preview and confirmation, with an atomic revision check on save", async () => {
  const { preview, transfer, read, before, store, library } = await setup();
  const review = await preview();
  await store({ kind: "save", expectedRevision: 2, tabs: before.session.tabs, activeTab: "left" });
  const newer = await read();
  await expect(transfer(apply(review))).rejects.toThrow("Reload");
  await expect(preview()).rejects.toThrow("Reload");
  expect(await read()).toEqual(newer);
  expect(library.mock.calls.some(([r]) => r.kind === "save")).toBe(false);
});

it.each([true, false])("reports an intervening save through the workspace recovery layer (zh=%s)", async zh => {
  const { before, window, choose, read, store } = await setup();
  const bar = document.createElement("header");
  const reload = vi.fn();
  const writes = [];
  const guarded = withSessionRecovery(async change => {
    if (change.kind === "save") {
      writes.push(change);
      await store({ kind: "save", expectedRevision: window.revision, tabs: before.session.tabs, activeTab: "left" });
    }
    return store(change);
  }, { bar, zh, reload });
  const transfer = createSessionTransfer(guarded, { choose });
  const review = await transfer({ kind: "preview" }, window);
  const failed = await transfer(apply(review)).catch(error => error);
  expect(failed).toBeInstanceOf(Error);
  expect(t(failed.message, zh ? "zh-CN" : "en")).toMatch(zh ? /重新载入当前窗口/ : /Reload this window/);
  expect(bar.querySelector(".demo-session-conflict").textContent).toBe(zh ? "查看标签页冲突" : "Review tab conflict");
  await expect(transfer(apply(review))).rejects.toThrow("expired");
  expect(writes).toHaveLength(1);
  expect(reload).not.toHaveBeenCalled();
  expect((await read()).session).toEqual({ ...before.session, revision: window.revision + 1, activeTab: "left" });
});

it("keeps ordinary storage failures separate from tab conflicts and consumes the preview", async () => {
  const { window, choose, library, store, read, before } = await setup();
  const bar = document.createElement("header");
  const transfer = createSessionTransfer(withSessionRecovery(library, { bar, reload: vi.fn() }), { choose });
  const review = await transfer({ kind: "preview" }, window);
  library.mockImplementationOnce(store).mockRejectedValueOnce(Error("Storage unavailable"));
  await expect(transfer(apply(review))).rejects.toThrow("Cannot add tabs. Review the session file again.");
  await expect(transfer(apply(review))).rejects.toThrow("expired");
  expect(bar.childElementCount).toBe(0);
  expect(await read()).toEqual(before);
});

it("prevents partial writes for unsupported, over-capacity or failed imports", async () => {
  const { preview, transfer, choose, read, before, library, store } = await setup();
  choose.mockResolvedValueOnce(file(2, "about:blank"));
  const empty = await preview();
  expect(empty).toMatchObject({ tabs: [], skipped: 2 });
  await expect(transfer(apply(empty))).rejects.toThrow();
  choose.mockResolvedValueOnce(file(255));
  const full = await preview();
  await expect(transfer(apply(full))).rejects.toThrow("256");
  expect(await read()).toEqual(before);
  for (const [message, expected] of [["stale_session", "Reload"], ["example path", "Cannot add"]]) {
    const review = await preview();
    library.mockImplementationOnce(store).mockRejectedValueOnce(Error(message));
    await expect(transfer(apply(review))).rejects.toThrow(expected);
    expect(await read()).toEqual(before);
  }
});

it("binds a review to an ordinary profile", async () => {
  const { preview, transfer, read, before, library } = await setup();
  library.mockResolvedValueOnce({ ...before, private: true });
  await expect(preview()).rejects.toThrow("regular window");
  const review = await preview();
  library.mockResolvedValueOnce({ ...before, profileId: "other" });
  await expect(transfer(apply(review))).rejects.toThrow("Reload");
  expect(await read()).toEqual(before);
});

it("aborts confirmation when the review is cancelled while checking the current state", async () => {
  const { preview, transfer, before, read, library } = await setup();
  const review = await preview();
  let resolve;
  library.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  const saving = transfer(apply(review));
  await transfer(cancel(review));
  resolve(before);
  await expect(saving).rejects.toThrow("expired");
  expect(await read()).toEqual(before);
});
