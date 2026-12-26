import { expect, it, vi } from "vitest";
import { createBrowserSearchSettings } from "./browser-search-settings.js";
it("waits for loading and saves only after a deliberate selection", async () => {
  const save = vi.fn(async id => id); const settings = createBrowserSearchSettings({ save, report: vi.fn() });
  const select = settings.element.querySelector("select"); expect(select.disabled).toBe(true);
  settings.initialize("baidu"); expect(select.value).toBe("baidu"); expect(save).not.toHaveBeenCalled();
  select.value = "google"; select.dispatchEvent(new Event("change")); expect(select.disabled).toBe(true);
  await vi.waitFor(() => expect(select.disabled).toBe(false)); expect(settings.value()).toBe("google"); expect(save).toHaveBeenCalledWith("google");
});
it("restores the previous provider on failure and clears only its own error on retry", async () => {
  const save = vi.fn().mockRejectedValueOnce(new Error("disk error")).mockResolvedValue("bing");
  const report = vi.fn(), clearError = vi.fn();
  const settings = createBrowserSearchSettings({ save, report, clearError });
  settings.initialize("duckDuckGo"); const select = settings.element.querySelector("select"); select.value = "bing"; select.dispatchEvent(new Event("change"));
  await vi.waitFor(() => expect(select.disabled).toBe(false)); expect(select.value).toBe("duckDuckGo"); expect(settings.value()).toBe("duckDuckGo"); expect(report).toHaveBeenCalledOnce();
  expect(clearError).not.toHaveBeenCalled();
  const error = settings.element.querySelector(".browser-preference-error");
  expect(select.getAttribute("aria-describedby")).toBe(error.id);
  expect(error.textContent).toBe(report.mock.calls[0][0]);
  select.value = "bing";
  select.dispatchEvent(new Event("change"));
  await vi.waitFor(() => expect(settings.value()).toBe("bing"));
  expect(clearError).toHaveBeenCalledWith(report.mock.calls[0][0]);
  expect(error.hidden).toBe(true);
  expect(select.hasAttribute("aria-describedby")).toBe(false);
});

it("ignores a pending provider result after settings have been reloaded", async () => {
  let complete;
  const save = () => new Promise(resolve => { complete = resolve; });
  const report = vi.fn();
  const settings = createBrowserSearchSettings({ save, report });
  settings.initialize();
  const select = settings.element.querySelector("select");
  select.value = "google";
  select.dispatchEvent(new Event("change"));
  settings.initialize("baidu");
  complete("google");
  await Promise.resolve();
  expect(settings.value()).toBe("baidu");
  expect(select.value).toBe("baidu");
  expect(report).not.toHaveBeenCalled();
});

it("previews the encoded address without saving and preserves the previous template on cancel or failure", async () => {
  const previous = "https://old.example/?q={query}";
  const next = "https://new.example/?key={query}";
  const saveTemplate = vi.fn().mockRejectedValueOnce(new Error("disk error")).mockImplementation(async value => value);
  const report = vi.fn(), clearError = vi.fn();
  const settings = createBrowserSearchSettings({ save: vi.fn(), saveTemplate, report, clearError });
  const menu = settings.element.querySelector("details");
  const editor = menu.querySelector(".browser-custom-search-editor");
  const input = editor.querySelector("input");
  const [apply, remove, cancel] = editor.querySelectorAll("button");
  const edit = value => {
    menu.open = true;
    input.value = value;
    input.dispatchEvent(new Event("input"));
  };
  const submit = () => apply.click();
  settings.initialize("google", previous);
  edit(next);
  const preview = new URL(editor.querySelector("output").textContent);
  expect(preview).toMatchObject({ origin: "https://new.example" });
  expect(preview.searchParams.get("key")).toBe("Studio 笔记 + PDF");
  expect(saveTemplate).not.toHaveBeenCalled();
  cancel.click();
  expect(input.value).toBe(previous);
  expect(settings.template()).toBe(previous);

  edit(next);
  submit();
  await vi.waitFor(() => expect(report).toHaveBeenCalledOnce());
  expect(apply.disabled).toBe(false);
  expect(settings.template()).toBe(previous);

  submit();
  await vi.waitFor(() => expect(settings.template()).toBe(next));
  expect(clearError).toHaveBeenCalledWith(report.mock.calls[0][0]);
  expect(saveTemplate).toHaveBeenCalledWith(next);
  remove.click();
  await vi.waitFor(() => expect(settings.template()).toBeNull());
  expect(clearError).toHaveBeenCalledOnce();
  expect(saveTemplate).toHaveBeenLastCalledWith(null);
  expect(settings.value()).toBe("google");
});

it("returns focus to the editor summary without taking it from another control", async () => {
  let complete;
  const saveTemplate = vi.fn(() => new Promise(resolve => { complete = resolve; }));
  const settings = createBrowserSearchSettings({ save: vi.fn(), saveTemplate, report: vi.fn() });
  document.body.append(settings.element);
  try {
    const menu = settings.element.querySelector("details");
    const summary = menu.querySelector("summary");
    const provider = settings.element.querySelector("select");
    const [apply, remove, cancel] = menu.querySelectorAll("button");
    const input = menu.querySelector("input");
    settings.initialize();
    menu.open = true;
    cancel.focus();
    cancel.click();
    expect(document.activeElement).toBe(summary);
    menu.open = true;
    input.value = "https://search.example/?q={query}";
    input.dispatchEvent(new Event("input"));
    apply.focus();
    apply.click();
    complete(input.value);
    await vi.waitFor(() => expect(menu.open).toBe(false));
    expect(document.activeElement).toBe(summary);
    menu.open = true;
    remove.click();
    provider.focus();
    complete(null);
    await vi.waitFor(() => expect(menu.open).toBe(false));
    expect(document.activeElement).toBe(provider);
  } finally { settings.element.remove(); }
});

it("rejects a null save response instead of interpreting it as removal", async () => {
  const report = vi.fn();
  const settings = createBrowserSearchSettings({ save: vi.fn(), saveTemplate: async () => null, report });
  const previous = "https://old.example/?q={query}";
  settings.initialize("bing", previous);
  const input = settings.element.querySelector("input");
  input.value = "https://new.example/?q={query}";
  input.dispatchEvent(new Event("input"));
  settings.element.querySelector("button").click();
  await vi.waitFor(() => expect(report).toHaveBeenCalledOnce());
  expect(settings.template()).toBe(previous);
});

it("keeps the retry button visible after the inline error grows the menu", async () => {
  const saveTemplate = vi.fn().mockRejectedValueOnce(Error("write failed")).mockResolvedValue(null);
  const settings = createBrowserSearchSettings({ save: vi.fn(), saveTemplate, report: vi.fn() });
  settings.initialize("bing", "https://search.example/?q={query}");
  document.body.append(settings.element);
  try {
    const menu = settings.element.querySelector("details");
    const remove = menu.querySelectorAll("button")[1];
    remove.scrollIntoView = vi.fn();
    menu.open = true;
    remove.focus();
    remove.click();
    await vi.waitFor(() => expect(remove.scrollIntoView).toHaveBeenCalledWith({ block: "nearest", inline: "nearest" }));
    expect(document.activeElement).toBe(remove);
    expect(remove.disabled).toBe(false);
    expect(menu.querySelector(".browser-preference-error").hidden).toBe(false);
    remove.click();
    await vi.waitFor(() => expect(menu.open).toBe(false));
    expect(document.activeElement).toBe(menu.querySelector("summary"));
  } finally { settings.element.remove(); }
});
