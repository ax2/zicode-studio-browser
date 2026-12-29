import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import { createReaderLink } from "./browser-reader-link.js";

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

it("separates times across inline markup and keeps the following link range exact", () => {
  const { blocks } = extract('<p>🚢 Ferry<br><span>08:30</span><br><a href="#late">11:00</a><br>15:30</p>');
  expect(blocks[0].text).toBe("🚢 Ferry\n08:30\n11:00\n15:30");
  const [link] = blocks[0].links;
  expect(blocks[0].text.slice(link.start, link.end)).toBe("11:00");
  expect(link.url).toBe(`${href}#late`);
});

it("preserves explicit breaks and indentation in preformatted code", () => {
  const { blocks } = extract('<pre><code>stage = 1<br><span>  retry = 2</span><br><br>total = stage + retry</code></pre>');
  expect(blocks).toEqual([{ kind: "code", text: "stage = 1\n  retry = 2\n\ntotal = stage + retry" }]);
});

it("keeps a single link when an explicit line break occurs inside its label", () => {
  const [block] = extract('<p>Via <a href="/map">River<br><em>route</em></a> today</p>').blocks;
  expect(block.text).toBe("Via River\nroute today");
  expect(block.links).toEqual([{ start: 4, end: 15, url: "https://docs.example/map" }]);
});

it("keeps a multiline quote and list item intact without joining different paragraphs", () => {
  const { blocks } = extract(`<blockquote><p>East pier</p><p>West pier</p></blockquote>
    <ol><li><p>North</p><p><a href="/south">South</a></p></li><li>Next</li></ol>`);
  expect(blocks.map(({ kind, text }) => [kind, text])).toEqual([
    ["quote", "East pier\nWest pier"], ["ordered", "North\nSouth"], ["ordered", "Next"],
  ]);
  expect(blocks[1].links).toEqual([{ start: 6, end: 11, url: "https://docs.example/south" }]);
});

it("keeps line breaks distinct from markup indentation and ordinary inline styling", () => {
  const { blocks } = extract(`<p>River<em>side</em><span>walk</span></p><p>Walk
    slowly<br><br>Continue</p><pre>  line 1
  line 2</pre>`);
  expect(blocks.map(block => block.text)).toEqual(["Riversidewalk", "Walk slowly\n\nContinue", "  line 1\n  line 2"]);
});

it("ignores breaks in excluded content and elements with no layout", () => {
  const { blocks } = extract(`<p>Gate<br hidden>way<br aria-hidden="true">s<br data-no-layout>!
    <span inert><br>Hidden</span></p><nav><br>Skip</nav><p>A<span hidden><br></span>B</p>`);
  expect(blocks.map(block => block.text)).toEqual(["Gateways!", "AB"]);
});

it("clips leading and trailing breaks without shifting the first link", () => {
  const [block] = extract('<p><br><a href="/time">时间</a><br><br></p>').blocks;
  expect(block.text).toBe("时间");
  expect(block.links).toEqual([{ start: 0, end: 2, url: "https://docs.example/time" }]);
});

it("does not make an empty line a link or join physically separate destinations", () => {
  const [block] = extract('<p><a href="/a">One</a><a href="/none"><br></a><a href="/b">Two</a></p>').blocks;
  expect(block.text).toBe("One\nTwo");
  expect(block.links).toEqual([
    { start: 0, end: 3, url: "https://docs.example/a" },
    { start: 4, end: 7, url: "https://docs.example/b" },
  ]);
});

it("counts inserted separators in the article limit and never slices an emoji", () => {
  const prefix = "a".repeat(63998);
  const page = extract(`<blockquote><p>${prefix}</p><p><a href="/map">📘tail</a></p></blockquote>`);
  expect(page.truncated).toBe(true);
  expect(page.blocks[0].text.length).toBe(63998);
  expect(page.blocks[0].links).toBeUndefined();
});

it("keeps individual lists and skipped inline text separate from a following paragraph", () => {
  const { blocks } = extract('<ul><li>A<br><b>B</b></li><li>Next</li></ul><p>After</p>');
  expect(blocks.map(block => block.text)).toEqual(["A\nB", "Next", "After"]);
});
it("keeps a multiline reference in the text flow and activates once by Enter or Space", () => {
  const link = createReaderLink("River\nroute");
  const click = vi.fn();
  link.addEventListener("click", click);
  document.body.append(link);
  try {
    expect(link.localName).toBe("span");
    expect(link.getAttribute("role")).toBe("button");
    expect(link.textContent).toBe("River\nroute");
    expect(link.tabIndex).toBe(0);
    link.focus();
    const press = (type, key, repeat = false) => link.dispatchEvent(new KeyboardEvent(type, { key, repeat, cancelable: true }));
    expect(press("keydown", " ")).toBe(false);
    expect(click).not.toHaveBeenCalled();
    press("keyup", " ");
    expect(click).toHaveBeenCalledTimes(1);
    press("keydown", "Enter");
    press("keydown", "Enter", true);
    press("keyup", "Enter");
    expect(press("keydown", "Tab")).toBe(true);
    expect(click).toHaveBeenCalledTimes(2);
    link.click();
    expect(click).toHaveBeenCalledTimes(3);
  } finally {
    link.remove();
  }
});

it("retains native button handling for a single line", () => {
  const button = createReaderLink("11:00");
  expect(button.localName).toBe("button");
  expect(button.type).toBe("button");
  expect(button.textContent).toBe("11:00");
});

it("limits long text input and adds only one paragraph break around visible indentation", () => {
  const { blocks, truncated } = extract(`<blockquote><p>A<br></p>\n  <p>Next</p></blockquote><p>${" ".repeat(100000)}tail</p>`);
  expect(blocks).toEqual([{ kind: "quote", text: "A\nNext" }]);
  expect(truncated).toBe(true);
});

it("requires a matching Space press on the same multiline link and ignores composition", () => {
  const link = createReaderLink("River\nroute");
  const click = vi.fn();
  link.addEventListener("click", click);
  const press = (type, key, options) =>
    link.dispatchEvent(new KeyboardEvent(type, { key, cancelable: true, ...options }));
  document.body.append(link);
  try {
    link.focus();
    press("keyup", " ");
    press("keydown", " ");
    link.blur();
    link.focus();
    press("keydown", " ", { repeat: true });
    press("keyup", " ");
    expect(click).not.toHaveBeenCalled();

    expect(press("keydown", "Enter", { isComposing: true })).toBe(true);
    press("keydown", " ", { isComposing: true });
    press("keyup", " ");
    expect(click).not.toHaveBeenCalled();

    press("keydown", " ");
    press("keydown", " ", { repeat: true });
    press("keyup", " ");
    press("keyup", " ");
    expect(click).toHaveBeenCalledOnce();
  } finally {
    link.remove();
  }
});
