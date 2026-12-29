import { expect, it, vi } from "vitest";
import { withSessionRecovery } from "./session-recovery.js";

const state = revision => ({ profileId: "sandbox", session: { revision } });
const read = { kind: "state" };
const save = { kind: "save", expectedRevision: 1 };

function workspace(zh = false) {
  const bar = document.createElement("header");
  const reload = vi.fn();
  const request = vi.fn().mockResolvedValueOnce(state(1));
  const send = withSessionRecovery(request, { bar, zh, reload });
  return { bar, request, reload, send };
}

it.each([false, true])("offers a single review when an exchange reads a newer session (zh=%s)", async zh => {
  const { bar, reload, send, request } = workspace(zh);
  const newer = state(3);
  request.mockResolvedValue(newer);
  await send(read);
  expect(bar.childElementCount).toBe(0);
  await expect(send(read)).resolves.toBe(newer);
  await send(read);
  expect(bar.childElementCount).toBe(1);
  expect(bar.textContent).toBe(zh ? "查看标签页冲突" : "Review tab conflict");
  request.mockRejectedValueOnce(Error("stale_session"));
  await expect(send(save)).rejects.toThrow("Tabs changed in another window");
  expect(bar.childElementCount).toBe(1);
  expect(request).toHaveBeenCalledTimes(4);
  expect(reload).not.toHaveBeenCalled();
});

it("ignores private, unrelated and unchanged reads and late responses from before a save", async () => {
  const { bar, request, send } = workspace();
  await send(read);
  const pending = Promise.withResolvers();
  request.mockReturnValueOnce(pending.promise).mockResolvedValueOnce({ revision: 2 });
  const late = send(read);
  await send(save);
  pending.resolve(state(1));
  await late;
  for (const value of [state(2), { ...state(4), private: true }, { ...state(5), profileId: "other" }]) {
    request.mockResolvedValueOnce(value);
    await send(read);
  }
  request.mockResolvedValueOnce(state(8)).mockRejectedValueOnce(Error("invalid_file"));
  await send({ kind: "bookmarks" });
  await expect(send(read)).rejects.toThrow("invalid_file");
  expect(bar.childElementCount).toBe(0);
});

it.each([2, 3])("waits for the pending save before comparing a read of revision %i", async revision => {
  const { bar, request, send } = workspace();
  await send(read);
  const pending = Promise.withResolvers();
  request.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(state(revision));
  const writing = send(save);
  await send(read);
  expect(bar.childElementCount).toBe(0);
  pending.resolve({ revision: 2 });
  await writing;
  expect(bar.childElementCount).toBe(revision === 2 ? 0 : 1);
});
