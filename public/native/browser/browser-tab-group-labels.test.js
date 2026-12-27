import { expect, it } from "vitest";
import { createTabGroupLabel } from "./browser-tab-group-labels.js";

it("reserves literal names and keeps the names in earlier closed records of the same group", () => {
  const groups = [
    { id: "a", name: "Notes" },
    { id: "a", name: "Notes" },
    { id: "b", name: "Notes" },
    { id: "c", name: "Notes (1/2)" },
    { id: "a", name: "Old notes" },
  ];
  const label = createTabGroupLabel(groups.map(group => ({ group })));
  expect(groups.map(label)).toEqual(["Notes · (1/2)", "Notes · (1/2)", "Notes (2/2)", "Notes (1/2)", "Old notes"]);
  expect(label({ id: "b", name: "Notes" })).toBe("Notes (2/2)");
  expect(label(groups[0], "option")).toBe("(1/2) · Notes");
  expect(label({ name: "Notes" })).toBe("Notes");
  expect(label(null)).toBeUndefined();
  expect(groups[0].name).toBe("Notes");
});

it("keeps long names distinct at the start of a native option, even with a numbered literal", () => {
  const long = "工作".repeat(24);
  const tabs = [long, long, `(2/2) ${long}`].map((name, i) => ({ group: { id: String(i), name } }));
  const label = createTabGroupLabel(tabs);
  expect(tabs.map(({ group }) => label(group, "option"))).toEqual([`(1/2) ${long}`, `(2/2) · ${long}`, `(2/2) ${long}`]);
  expect(label(tabs[1].group)).toBe(`${long} · (2/2)`);
});

it("numbers only distinct group IDs with no dependence on the tab count or numeric ID order", () => {
  const tabs = Array.from({ length: 256 }, (_, i) => ({ group: { name: "设计", id: String(255 - i) } }));
  const label = createTabGroupLabel(tabs);
  expect(label(tabs[0].group)).toBe("设计 (1/256)");
  expect(label(tabs.at(-1).group)).toBe("设计 (256/256)");
  expect(new Set(tabs.map(tab => label(tab.group))).size).toBe(256);
  expect(createTabGroupLabel([tabs[0]])(tabs[0].group)).toBe("设计");
});
