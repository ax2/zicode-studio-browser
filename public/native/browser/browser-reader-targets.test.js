import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, expect, it, vi } from "vitest";
import { showBrowserReader } from "./browser-reader.js";

const url = "https://docs.example/guide?day=2";
const filename = "src-tauri/src/browser/reader.js";
const extractor = readFileSync(filename, "utf8");
const show = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "showModal");

function extract(html) {
  const doc = document.implementation.createHTMLDocument("Guide");
  doc.body.innerHTML = `<main>${html}</main>`;
  for (const node of doc.body.querySelectorAll("*")) node.getClientRects = () => [{}];
  Object.defineProperty(doc, "baseURI", { value: url });
  return runInNewContext(extractor, { document: doc, NodeFilter, URL, location: { href: url } },
    { filename, timeout: 500 });
}

function openReader(article) {
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true, value() { this.open = true; },
  });
  const navigate = vi.fn();
  showBrowserReader(article, vi.fn(), {}, navigate);
  const root = document.querySelector(".browser-reader-dialog");
  const link = text => Array.from(root.querySelectorAll("article button")).find(node => node.textContent === text);
  const back = root.querySelector("header button");
  return { root, link, back, navigate };
}

afterEach(() => {
  document.querySelector(".browser-reader-dialog")?.remove();
  if (show) Object.defineProperty(HTMLDialogElement.prototype, "showModal", show);
  else delete HTMLDialogElement.prototype.showModal;
});

it.each(["#", "#top", "#ToP", "#%54oP"])("returns from %s to the article heading and back to its source", fragment => {
  const page = extract(`<h1>Walking route</h1><p><a href="${fragment}">Up</a></p>`);
  const { root, link, back, navigate } = openReader({ ...page, url: `${url}#start` });
  const region = root.querySelector(".browser-reader-scroll");
  region.scrollTop = 735;
  link("Up").click();
  expect(navigate).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(root.querySelector("article h1"));
  expect(region.scrollTop).toBe(0);
  back.click();
  expect(document.activeElement).toBe(link("Up"));
  expect(region.scrollTop).toBe(735);
  expect(back.hidden).toBe(true);
});

it.each([
  ["top", "top"], ["%74op", "top"], ["a%20b", "a%20b"], ["%ZZ", "%ZZ"],
])("prefers a matching chapter for #%s over a decoded id or the start", (fragment, id) => {
  const page = extract(`<p><a href="#${fragment}">Go</a></p>
    <h2 id="a b">Other</h2><h2 id="${id}">Target</h2>`);
  const { root, link, navigate } = openReader(page);
  link("Go").click();
  expect(document.activeElement).toBe(root.querySelectorAll("h2")[1]);
  expect(navigate).not.toHaveBeenCalled();
});

it.each([url, `${url}#missing`, `${url}#%FF`, `${url}#%2574op`, `${url}#TOPIC`,
  "https://docs.example/guide?day=3#top", "https://docs.example/other#", "https://elsewhere.example/#top",
])("retains normal navigation for %s", destination => {
  const page = extract(`<h2 id="top">Part</h2><p><a href="${destination}">Visit</a></p>`);
  const { link, back, navigate } = openReader(page);
  link("Visit").click();
  expect(navigate).toHaveBeenCalledExactlyOnceWith(destination, expect.objectContaining({ source: url }));
  expect(back.hidden).toBe(true);
});

it("keeps a linked title and the original title target in a single visible heading", () => {
  const page = extract(`
    <h1 id="start">📘 <a href="#part">Go <em>there</em></a></h1>
    <h2 id="part">Schedule</h2>
    <p><a href="#start">Top</a></p>`);
  const { root, link, back, navigate } = openReader(page);
  expect(page.title).toBe("📘 Go there");
  expect(root.querySelectorAll("article h1, article h2")).toHaveLength(2);
  expect(root.querySelector("article h1").textContent).toBe(page.title);
  expect(link("Go there")?.title).toBe(`${url}#part`);
  link("Go there").click();
  expect(document.activeElement).toBe(root.querySelector("h2"));
  link("Top").click();
  expect(document.activeElement).toBe(root.querySelector("h1"));
  back.click();
  expect(document.activeElement).toBe(link("Top"));
  back.click();
  expect(document.activeElement).toBe(link("Go there"));
  expect(navigate).not.toHaveBeenCalled();
});

it("preserves a title target without inline links, and a title link without a target", () => {
  const top = extract('<h1 id="top">Plan</h1><p><a href="#top">Up</a></p>');
  expect(top.blocks[0]).toMatchObject({ kind: "h1", text: "Plan", fragment: "top" });
  const nested = extract('<h1><a href="/guide">Guide</a></h1><p>Text</p>');
  expect(nested.blocks[0].links).toEqual([{ start: 0, end: 5, url: "https://docs.example/guide" }]);
});

