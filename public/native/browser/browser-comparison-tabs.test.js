import { afterEach, expect, it, vi } from "vitest";
import { getByRole, waitFor } from "@testing-library/dom";
import { setLocale, t } from "../../i18n.js";
import { comparisonSource, createBrowserCompare } from "./browser-compare.js";

const page = { title: "Manual", url: "https://docs.example/guide" };
const group = { id: "local-group", name: "Reference" };
const capture = tab => ({
  tab, page: { ...page, selection: `${tab} passage`, text: "Whole page" },
  documentRevision: tab === "first" ? 2 : 4, capturedAt: "2026-12-27T04:00:00Z",
});

function setup(locale = "en") {
  setLocale(locale);
  const tabs = [{ id: "blank" }, { id: "first", group }, { id: "second", group: { ...group, id: "other" } }, { id: "current" }];
  const peers = tabs.slice(1, 3).map(({ id }) => ({ tab: id, ...page }));
  const readSource = vi.fn(async source => capture(source.tab));
  const prepare = vi.fn();
  const sourcesCurrent = vi.fn(() => true);
  const view = createBrowserCompare({
    capture: capture("current"), peers, getTabs: () => tabs, readSource, sourcesCurrent, prepare,
    setBusy: vi.fn(), isOpen: () => true, onPrepared: vi.fn(),
  });
  document.body.append(view.button, view.panel);
  view.button.click();
  const checkbox = name => getByRole(view.panel, "checkbox", { name });
  const action = name => getByRole(view.panel, "button", { name: t(name) });
  const cards = () => [...view.panel.querySelectorAll("details")];
  return { ...view, tabs, peers, readSource, prepare, sourcesCurrent, checkbox, cards,
    read: action("Read selected tabs"), draft: action("Prepare comparison draft") };
}

afterEach(() => { document.body.replaceChildren(); setLocale("zh-CN"); });

it("separates identical pages and group names by window position without attaching labels to the draft", async () => {
  const view = setup();
  const first = view.checkbox(/Manual .*Tab 2 .*Reference .*docs\.example/);
  const second = view.checkbox(/Manual .*Tab 3 .*Reference .*docs\.example/);
  expect(document.activeElement).toBe(first);
  second.click();
  expect(view.readSource).not.toHaveBeenCalled();
  view.read.click();
  await waitFor(() => expect(view.draft.disabled).toBe(false));
  expect(view.readSource.mock.calls).toEqual([[{ tab: "second", ...page }]]);
  const [current, chosen] = view.cards();
  expect(current.querySelector("summary").textContent).toBe("[1] Manual · Tab 4");
  expect(chosen.querySelector("summary").textContent).toBe("[2] Manual · Tab 3 · Reference");
  chosen.open = true;
  const choice = getByRole(chosen, "checkbox", { name: "Use only selected text · [2] Manual", description: "Tab 3 · Reference" });
  choice.click();
  expect(getByRole(chosen, "textbox", { description: "Tab 3 · Reference" }).value).toBe("second passage");
  view.draft.click();
  const { text: _text, textTruncated: _textTruncated, ...passage } = comparisonSource(capture("second"));
  expect(view.prepare.mock.calls[0][0]).toEqual([comparisonSource(capture("current")), { ...passage, selectionOnly: true }]);
});

it("tracks the original tabs through moves and renames while retaining focus, selection scope and citation order", async () => {
  const view = setup("zh-CN");
  const first = view.checkbox(/标签页 2/);
  view.checkbox(/标签页 3/).click();
  first.click();
  view.read.click();
  await waitFor(() => expect(view.draft.disabled).toBe(false));
  const [, chosen, other] = view.cards();
  chosen.open = true;
  const choice = getByRole(chosen, "checkbox");
  choice.click();
  choice.focus();
  const [moved] = view.tabs.splice(1, 1);
  view.tabs.push({ ...moved, group: { ...group, name: "<新组>" } });
  view.checkSources();
  expect(view.checkbox(/标签页 4 .*<新组>/)).toBe(first);
  expect(first.checked).toBe(true);
  expect(document.activeElement).toBe(choice);
  expect(view.cards()[1]).toBe(chosen);
  expect(chosen.open && choice.checked).toBe(true);
  expect(chosen.querySelector("summary").textContent).toContain("[2] Manual · 标签页 4 · <新组>");
  expect(other.querySelector("summary").textContent).toBe("[3] Manual · 标签页 2 · Reference");
  expect(view.readSource.mock.calls.map(([source]) => source.tab)).toEqual(["first", "second"]);
  view.draft.click();
  expect(view.prepare.mock.calls[0][0].map(source => source.selection)).toEqual(["current passage", "first passage", "second passage"]);
});

it("removes obsolete positions on reopen and still invalidates an unavailable reviewed page", async () => {
  const view = setup();
  const peer = view.checkbox(/Tab 2/);
  peer.click();
  view.read.click();
  await waitFor(() => expect(view.draft.disabled).toBe(false));
  view.collapse();
  view.tabs.splice(0, 1);
  view.button.click();
  expect(view.checkbox(/Tab 1/)).toBe(peer);
  expect(view.cards()[1].querySelector("summary").textContent).toContain("Tab 1");
  view.tabs.shift();
  view.sourcesCurrent.mockReturnValue(false);
  expect(view.checkSources()).toBe(false);
  expect(view.checkbox(/Browser tab is no longer available/)).toBe(peer);
  expect(view.cards()).toHaveLength(0);
  expect(view.draft.disabled).toBe(true);
  expect(getByRole(view.panel, "status").textContent).toContain("A selected tab changed");
});
