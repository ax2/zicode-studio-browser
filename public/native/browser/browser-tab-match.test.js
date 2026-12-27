import { expect, it } from "vitest";
import { createTabMatcher } from "./browser-tab-match.js";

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
