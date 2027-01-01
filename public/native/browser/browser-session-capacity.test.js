import { fireEvent, waitFor, within } from "@testing-library/dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getLocale, setLocale } from "../../i18n.js";
import { showSessionTransfer } from "./browser-session-transfer.js";

const previous = getLocale();
const prototype = HTMLDialogElement.prototype;
const original = Object.getOwnPropertyDescriptors(prototype);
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
  if (dialog?.open) dialog.close();
  for (const name of ["showModal", "close"]) {
    if (original[name]) Object.defineProperty(prototype, name, original[name]);
    else delete prototype[name];
  }
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  setLocale(previous);
});

function tabs(count) {
  return Array.from({ length: count }, (_, i) => ({ id: String(i), url: `https://docs.example/page/${i}` }));
}

function setup(open, ...files) {
  const state = { profileId: "profile", session: { revision: 7, tabs: open, closedTabs: tabs(8) } };
  const request = vi.fn(async input => input.kind === "preview" ? files.shift() : { revision: 8 });
  const restored = vi.fn();
  dialog = showSessionTransfer({ state, request, restored, onClose: vi.fn() });
  const view = within(dialog);
  const preview = dialog.querySelector("section");
  const choose = view.getByText("Review session file");
  const confirm = () => dialog.querySelector("footer button:last-child");
  async function review() {
    choose.click();
    await waitFor(() => expect(dialog.querySelector("fieldset").disabled).toBe(false));
  }
  return { view, request, restored, preview, review, confirm };
}

function file(count, reviewId = "review", skipped = 0) {
  return { reviewId, profile: "Sandbox", tabs: tabs(count), skipped, skipReasons: { unsupported: skipped } };
}

const open = [{ id: "start", url: "about:blank" }, { id: "existing", url: "https://existing.example/" }];

it("explains the shortage before confirmation and retains every reviewed tab", async () => {
  const { review, request, preview, confirm, restored } = setup(open, file(255, "over", 1));
  await review();
  expect(confirm().disabled).toBe(true);
  expect(preview.textContent).toContain("Sandbox");
  expect(preview.textContent).toContain("Unsupported address 1");
  const note = document.getElementById(preview.getAttribute("aria-describedby"));
  expect(note.textContent).toContain("Tab slots available · 254 / 256");
  expect(note.textContent).toContain("Tabs over limit · 1");
  expect(note.textContent).toContain("Choose a smaller file");
  expect(confirm().getAttribute("aria-describedby")).toBe(note.id);
  fireEvent.click(confirm());
  expect(request.mock.calls).toEqual([[{ kind: "preview" }]]);
  expect(restored).not.toHaveBeenCalled();
  expect(preview.querySelectorAll("li")).toHaveLength(255);
  expect(document.activeElement).toBe(preview);
});

it("replaces a blocked review with an exact fit, counting neither skipped nor closed tabs", async () => {
  const exact = file(254, "fits", 2);
  const { review, request, preview, confirm, restored } = setup(open, file(256, "over"), exact);
  await review();
  const old = confirm();
  expect(old.disabled).toBe(true);
  expect(preview.textContent).toContain("Tabs over limit · 2");
  await review();
  expect(preview.textContent).not.toContain("Tabs over limit");
  expect(preview.textContent).toContain("Tab slots available · 254 / 256");
  expect(preview.textContent).toContain("Skipped tabs · 2");
  expect(confirm().disabled).toBe(false);
  fireEvent.click(old);
  confirm().click();
  await waitFor(() => expect(restored).toHaveBeenCalledWith({ revision: 8 }, exact.tabs));
  expect(request.mock.calls.map(([input]) => input)).toEqual([
    { kind: "preview" }, { kind: "cancel", reviewId: "over" },
    { kind: "preview" }, { kind: "apply", reviewId: "fits", confirmed: true },
  ]);
});

it("keeps the full-window warning understandable in both languages without requesting the file again", async () => {
  const { review, request, confirm, preview } = setup(tabs(256), file(1));
  await review();
  setLocale("zh-CN");
  expect(preview.textContent).toContain("空余位置 · 0 / 256");
  expect(preview.textContent).toContain("超出上限 · 1");
  expect(preview.textContent).toContain("请选择标签更少的文件");
  expect(confirm().disabled).toBe(true);
  setLocale("en");
  expect(preview.textContent).toContain("Tabs over limit · 1");
  dialog.close();
  expect(request.mock.calls).toEqual([[{ kind: "preview" }], [{ kind: "cancel", reviewId: "review" }]]);
});

it("does not report a shortage if the file contains only skipped entries", async () => {
  const { review, confirm, preview, request } = setup(tabs(256), file(0, "none", 256));
  await review();
  expect(preview.textContent).toContain("Skipped tabs · 256");
  expect(preview.textContent).not.toContain("Tabs over limit");
  expect(confirm().disabled).toBe(true);
  fireEvent.click(confirm());
  expect(request).toHaveBeenCalledOnce();
});

it("clears the warning if the next file picker is cancelled", async () => {
  const { review, preview, view, request } = setup(open, file(255), null);
  await review();
  const note = preview.getAttribute("aria-describedby");
  expect(note).toBeTruthy();
  await review();
  expect(preview.hasAttribute("aria-describedby")).toBe(false);
  expect(document.getElementById(note)).toBeNull();
  expect(view.queryByText("Add tabs to this profile")).toBeNull();
  expect(view.getAllByRole("checkbox")).toHaveLength(1);
  expect(request.mock.calls.map(([input]) => input.kind)).toEqual(["preview", "cancel", "preview"]);
});

it("keeps the shortage as the search and confirm description when locating one tab", async () => {
  const { preview, confirm, review, request } = setup(open, file(255));
  await review();
  const search = within(preview).getByRole("searchbox");
  fireEvent.input(search, { target: { value: "/page/254" } });
  expect(preview.querySelector("li[aria-current=true]").textContent).toContain("/page/254");
  expect(preview.textContent).not.toContain("will be added");
  expect(preview.textContent).toContain("Valid tabs in file · 255");
  const id = preview.getAttribute("aria-describedby");
  expect(search.getAttribute("aria-describedby").split(" ")).toContain(id);
  expect(confirm().getAttribute("aria-describedby")).toBe(id);
  setLocale("zh-CN");
  expect(preview.textContent).not.toContain("确认将追加");
  expect(preview.textContent).toContain("文件中的有效标签 · 255");
  expect(preview.textContent).toContain("超出上限 · 1");
  expect(search.value).toBe("/page/254");
  expect(confirm().disabled).toBe(true);
  expect(request).toHaveBeenCalledOnce();
});
it("reveals a capacity warning after resizing without pulling focus away from another file", async () => {
  let resize;
  const disconnect = vi.fn();
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback) { resize = callback; }
    observe() {}
    disconnect = disconnect;
  });
  const { review, preview, view } = setup(tabs(256), file(1));
  await review();
  const warning = within(preview).getByRole("alert");
  warning.scrollIntoView = vi.fn();
  resize();
  expect(warning.scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
  expect(document.activeElement).toBe(preview);
  const choose = view.getByText("Review session file");
  choose.focus();
  resize();
  expect(warning.scrollIntoView).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(choose);
  dialog.close();
  expect(disconnect).toHaveBeenCalledOnce();
});
