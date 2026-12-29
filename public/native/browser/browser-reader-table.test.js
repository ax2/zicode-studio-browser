import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";

const filename = "src-tauri/src/browser/reader.js";
const script = readFileSync(filename, "utf8");
const href = "https://docs.example/guide";

function extract(markup) {
  const doc = document.implementation.createHTMLDocument("Timetable");
  doc.body.innerHTML = `<main>${markup}</main>`;
  for (const node of doc.body.querySelectorAll("*")) {
    node.getClientRects = () => node.hasAttribute("data-no-layout") ? [] : [{}];
  }
  Object.defineProperty(doc, "baseURI", { value: href });
  return runInNewContext(script, { document: doc, NodeFilter, URL, location: { href } }, { filename, timeout: 800 });
}

function table(rows) {
  return extract(`<table>${rows}</table>`);
}

it("separates caption, column headers, body and footer without consuming adjacent paragraphs", () => {
  const { blocks } = extract(`<p>Before</p><table><caption>Weekdays</caption>
    <thead><tr><th>Pier</th><th>Time</th><th>Gate</th></tr></thead>
    <tbody><tr><th scope="row">West</th><td>08:<span>30</span></td><td>B2</td></tr>
      <tr><th>East</th><td>11:00</td><td>C3</td></tr></tbody>
    <tfoot><tr><td colspan="3">Closed on holidays</td></tr></tfoot></table><p>After</p>`);
  expect(blocks.map(block => block.text)).toEqual([
    "Before", "Weekdays", "Pier | Time | Gate", "West | 08:30 | B2", "East | 11:00 | C3", "Closed on holidays", "After",
  ]);
  expect(blocks.every(block => block.kind === "paragraph")).toBe(true);
});

it("retains visible empty cell positions and omits wholly empty rows", () => {
  const { blocks } = table(`<tr><td>West</td><td></td><td>B2</td></tr>
    <tr><td></td><td>11:00</td><td></td></tr>
    <tr><td> </td><td><br></td><td></td></tr>`);
  expect(blocks.map(block => block.text)).toEqual(["West |  | B2", "| 11:00 |"]);
});

it("does not use whitespace, hidden cells, controls or hidden rows as data or separators", () => {
  const { blocks } = table(`<tr>
        <td>西码头</td>
        <td hidden>hidden</td><td aria-hidden="true">gone</td>
        <td data-no-layout>none</td>
        <td><button>Buy</button>08:30</td>
      </tr>
      <tr hidden><td>Cancelled</td></tr>
      <tr inert><td>Cancelled</td></tr>`);
  expect(blocks).toEqual([{ kind: "paragraph", text: "西码头 | 08:30" }]);
});

it("keeps the correct UTF-16 link ranges and addressable row for a return trip", () => {
  const [row] = table('<tr id="ferry"><th>🚢</th><td><a href="#pier">远<span>洋</span></a></td><td><a href="/gate">B2</a></td></tr>').blocks;
  expect(row.text).toBe("🚢 | 远洋 | B2");
  expect(row.fragment).toBe("ferry");
  expect(row.links).toEqual([
    { start: 5, end: 7, url: `${href}#pier` },
    { start: 10, end: 12, url: "https://docs.example/gate" },
  ]);
});

it("preserves separate paragraphs and hard breaks inside a cell without splitting a link", () => {
  const [row] = table('<tr><th><p>First</p><p>Second</p></th><td><a href="/pier">North<br>gate</a></td><td>One</td></tr>').blocks;
  expect(row.text).toBe("First\nSecond | North\ngate | One");
  expect(row.links).toHaveLength(1);
  const [link] = row.links;
  expect(row.text.slice(link.start, link.end)).toBe("North\ngate");
});

it("keeps original inline words, URLs and table boundaries in a quotation", () => {
  const { blocks } = extract(`<blockquote>Start<table><tr><td>River<b>side</b></td>
    <td><a href="data:text/plain,sample">Not a link</a></td></tr></table>End</blockquote>`);
  expect(blocks).toEqual([
    { kind: "quote", text: "Start" }, { kind: "paragraph", text: "Riverside | Not a link" }, { kind: "quote", text: "End" },
  ]);
});

it("keeps neighboring one-cell rows distinct even in minified markup", () => {
  const { blocks } = extract("<table><tr><td>A</td></tr><tr><td>B</td></tr></table><table><tr><td>C</td></tr></table>");
  expect(blocks.map(row => row.text)).toEqual(["A", "B", "C"]);
});

it("keeps the existing article, link and row limits", () => {
  const rows = Array.from({ length: 402 }, (_, n) => `<tr><td>${n}</td><td><a href="/go">Show</a></td></tr>`);
  const result = table(rows.join(""));
  expect(result.truncated).toBe(true);
  expect(result.blocks).toHaveLength(400);
  expect(result.blocks.at(-1).text).toBe("399 | Show");
  expect(result.blocks.flatMap(block => block.links ?? [])).toHaveLength(128);
});

it("counts delimiters before clipping the following emoji and link", () => {
  const prefix = "a".repeat(63996);
  const result = table(`<tr><td>${prefix}</td><td><a href="/map">🚢tail</a></td></tr>`);
  expect(result.truncated).toBe(true);
  expect(result.blocks[0].text.length).toBeLessThanOrEqual(64000);
  expect(result.blocks[0].text).not.toMatch(/[\uD800-\uDBFF]$/);
  expect(result.blocks[0].links).toBeUndefined();
});

it("retains code and list line boundaries within table cells", () => {
  const { blocks } = table('<tr><td>Config</td><td><pre>one()\n  two()</pre></td><td><ul><li>Fast</li><li>Safe</li></ul></td></tr>');
  expect(blocks.map(block => block.text)).toEqual(["Config | one()\n  two() | Fast\nSafe"]);
});

it("does not place a table cell separator inside a link when the following cell is empty", () => {
  const [row] = table('<tr><td><a href="/step">Open</a></td><td></td><td><a href="/end">Close</a></td></tr>').blocks;
  expect(row.links.map(link => row.text.slice(link.start, link.end))).toEqual(["Open", "Close"]);
  expect(row.text).toBe("Open |  | Close");
});

it("folds markup indentation at inline and cell edges without folding code indentation", () => {
  const [row] = table(`<tr>
     <td> West <em> pier </em> </td>
     <td>
       <span> 08:</span><b>30</b>
     </td>
     <td> Gate C </td>
  </tr>`).blocks;
  expect(row.text).toBe("West pier | 08:30 | Gate C");
});

it("preserves indentation and link offsets when a row starts with code", () => {
  const [row] = table(`<tr><td>
    <pre><code>  start()<br>    <a href="/next">next()</a></code></pre>
    </td><td>Done</td></tr>`).blocks;
  expect(row.text).toBe("  start()\n    next() | Done");
  const [link] = row.links;
  expect(row.text.slice(link.start, link.end)).toBe("next()");
});

it("assigns a section target to the first useful row after hidden, menu and empty rows", () => {
  const page = extract(`<section id="times"><table>
    <tr hidden><td>Old timetable</td></tr>
    <tr><td><div role="menu"><a href="/settings">Settings</a></div></td><td></td></tr>
    <tr><td>West</td><td><a href="#pier">08:30</a></td></tr>
    <tr id="pier"><td>Gate</td><td>B2</td></tr>
  </table></section>`);
  expect(page.blocks.map(row => [row.fragment, row.text])).toEqual([
    ["times", "West | 08:30"], ["pier", "Gate | B2"],
  ]);
  expect(page.blocks[0].links).toEqual([{ start: 7, end: 12, url: href + "#pier" }]);
});
