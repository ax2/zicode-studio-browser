import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getByRole, queryByRole } from "@testing-library/dom";
import { withSessionRecovery } from "./session-recovery.js";
import { t } from "../public/native/studio-browser-sdk.js";

const prototype = HTMLDialogElement.prototype;
const original = ["showModal", "close"].map(name => [name, Object.getOwnPropertyDescriptor(prototype, name)]);
beforeEach(() => {
  Object.defineProperty(prototype, "showModal", { configurable: true, value() { this.open = true; } });
  Object.defineProperty(prototype, "close", { configurable: true, value() {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  } });
});
afterEach(() => {
  document.body.replaceChildren();
  for (const [key, descriptor] of original) {
    if (descriptor) Object.defineProperty(prototype, key, descriptor);
    else delete prototype[key];
  }
});

function setup(zh, error = "stale_session") {
  const bar = document.createElement("header");
  document.body.append(bar);
  const reload = vi.fn();
  const request = vi.fn().mockRejectedValue(Error(error));
  return { bar, reload, request, send: withSessionRecovery(request, { bar, zh, reload }) };
}

it.each([true, false])("requires a fresh confirmation to reload after stale tab writes (zh=%s)", async zh => {
  const { bar, reload, request, send } = setup(zh);
  const save = { kind: "save", expectedRevision: 3, tabs: [{ title: "Private draft fixture" }] };
  for (let attempt = 0; attempt < 2; attempt++) {
    const error = await send(save).catch(reason => reason);
    expect(error).toBeInstanceOf(Error);
    expect(error.cause.message).toBe("stale_session");
    expect(t(error.message, "zh-CN")).toBe("另一窗口已更新标签页，本次更改未保存。");
    expect(t(error.message, "en")).toBe("Tabs changed in another window. Changes not saved.");
  }
  expect(request.mock.calls).toEqual([[save], [save]]);
  expect(queryByRole(document.body, "dialog")).toBeNull();
  const trigger = getByRole(bar, "button");
  trigger.click();
  const dialog = getByRole(document.body, "dialog");
  expect(dialog.textContent).not.toContain("Private draft fixture");
  expect(dialog.textContent).toContain(zh ? "草稿" : "drafts");
  const cancel = getByRole(dialog, "button", { name: zh ? "保留当前页面" : "Keep current page" });
  expect(document.activeElement).toBe(cancel);
  const old = getByRole(dialog, "button", { name: zh ? "重新载入标签页" : "Reload saved tabs" });
  cancel.click();
  old.click();
  expect(reload).not.toHaveBeenCalled();
  expect(queryByRole(document.body, "dialog")).toBeNull();
  trigger.click();
  const apply = getByRole(document.body, "button", { name: zh ? "重新载入标签页" : "Reload saved tabs" });
  apply.click();
  apply.click();
  expect(reload).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledTimes(2);
});

it.each([["bookmarks", "stale_session"], ["save", "invalid_tab"], ["history", "stale_session"]])(
  "does not convert %s failures of type %s to session conflicts", async (kind, error) => {
    const { send, request, bar, reload } = setup(false, error);
    await expect(send({ kind })).rejects.toThrow(error);
    request.mockResolvedValueOnce({ revision: 5 });
    await expect(send({ kind })).resolves.toEqual({ revision: 5 });
    expect(bar.childElementCount).toBe(0);
    expect(reload).not.toHaveBeenCalled();
  },
);
