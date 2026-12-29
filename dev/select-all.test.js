import { waitFor, within } from "@testing-library/dom";
import { afterEach, expect, it, vi } from "vitest";
import markup from "../index.html?raw";
import { sampleText } from "./samples.js";

const originalShow = HTMLDialogElement.prototype.showModal;
afterEach(() => {
  if (!originalShow) delete HTMLDialogElement.prototype.showModal;
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("selects only the visible sample body from the workspace menu for a reviewed summary", async () => {
  const network = vi.spyOn(globalThis, "fetch").mockRejectedValue(Error("unexpected fetch"));
  HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ x: 0, y: 0, width: 900, height: 580 });
  const shell = new DOMParser().parseFromString(markup, "text/html");
  shell.querySelector("script").remove();
  document.body.replaceChildren(...shell.body.children);
  await import("./main.js");
  expect(network).toHaveBeenCalledTimes(1);
  expect(network).toHaveBeenCalledWith("/__studio/settings", expect.objectContaining({
    method: "POST", credentials: "omit", headers: { "X-Studio-Settings": "1" },
  }));
  expect(network.mock.calls[0][1].body).toBeUndefined();
  network.mockClear();

  const page = within(document.querySelector(".browser-viewport"));
  (await page.findByRole("button", { name: "开发文档" })).click();
  (await page.findByRole("button", { name: "选取首句" })).click();
  const menu = document.querySelector(".browser-options");
  menu.querySelector("summary").click();
  within(menu).getByRole("button", { name: "全选网页文字" }).click();
  await waitFor(() => {
    const field = page.getByRole("textbox", { name: "示例正文" });
    expect(document.activeElement).toBe(field);
    expect(field.selectionEnd).toBe(field.value.length);
  });
  expect(menu.open).toBe(false);
  document.querySelector(".browser-read").click();
  const review = within(document.querySelector(".browser-assistant"));
  (await review.findByRole("checkbox", { name: "AI 问答、总结及聊天草稿仅使用选中文字" })).click();
  review.getByRole("button", { name: "准备总结草稿" }).click();
  const draft = await within(document.body).findByRole("textbox", { name: "草稿内容" });
  const source = JSON.parse(draft.value.slice(draft.value.indexOf("{")));
  const url = "https://docs.example/";
  expect(source).toMatchObject({ url, selectionOnly: true, selection: sampleText(url, true) });
  expect(source).not.toHaveProperty("text");
  expect(source).not.toHaveProperty("links");
  expect(network).not.toHaveBeenCalled();
});
