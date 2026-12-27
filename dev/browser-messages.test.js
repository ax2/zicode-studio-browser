// @vitest-environment node
import { readFileSync } from "node:fs";
import { parseAst } from "vite";
import { expect, it } from "vitest";

it("keeps browser message keys unique across features", () => {
  // Importing the object would already have dropped earlier copies of a label.
  const source = readFileSync(new URL("../public/locales/zh-CN/browser.js", import.meta.url), "utf8");
  const dictionary = parseAst(source).body.find(node => node.type === "ExportDefaultDeclaration").declaration;
  const keys = dictionary.properties.map(({ key }) => key.value ?? key.name);
  expect(keys.filter((key, index) => keys.indexOf(key) !== index)).toEqual([]);
});
