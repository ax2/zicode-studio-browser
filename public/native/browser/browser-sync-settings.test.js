import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { getLocale, setLocale, t } from "../../i18n.js";
import { showBrowserProfileSync } from "./browser-profile-sync.js";

const original = getLocale();
const search = { field: "searchEngine", value: "bing" };
const tabs = { field: "verticalTabs", value: false };
const agent = { field: "userAgent", value: "Example/1.0" };
const received = change => ({ ...change, current: null });
const prototype = HTMLDialogElement.prototype;
const descriptors = Object.getOwnPropertyDescriptors(prototype);
let dialog;

beforeEach(() => {
  setLocale("en");
  Object.defineProperty(prototype, "showModal", { configurable: true, value() { this.open = true; } });
  Object.defineProperty(prototype, "close", { configurable: true, value() {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  } });
});

afterEach(() => {
  dialog?.close();
  document.body.replaceChildren();
  for (const method of ["showModal", "close"]) {
    if (descriptors[method]) Object.defineProperty(prototype, method, descriptors[method]);
    else delete prototype[method];
  }
  setLocale(original);
});

async function open(previews, { cancel = () => {}, count = 1 } = {}) {
  const calls = [];
  const request = async message => {
    calls.push(message);
    if (message.kind === "state") return {
      deviceFingerprint: "Example device", peerFingerprint: "Example peer", card: "Example",
      settingHistory: [{ id: "earlier", created: 1700000000, count }],
    };
    if (message.kind === "cancel") return cancel(message.reviewId);
    if (message.kind === "approve") return { kind: "send", transfer: "Local test result" };
    return {
      profileId: "test", reviewId: `review-${calls.length}`, peerProfileId: "test-peer",
      peerFingerprint: "Example peer", preview: previews.shift(),
    };
  };
  dialog = showBrowserProfileSync({
    profiles: { currentProfileId: "test", defaultProfileId: "test", profiles: [] },
    request, onRestore: vi.fn(), onClose: vi.fn(),
  });
  const ui = within(dialog);
  await ui.findByRole("button", { name: "Review settings to send" });
  const button = name => ui.getByRole("button", { name });
  const box = name => ui.getByRole("checkbox", { name });
  return { ui, calls, button, box };
}

async function rejected(ui, calls, trigger) {
  await ui.findByText("Browser sync preview is unavailable");
  expect(ui.queryByRole("checkbox", { name: /I verified/ })).toBeNull();
  expect(ui.queryByRole("button", { name: /Approve|Restore reviewed/ })).toBeNull();
  expect(dialog.querySelector("dl")).toBeNull();
  expect(document.activeElement).toBe(trigger);
  expect(calls.map(call => call.kind)).toEqual(["state", expect.stringMatching(/^preview/), "cancel"]);
  expect(calls.at(-1)).toEqual({ kind: "cancel", reviewId: "review-2" });
}

it.each([
  ["absent", undefined], ["empty", []], ["not an array", {}], ["missing row", [null]],
  ["wrong field", [agent, tabs]], ["missing field", [search]], ["extra field", [tabs, search, agent]],
  ["duplicate", [search, search]], ["absent value", [search, { field: "verticalTabs" }]],
  ["text boolean", [search, { ...tabs, value: "false" }]], ["unknown search", [{ ...search, value: "other" }, tabs]],
  ["extra direction", [received(search), tabs]],
])("discards a %s send preview without losing either selected field", async (_case, changes) => {
  const { ui, button, box, calls } = await open([{ kind: "send", changes }, { kind: "send", changes: [tabs, search] }]);
  const trigger = button("Review settings to send");
  box("Search engine").click();
  box("Tab layout").click();
  trigger.click();
  await rejected(ui, calls, trigger);
  expect(box("Search engine").checked && box("Tab layout").checked).toBe(true);
  trigger.click();
  const approve = await ui.findByRole("button", { name: "Approve and create transfer" });
  expect(approve.disabled).toBe(true);
  expect(box(/I verified/).checked).toBe(false);
  expect(calls[3]).toEqual(calls[1]);
  box(/I verified/).click();
  approve.click();
  await waitFor(() => expect(calls.at(-1)).toMatchObject({ kind: "approve", reviewId: "review-4" }));
});

