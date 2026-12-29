import { expect, it } from "vitest";
import { t } from "../public/i18n.js";
import browser from "../public/locales/zh-CN/browser.js";
import shared from "../public/locales/zh-CN/shared.js";

it("keeps browser translations separate from shared Studio messages", () => {
  expect(Object.keys(browser).filter(key => Object.hasOwn(shared, key))).toEqual([]);
  for (const key of ["Bookmarks changed; reload before saving", "No matching tabs"]) {
    expect(t(key, "zh-CN")).toBe(shared[key]);
    expect(t(key, "en")).toBe(key);
  }
});

it("provides the Notes title label locally without exporting a duplicate desktop key", () => {
  expect(t("Note title", "zh-CN")).toBe("笔记标题");
  expect(t("Note title", "en")).toBe("Note title");
  expect(Object.hasOwn(browser, "Note title")).toBe(false);
});
