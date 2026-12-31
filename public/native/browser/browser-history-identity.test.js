import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { t, translateDocument } from "../../i18n.js";
import { showBrowserHistory } from "./browser-history.js";

const prototype = HTMLDialogElement.prototype;
const original = Object.getOwnPropertyDescriptors(prototype);
const url = "https://guide.test/%E7%AB%A0?mode=read#one";
const address = "https://guide.test/章?mode=read#one";
const visit = (id, changes = {}) => ({ id, title: "Close", url, visitedAt: "2026-12-31T23:59:59.001Z", ...changes });
const first = visit(902);
const other = visit(501, { title: "关闭" });
const last = visit(19, { visitedAt: "2026-12-31T23:59:59.991Z" });
const results = (entries, nextBefore = null) => ({ entries, latestId: first.id, nextBefore });
let dialog;

beforeEach(() => {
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
});

async function open(handle = () => results([first, other, last])) {
  const calls = [];
  const onOpen = vi.fn();
  dialog = showBrowserHistory({ onOpen, invoke: async (command, { request }) => {
    expect(command).toBe("browser_history");
    calls.push(request);
    return handle(request);
  } });
  const view = within(dialog);
  const idle = () => waitFor(() => expect(dialog.querySelector("fieldset").disabled).toBe(false));
  await idle();
  const button = key => view.getByRole("button", { name: t(key) });
  const rows = () => view.getAllByRole("listitem");
  const boxes = () => view.getAllByRole("checkbox");
  const positions = () => rows().map(row => row.textContent.match(/#\d+/)?.[0] ?? null);
  return { view, idle, button, rows, boxes, positions, calls, onOpen };
}

it("distinguishes identical visit actions and keeps the exact background and foreground targets", async () => {
  const { view, rows, positions, calls, onOpen, idle } = await open();
  translateDocument(dialog);
  expect(positions()).toEqual(["#1", null, "#3"]);
  expect(rows().map(row => row.querySelector("time").dateTime)).toEqual([first, other, last].map(v => v.visitedAt));
  function action(key, position) {
    const control = view.getByRole("button", { name: `${t(key)}: Close`, description: new RegExp(`#${position}\\b`) });
    const description = control.getAttribute("aria-describedby").split(" ").map(id => document.getElementById(id).textContent);
    expect(description.join(" ")).toContain(address);
    return control;
  }
  for (const key of ["Open visited page", "Open in background tab", "Remove visit"]) {
    expect(rows()[0].contains(action(key, 1))).toBe(true);
    expect(rows()[2].contains(action(key, 3))).toBe(true);
  }
  expect(view.getByRole("button", { name: `${t("Open visited page")}: 关闭`, description: address }).title).toBe(url);
  action("Open in background tab", 3).click();
  await idle();
  expect(onOpen).toHaveBeenCalledWith(last, { background: true });
  action("Open visited page", 1).click();
  await idle();
  expect(onOpen).toHaveBeenLastCalledWith(first);
  expect(calls).toHaveLength(1);
});

it("keeps loaded positions when reviewing just one visit and going back to change it", async () => {
  const { view, rows, positions, boxes, button, idle, calls } = await open(request =>
    results(request.kind === "removeSelected" ? [first, other] : [first, other, last]));
  button("Select visits").click();
  expect(view.getByRole("checkbox", { name: /#3\b/ })).toBe(boxes()[2]);
  boxes()[2].click();
  button("Review removal").click();
  expect(positions()).toEqual(["#3"]);
  expect(rows()[0].dataset.visitId).toBe(String(last.id));
  button("Change selected visits").click();
  expect(positions()).toEqual(["#1", null, "#3"]);
  expect(boxes().map(box => box.checked)).toEqual([false, false, true]);
  boxes()[0].click();
  button("Review removal").click();
  expect(positions()).toEqual(["#1", "#3"]);
  fireEvent.keyDown(dialog, { key: "Escape" });
  boxes()[0].click();
  button("Review removal").click();
  expect(calls).toHaveLength(1);
  button("Confirm removal").click();
  await idle();
  expect(calls.slice(1)).toEqual([{ kind: "removeSelected", ids: [last.id] }]);
  expect(rows().map(row => row.dataset.visitId)).toEqual(["902", "501"]);
  expect(positions()).toEqual([null, null]);
});

it("identifies a repeat on an older page without changing a prior choice or renumbering the review", async () => {
  const { button, positions, boxes, idle, calls } = await open(request =>
    request.before ? results([last, visit(8)]) : results([first, other], other.id));
  button("Select visits").click();
  expect(positions()).toEqual([null, null]);
  boxes()[0].click();
  button("Show older visits").click();
  await idle();
  expect(positions()).toEqual(["#1", null, "#3", "#4"]);
  expect(boxes().map(box => box.checked)).toEqual([true, false, false, false]);
  expect(document.activeElement).toBe(boxes()[2]);
  boxes()[3].click();
  button("Review removal").click();
  expect(positions()).toEqual(["#1", "#4"]);
  button("Cancel").click();
  expect(positions()).toEqual(["#1", null, "#3", "#4"]);
  expect(calls.map(request => request.kind)).toEqual(["list", "list"]);
});

it("compares the visible title and address, preserving raw text and ignoring unrelated paths", async () => {
  const values = [visit(12, { title: "Café size" }), visit(11, { title: "Cafe\u0301   size", url: address }),
    visit(10, { title: "Café size", url: url.replace("#one", "#two") }), visit(9, { title: "" }), visit(8, { title: url })];
  const { positions, rows } = await open(() => results(values));
  expect(positions()).toEqual(["#1", "#2", null, "#4", "#5"]);
  expect(rows().map(row => row.querySelector("button").textContent)).toEqual(values.map(v => v.title || v.url));
  expect(rows().map(row => row.querySelector("button").title)).toEqual(values.map(v => v.url));
});

it("recomputes positions for a new search and drops them when one occurrence disappears", async () => {
  let remaining = [first, last];
  const { view, button, positions, calls, idle } = await open(request => {
    if (request.kind === "remove") remaining = remaining.filter(visit => visit.id !== request.id);
    return results(request.query ? remaining : [other, ...remaining]);
  });
  expect(positions()).toEqual([null, "#2", "#3"]);
  const input = view.getByRole("searchbox");
  input.value = "Close";
  fireEvent.submit(input.form);
  await idle();
  expect(positions()).toEqual(["#1", "#2"]);
  view.getByRole("button", { name: `${t("Remove visit")}: Close`, description: /#1\b/ }).click();
  await idle();
  expect(calls[2]).toEqual({ kind: "remove", id: first.id });
  expect(positions()).toEqual([null]);
  expect(button("Select visits").disabled).toBe(false);
});
