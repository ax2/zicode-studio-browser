import { afterEach, expect, it, vi } from "vitest";
import { getByRole, waitFor } from "@testing-library/dom";
import { setLocale, t } from "../../i18n.js";
import { createBrowserCompare } from "./browser-compare.js";

const peer = { tab: "peer", title: "Read selected tabs", url: "https://docs.example/guide" };
const source = tab => ({
  tab, capturedAt: "2026-12-27T03:50:00Z", documentRevision: 1,
  page: { title: tab === "peer" ? peer.title : "Current", url: peer.url, selection: "Quote 原话", text: "Selected text\n正文" },
});

function setup(read = async () => source("peer"), peers = [peer]) {
  setLocale("zh-CN");
  const prepare = vi.fn();
  const readSource = vi.fn(read);
  const view = createBrowserCompare({
    peers, capture: source("current"), readSource, prepare, isOpen: () => true, onPrepared: vi.fn(), setBusy: vi.fn(),
    getTabs: () => [{ id: "current" }, { id: "peer", group: { name: "Close" } }],
  });
  document.body.append(view.button, view.panel);
  view.button.click();
  const action = name => getByRole(view.panel, "button", { name: t(name) });
  function change(language) {
    setLocale(language);
    view.checkSources?.();
  }
  return { ...view, prepare, readSource, action, change };
}

afterEach(() => { document.body.replaceChildren(); setLocale("zh-CN"); });

it("keeps the empty comparison disclosure and its accessible heading in the chosen language", () => {
  const view = setup(undefined, []);
  view.change("en");
  expect(view.button.textContent).toBe("Compare open tabs");
  expect(getByRole(document.body, "group", { name: "Compare open tabs" })).toBe(view.panel);
  expect(view.panel.querySelector("p").textContent).toBe("Open another web page before comparing tabs.");
  expect(document.activeElement).toBe(view.panel.querySelector("p"));
});

it("relabels an open review without translating page data, losing a range or preparing a draft", async () => {
  const view = setup();
  const chosen = getByRole(view.panel, "checkbox", { name: /Read selected tabs · 标签页 2 · Close/ });
  chosen.click();
  view.action("Read selected tabs").click();
  await waitFor(() => expect(view.action("Prepare comparison draft").disabled).toBe(false));
  const [current, other] = view.panel.querySelectorAll("details");
  current.open = other.open = true;
  const choice = getByRole(other, "checkbox");
  choice.click();
  const content = getByRole(current, "textbox");
  const selected = getByRole(other, "textbox");
  content.focus();
  const start = content.value.indexOf("Quote");
  content.setSelectionRange(start, start + 5, "backward");
  content.scrollTop = 25;
  view.change("en");
  expect(getByRole(view.panel, "group", { name: "Other loaded tabs" }).contains(chosen)).toBe(true);
  expect(chosen.checked && choice.checked && other.open).toBe(true);
  expect(chosen.labels[0].textContent).toContain("Read selected tabs · Tab 2 · Close");
  expect(getByRole(other, "checkbox", { name: "Use only selected text · [2] Read selected tabs" })).toBe(choice);
  expect(choice.labels[0].textContent).toBe("Use only selected text");
  expect(other.querySelector("summary").textContent).toBe("[2] Read selected tabs · Tab 2 · Close · Selected text");
  expect(other.textContent).toContain("Captured at · 2026-12-27T03:50:00Z");
  expect(getByRole(other, "textbox", { name: "Comparison source text" })).toBe(selected);
  expect(selected.value).toBe("Quote 原话");
  expect(getByRole(view.panel, "status").textContent).toBe("Review the sources, then prepare an unsent draft.");
  expect(content.value).toBe("Selected text\nQuote 原话\n\nSelected text\n正文");
  expect(content.value.slice(content.selectionStart, content.selectionEnd)).toBe("Quote");
  expect(content.selectionDirection).toBe("backward");
  expect(content.scrollTop).toBe(25);
  expect(document.activeElement).toBe(content);
  view.change("zh-CN");
  expect(content.value).toBe("选中文字\nQuote 原话\n\nSelected text\n正文");
  expect([content.selectionStart, content.selectionEnd]).toEqual([start, start + 5]);
  expect(getByRole(other, "checkbox", { name: "只使用选中文字 · [2] Read selected tabs" })).toBe(choice);
  expect(view.readSource).toHaveBeenCalledOnce();
  expect(view.prepare).not.toHaveBeenCalled();
  view.action("Prepare comparison draft").click();
  expect(view.prepare.mock.calls[0][0][1]).toMatchObject({ tab: "peer", title: peer.title, selectionOnly: true, selection: "Quote 原话" });
});

it("switches language while reading and preserves cancellation, retry and later errors", async () => {
  const view = setup(vi.fn().mockImplementationOnce(() => new Promise(() => {}))
    .mockRejectedValueOnce(new Error("Example read failed")).mockResolvedValue(source("peer")));
  const box = getByRole(view.panel, "checkbox");
  const status = getByRole(view.panel, "status");
  box.click();
  view.action("Read selected tabs").click();
  view.change("en");
  expect(status.textContent).toBe("Reading selected tabs…");
  expect(document.activeElement).toBe(view.action("Cancel comparison"));
  view.action("Cancel comparison").click();
  expect(document.activeElement).toBe(view.action("Read selected tabs"));
  view.change("zh-CN");
  expect(status.textContent).toBe(t("Comparison cancelled. Your selections are kept."));
  expect(box.checked).toBe(true);
  view.action("Read selected tabs").click();
  await waitFor(() => expect(status.textContent).toBe("Example read failed"));
  view.change("en");
  expect(status.textContent).toBe("Example read failed");
  view.action("Read selected tabs").click();
  await waitFor(() => expect(view.action("Prepare comparison draft").disabled).toBe(false));
  expect(view.readSource).toHaveBeenCalledTimes(3);
  expect(view.prepare).not.toHaveBeenCalled();
});
