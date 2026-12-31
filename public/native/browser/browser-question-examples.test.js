import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { getLocale, setLocale } from "../../i18n.js";
import { showBrowserCapture } from "./browser-capture-preview.js";

const locale = getLocale();
afterEach(() => {
  document.body.replaceChildren();
  setLocale(locale);
});

function open(value = "", prepare = vi.fn()) {
  setLocale("en");
  const host = document.createElement("aside");
  document.body.append(host);
  const questionDraft = { value, remember: vi.fn(), clear: vi.fn() };
  const model = { provider: "local", modelId: "test", name: "Test", fingerprint: "offline" };
  const actions = {
    autoLoad: () => true,
    load: vi.fn(async () => ({ revision: "test", effectiveBrowserModel: model })),
    ask: vi.fn(async () => ({ text: "Example answer", model })),
    save: vi.fn(),
  };
  const page = {
    title: "Manual", url: "https://docs.example/", text: "Private fixture body", selection: "A short passage",
    links: [{ label: "Attachment", url: "https://reading.example/" }],
  };
  const panel = showBrowserCapture({ tab: "manual", documentRevision: 2, page }, vi.fn(), prepare,
    undefined, undefined, false, { host, trigger: document.createElement("button"), modelActions: actions, questionDraft });
  const ui = within(panel);
  const question = ui.getByRole("textbox", { name: "Question about this page" });
  const button = name => ui.getByRole("button", { name });
  return { panel, ui, question, questionDraft, button, actions, prepare };
}

it.each([["Explain", "main idea"], ["Extract facts", "units"]])("inserts %s into the editable question and waits for explicit sharing", async (name, phrase) => {
  const { ui, button, question, questionDraft, actions, prepare } = open();
  const only = ui.getByRole("checkbox", { name: "Use only selected text for AI and Chat drafts" });
  only.click();
  ui.getByText(/Page links/).click();
  const links = ui.getByRole("checkbox", { name: /Include links/ });
  links.click();
  const ask = button("Send selection and ask");
  expect(ask.disabled).toBe(true);
  const insert = within(ui.getByRole("group", { name: "Insert question" })).getByRole("button", { name });
  const preview = insert.title;
  expect(preview).toContain(phrase);
  insert.click();
  expect(document.activeElement).toBe(question);
  expect(question.value).toBe(preview);
  expect(question.value).not.toContain("passage");
  expect(questionDraft.remember.mock.lastCall[0]).toBe(preview);
  expect(links.checked && only.checked).toBe(true);
  expect(prepare).not.toHaveBeenCalled();
  expect(actions.save).not.toHaveBeenCalled();
  expect(ui.queryByRole("group", { name: "Insert question" })).toBeNull();
  await waitFor(() => expect(ask.disabled).toBe(false));
  expect(actions.ask).not.toHaveBeenCalled();
  const edited = `${preview} In three lines.`;
  fireEvent.input(question, { target: { value: edited } });
  fireEvent.click(insert);
  expect(question.value).toBe(edited);
  ask.click();
  await waitFor(() => expect(actions.ask).toHaveBeenCalledOnce());
  const { prompt } = actions.ask.mock.calls[0][0];
  expect(prompt).toContain(edited);
  expect(prompt).toContain("A short passage");
  expect(prompt).not.toContain("Private fixture body");
  expect(prompt).not.toContain("Attachment");
});

it("protects restored questions, including whitespace, and uses the current locale only for new inserts", () => {
  const { panel, question, ui, button, questionDraft } = open("Already edited");
  expect(ui.queryByRole("button", { name: "Explain" })).toBeNull();
  expect(question.value).toBe("Already edited");
  fireEvent.input(question, { target: { value: "   " } });
  expect(ui.queryByRole("button", { name: "Explain" })).toBeNull();
  fireEvent.input(question, { target: { value: "" } });
  setLocale("zh-CN");
  panel.refreshBrowserCaptureLanguage();
  const insert = button("提取要点");
  expect(insert.title).toContain("单位");
  insert.click();
  const saved = question.value;
  expect(saved).toBe(insert.title);
  setLocale("en");
  panel.refreshBrowserCaptureLanguage();
  expect(question.value).toBe(saved);
  expect(questionDraft.remember.mock.lastCall[0]).toBe(saved);
});

it.each(["cancel", "failure"])("blocks inserts during draft preparation and restores them after %s", async outcome => {
  const pending = Promise.withResolvers();
  const { button, ui, question, questionDraft } = open("", () => pending.promise);
  const insert = button("Explain");
  button("Prepare summary draft").click();
  expect(insert.disabled).toBe(true);
  fireEvent.click(insert);
  expect(question.value).toBe("");
  expect(questionDraft.remember).not.toHaveBeenCalled();
  if (outcome === "cancel") {
    button("Cancel draft preparation").click();
    pending.resolve();
  } else {
    pending.reject(new Error("Draft failed"));
    await ui.findByText("Draft failed");
  }
  expect(insert.disabled).toBe(false);
  insert.click();
  expect(question.value).toBe(insert.title);
});
