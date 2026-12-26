import { expect, it } from "vitest";
import { createTabMatcher, readableTabAddress } from "./browser-tab-match.js";

it("decodes only the printable multibyte path, leaving separators and all other components alone", () => {
  const suffix = "/%2F%3F%23%25%20%26%00?q=%E4%B8%AD#%E4%B8%AD";
  const root = "https://docs.example:8443/";
  expect(readableTabAddress(`${root}${encodeURIComponent("中文編輯/🗂")}${suffix}`))
    .toBe(`${root}中文編輯%2F🗂${suffix}`);
  expect(readableTabAddress("http://docs.example/%e4%b8%ad/%E6%96%87")).toBe("http://docs.example/中/文");
});

it("leaves malformed sequences, directional controls and non-web addresses encoded", () => {
  for (const raw of [
    "about:blank", "file:///%E4%B8%AD", "data:text/plain,%E4%B8%AD",
    "https://docs.example/%ZZ/%E0%80%80/%C0%AF/%ED%A0%80/%FF",
    "https://docs.example/%E2%80%AE/%E2%80%A8/%C2%A0/%E2%80%8B/%EF%BB%BF",
    "https://docs.example/?q=/%E4%B8%AD", "https://docs.example#/%E4%B8%AD",
  ]) expect(readableTabAddress(raw)).toBe(raw);
  expect(readableTabAddress("https://docs.example/%ZZ%E4%B8%AD%E2%80%AE")).toBe("https://docs.example/%ZZ中%E2%80%AE");
});

it("keeps both spelling forms searchable without reusing stale results", () => {
  const match = createTabMatcher();
  const tab = { id: "same", title: "Notes", url: "https://docs.example/cafe%CC%81/%E4%B8%AD" };
  expect(match([tab], "CAFÉ 中 %e4%b8%ad")).toHaveLength(1);
  tab.title = "Today";
  tab.group = { name: "Work" };
  tab.url = "https://docs.example/%E6%96%87";
  expect(match([tab], "Notes")).toHaveLength(0);
  expect(match([tab], "中")).toHaveLength(0);
  expect(match([tab], "work today 文")).toEqual([{ tab, position: 1, address: "https://docs.example/文" }]);
  expect(match([], "文")).toHaveLength(0);
});
