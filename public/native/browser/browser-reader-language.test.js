import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getLocale, setLocale, t } from "../studio-browser-sdk.js";
import { showBrowserReader } from "./browser-reader.js";

let locale;
const show = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "showModal");
beforeEach(() => {
  locale = getLocale();
  setLocale("zh-CN");
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true, value() { this.open = true; },
  });
});
afterEach(() => {
  document.querySelector(".browser-reader-dialog")?.remove();
  if (show) Object.defineProperty(HTMLDialogElement.prototype, "showModal", show);
  else delete HTMLDialogElement.prototype.showModal;
  setLocale(locale);
});

function read(title = "Bookmarks", open = vi.fn(), position = {}) {
  const url = "https://docs.example/guide";
  const page = {
    title, url, truncated: true,
    blocks: [
      { kind: "h2", text: "Open" },
      { kind: "paragraph", text: "Close" },
      { kind: "quote", text: "关闭" },
      { kind: "bullet", text: "History" },
      { kind: "ordered", text: "Bookmarks" },
      { kind: "code", text: "Close" },
      { kind: "paragraph", text: "Open Close Open", links: [{ start: 5, end: 10, url: `${url}#details` }] },
      { kind: "h3", text: "Reading mode", fragment: "details" },
      { kind: "paragraph", text: "Open", links: [{ start: 0, end: 4, url: "https://reading.example/" }] },
    ],
  };
  showBrowserReader(page, vi.fn(), position, open);
  const dialog = document.querySelector(".browser-reader-dialog");
  const region = dialog.querySelector('[role="region"]');
  const article = dialog.querySelector("article");
  const [link, external] = article.querySelectorAll("button");
  const [back, smaller, larger, find, close] = dialog.querySelectorAll("header button");
  return { page, dialog, region, article, link, external, back, smaller, larger, find, close, open };
}

it("retains literal article text including adjacent link fragments and both languages", () => {
  const { article, link, page, open } = read();
  const paragraph = link.parentElement;
  const selection = window.getSelection();
  selection.setBaseAndExtent(paragraph.lastChild, 5, paragraph.firstChild, 0);
  for (const language of ["zh-CN", "en", "zh-CN"]) {
    setLocale(language);
    expect(Array.from(article.children).slice(0, -1).map(node => node.textContent)).toEqual([
      page.title, page.url, ...page.blocks.map(block => block.text),
    ]);
    expect(link.title).toBe("https://docs.example/guide#details");
    expect(link.textContent).toBe("Close");
    expect(selection.toString()).toBe("Open Close Open");
    expect(selection.anchorNode).toBe(paragraph.lastChild);
  }
  expect(open).not.toHaveBeenCalled();
});

it("relabels the reader and its controls without losing the size, focus or chapter history", () => {
  const { dialog, region, article, link, back, smaller, larger, find, close, open } = read();
  larger.click();
  region.scrollTop = 123;
  link.click();
  region.scrollTop = 456;
  for (const language of ["en", "zh-CN", "en"]) {
    setLocale(language);
    expect(dialog.getAttribute("aria-label")).toBe(t("Reading mode"));
    expect(dialog.querySelector("header span").textContent).toBe(t("Reading mode"));
    expect(region.getAttribute("aria-label")).toBe(t("Page content"));
    for (const [control, key] of [
      [back, "Back to reading position"], [smaller, "Smaller reading text"],
      [larger, "Larger reading text"], [find, "Find in article"], [close, "Close"],
    ]) {
      expect(control.getAttribute("aria-label")).toBe(t(key));
      expect(control.title).toBe(t(key));
    }
    expect(close.textContent).toBe(t("Close"));
    expect(article.lastElementChild.textContent).toBe(t("Page content was shortened"));
    expect(dialog.dataset.readerSize).toBe("2");
    expect(region.scrollTop).toBe(456);
    expect(document.activeElement).toBe(article.querySelector("h3"));
    expect(back.hidden).toBe(false);
  }
  back.click();
  expect(document.activeElement).toBe(link);
  expect(region.scrollTop).toBe(123);
  expect(open).not.toHaveBeenCalled();
});

it.each(["", "Page content"])("distinguishes the fallback label from a literal page title %j", title => {
  const { article } = read(title);
  for (const language of ["zh-CN", "en", "zh-CN"]) {
    setLocale(language);
    expect(article.querySelector("h1").textContent).toBe(title || t("Page content"));
  }
});

it("changes the link failure message without retrying or translating the link", async () => {
  const open = vi.fn().mockRejectedValue(new Error("rejected"));
  const { dialog, external } = read("Open", open);
  external.click();
  await vi.waitFor(() => expect(dialog.querySelector('[role="status"]').hidden).toBe(false));
  for (const language of ["en", "zh-CN"]) {
    setLocale(language);
    expect(dialog.querySelector('[role="status"]').textContent).toBe(t("Could not open the article link."));
    expect(external.textContent).toBe("Open");
  }
  expect(open).toHaveBeenCalledTimes(1);
  expect(open.mock.calls[0][0]).toBe("https://reading.example/");
});

it("resumes the original reference and chapter after changing languages between tabs", () => {
  const first = read();
  setLocale("zh-CN");
  first.region.scrollTop = 120;
  first.link.click();
  first.region.scrollTop = 480;
  first.external.click();
  const [destination, position] = first.open.mock.calls[0];
  expect(destination).toBe("https://reading.example/");
  first.dialog.remove();

  setLocale("en");
  const resumed = read("Bookmarks", vi.fn(), structuredClone(position));
  expect(document.activeElement).toBe(resumed.external);
  expect(resumed.region.scrollTop).toBe(480);
  setLocale("zh-CN");
  resumed.back.click();
  expect(document.activeElement).toBe(resumed.link);
  expect(resumed.link.textContent).toBe("Close");
  expect(resumed.region.scrollTop).toBe(120);
  expect(resumed.open).not.toHaveBeenCalled();
});

it("reports a pending link failure in the current language without reopening the link", async () => {
  let reject;
  const open = vi.fn(() => new Promise((_, fail) => { reject = fail; }));
  const { dialog, external } = read("Open", open);
  external.focus();
  external.click();
  setLocale("en");
  external.click();
  reject(new Error("rejected"));
  await vi.waitFor(() => expect(external.hasAttribute("aria-disabled")).toBe(false));
  const status = dialog.querySelector('[role="status"]');
  expect(status.textContent).toBe("Could not open the article link.");
  setLocale("zh-CN");
  expect(status.textContent).toBe(t("Could not open the article link."));
  expect(document.activeElement).toBe(external);
  expect(external.textContent).toBe("Open");
  expect(open).toHaveBeenCalledTimes(1);
});