it.each([
  ["missing current", [search]], ["missing value", [{ field: "userAgent", current: "Original" }]],
  ["unknown field", [{ field: "theme", current: null, value: null }]],
  ["inherited key", [{ field: "constructor", current: null, value: null }]],
  ["unknown current engine", [{ ...search, current: "other" }]],
  ["invalid current layout", [{ ...tabs, current: 1 }]], ["repeated field", [received(tabs), received(tabs)]],
  ["empty user agent", [received({ ...agent, value: "" })]], ["spaced", [received({ ...agent, value: " Example" })]],
  ["control characters", [received({ ...agent, value: "A\nB" })]], ["non-ASCII", [received({ ...agent, value: "测试" })]],
  ["too long", [received({ ...agent, value: "a".repeat(513) })]], ["no rows", []],
])("keeps the transfer input and drops a receive preview with %s", async (_case, changes) => {
  const { ui, button, calls } = await open([{ kind: "receive", changes }]);
  const trigger = button("Review received settings");
  const input = ui.getByRole("textbox", { name: "Received encrypted transfer code" });
  fireEvent.input(input, { target: { value: "Fixture" } });
  trigger.click();
  await rejected(ui, calls, trigger);
  expect(input.value).toBe("Fixture");
});

it("does not present a partial restoration, preserving the chosen local version", async () => {
  const { ui, calls, button } = await open([{ kind: "receive", restoring: true, changes: [tabs] }]);
  const trigger = button("Preview settings version");
  trigger.click();
  await rejected(ui, calls, trigger);
  expect(ui.getByRole("combobox", { name: "Local settings versions" }).value).toBe("earlier");
});

it("translates field values without translating user-agent strings or resetting review choices", async () => {
  const { box, button, ui, calls } = await open([{ kind: "receive", changes: [
    { ...agent, current: "Close", value: "Open" }, { ...tabs, current: true }, { ...search, current: null, value: "baidu" },
  ] }]);
  button("Review received settings").click();
  await ui.findByRole("button", { name: "Approve and apply settings" });
  const confirm = box(/I verified/);
  confirm.click();
  const values = () => Array.from(dialog.querySelectorAll("dd"), item => item.textContent);
  for (const language of ["zh-CN", "en"]) {
    setLocale(language);
    expect(values()).toEqual(["Close → Open", `${t("Vertical tabs")} → ${t("Horizontal tabs")}`,
      `${t("Inherited default")} → ${t("Baidu")}`]);
    expect(confirm.checked).toBe(true);
  }
  expect(calls.map(call => call.kind)).toEqual(["state", "previewReceive"]);
});

it("preserves literal text, supported search providers and inherited settings during a valid restore", async () => {
  const text = "<b>  Example/1.0</b>".padEnd(512, "~");
  const { ui, button } = await open([{ kind: "receive", restoring: true, changes: [
    { ...agent, current: text, value: null }, { ...tabs, current: null, value: null },
    { ...search, current: "duckDuckGo", value: "google" },
  ] }], { count: 3 });
  button("Preview settings version").click();
  const restore = await ui.findByRole("button", { name: "Restore reviewed settings" });
  expect(restore.disabled).toBe(true);
  expect(Array.from(dialog.querySelectorAll("dd"), item => item.textContent)).toEqual([
    `${text} → Inherited default`, "Inherited default → Inherited default", "DuckDuckGo → Google",
  ]);
  expect(dialog.querySelector("dd b")).toBeNull();
});

it("drops the old confirmation and allows fresh review even when cancelling a malformed reply fails", async () => {
  const valid = { kind: "send", changes: [search] };
  const { ui, calls, button, box } = await open([valid, { kind: "send", changes: [tabs] }, valid], { cancel(id) {
    if (id === "review-4") throw new Error("Browser sync worker stopped");
  } });
  const trigger = button("Review settings to send");
  box("Search engine").click();
  trigger.click();
  const name = "Approve and create transfer";
  const old = await ui.findByRole("button", { name });
  box(/I verified/).click();
  expect(old.disabled).toBe(false);
  trigger.click();
  await ui.findByText("Browser sync preview is unavailable");
  expect(ui.queryByRole("button", { name })).toBeNull();
  old.click();
  expect(calls.filter(call => call.kind === "cancel").map(call => call.reviewId)).toEqual(["review-2", "review-4"]);
  expect(calls.some(call => call.kind === "approve")).toBe(false);
  trigger.click();
  const fresh = await ui.findByRole("button", { name });
  expect(fresh.disabled).toBe(true);
  expect(box(/I verified/).checked).toBe(false);
});

it.each([0, 2])("cancels a one-row preview if the chosen local version advertises %i items", async count => {
  const { ui, calls, button } = await open([{ kind: "receive", restoring: true, changes: [received(tabs)] }], { count });
  const trigger = button("Preview settings version");
  trigger.click();
  await rejected(ui, calls, trigger);
  expect(calls[1]).toEqual({ kind: "previewSettingHistory", profileId: "test", snapshot: "earlier" });
});