it("keeps the previous shape for a plain heading and renders later headings as body content", () => {
  const page = extract("<h1>Opening</h1><p>Text</p><h1>Opening</h1>");
  expect(page.blocks.map(block => block.kind)).toEqual(["paragraph", "h1"]);
  const { root } = openReader(page);
  expect(root.querySelectorAll("article h1")).toHaveLength(1);
  expect(root.querySelector("article h2").textContent).toBe("Opening");
});

it("resolves an encoded section fragment to the first included block, never a hidden or menu node", () => {
  const page = extract(`
    <p><a href="#%E5%9C%B0%E5%9B%BE">Map</a></p>
    <section id="地图">
      <nav>Skip</nav><h2 hidden>Private</h2>
      <div><h2><em>Route</em></h2></div><p>Walking times</p>
    </section>`);
  expect(page.blocks.map(block => block.text)).toEqual(["Map", "Route", "Walking times"]);
  expect(page.blocks.map(block => block.fragment)).toEqual([undefined, "地图", undefined]);
  const { root, link, navigate } = openReader(page);
  link("Map").click();
  expect(document.activeElement).toBe(root.querySelector("h2"));
  expect(navigate).not.toHaveBeenCalled();
});

it.each([
  '<menu><li><a href="/settings">Settings</a></li></menu>',
  '<div role="menu"><a role="menuitem" href="/settings">Settings</a></div>',
  '<div role="menubar"><a role="menuitem" href="/settings">Settings</a></div>',
])("anchors a section to its first article block after %s", menu => {
  const page = extract(`
    <p><a href="#route">Route</a></p>
    <section id="route">${menu}<h2>River walk</h2></section>`);
  expect(page.blocks.map(block => block.text)).toEqual(["Route", "River walk"]);
  const { root, link, navigate } = openReader(page);
  link("Route").click();
  expect(document.activeElement).toBe(root.querySelector("h2"));
  expect(navigate).not.toHaveBeenCalled();
});

it("does not move an ambiguous outer target onto a later paragraph", () => {
  const page = extract(`
    <section id="outer"><h2 id="explicit">Part</h2><p>Text</p></section>
    <section id="parent"><div id="inner"><p>First</p></div><p>Later</p></section>
    <div id="alone"><ul><li>One</li><li>Two</li></ul></div>`);
  expect(page.blocks.map(block => block.fragment)).toEqual([
    "explicit", undefined, "inner", undefined, "alone", undefined,
  ]);
});

it("does not reuse hidden duplicate, oversized or excluded IDs", () => {
  const page = extract(`
    <section hidden id="duplicate">Not shown</section><section id="duplicate"><p>A</p></section>
    <div id="${"x".repeat(513)}"><p>B</p></div>
    <nav id="menu">Skip this</nav><p>C</p>`);
  expect(page.blocks.map(block => block.text)).toEqual(["A", "B", "C"]);
  expect(page.blocks.every(block => !block.fragment)).toBe(true);
});

it.each(["#absent", "/other#section", "?day=3#section"])("uses normal navigation for %s", href => {
  const { link, navigate } = openReader(extract(`
    <p><a href="${href}">Visit</a></p><section id="section"><p>Here</p></section>`));
  link("Visit").click();
  expect(navigate).toHaveBeenCalledOnce();
  expect(navigate.mock.calls[0][0]).toBe(new URL(href, url).href);
});

it("preserves link filtering and the shared 128 link budget including title links", () => {
  const page = extract(`
    <h1><a href="#one">Start</a></h1><h2 id="one">Details</h2>
    <p><a href="javascript:void(0)">Ignored</a>${'<a href="/guide">Visit</a>'.repeat(130)}</p>`);
  expect(page.blocks.flatMap(block => block.links ?? [])).toHaveLength(128);
  expect(page.blocks.at(-1).text).toContain("Ignored");
  expect(page.blocks.at(-1).links).toHaveLength(127);
});

it("retains extraction limits with a linked heading and clips only at complete UTF-16 positions", () => {
  const prefix = "a".repeat(63995);
  const page = extract(`<h1 id="top">Plan</h1><p><a href="#top">${prefix}📘tail</a></p>`);
  expect(page.truncated).toBe(true);
  expect(page.blocks[1].text).toBe(prefix);
  expect(page.blocks[1].links[0].end).toBe(prefix.length);
  const many = extract(`<h1 id="top">Plan</h1>${"<p>More</p>".repeat(401)}`);
  expect(many.truncated).toBe(true);
  expect(many.blocks).toHaveLength(400);
});
