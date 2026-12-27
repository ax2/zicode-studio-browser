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
