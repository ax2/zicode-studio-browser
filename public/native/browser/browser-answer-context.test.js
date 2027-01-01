import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, getByRole, waitFor } from "@testing-library/dom";
import { setLocale } from "../../i18n.js";
import { createBrowserModelAssistant } from "./browser-model-assistant.js";

const model = { provider: "test", modelId: "1", name: "Open", supportsImages: true };
const other = { ...model, modelId: "2", name: "Next" };
let assistant;
afterEach(() => {
  assistant?.dispose();
  document.body.replaceChildren();
  setLocale("zh-CN");
});

async function setup(options = {}) {
  setLocale("en");
  const question = document.createElement("textarea");
  question.value = "  How many?  ";
  const scope = document.createElement("input");
  scope.type = "checkbox";
  const snapshot = { revision: "v1", models: [model, other], effectiveBrowserModel: model };
  const actions = {
    autoLoad: () => true, load: async () => snapshot,
    save: async browser => ({ ...snapshot, browser, effectiveBrowserModel: other }),
    ask: vi.fn(async () => ({ text: "Twelve", model, usage: { totalTokens: 38 } })),
    cancel: vi.fn(),
  };
  const save = vi.fn(async () => ({}));
  assistant = createBrowserModelAssistant({
    actions, question, selectionScope: scope, isCurrent: () => true, setBusy: vi.fn(),
    prompt: summary => summary ? "Summary" : question.value.trim(), artifacts: { save }, ...options,
  });
  const el = assistant.element;
  document.body.append(question, scope, el);
  const button = name => getByRole(el, "button", { name });
  const answer = el.querySelector("textarea[readonly]");
  const context = () => document.getElementById(answer.getAttribute("aria-describedby"));
  await waitFor(() => expect(button("Send page and ask").disabled).toBe(false));
  return { el, actions, question, scope, answer, context, button, save };
}

it("retains the successful question and scope during edits, timeout, cancellation and save", async () => {
  const note = vi.fn();
  const writer = (_isOpen, result) => ({ notebooks: async () => [], save: () => note(result) });
  const { actions, question, scope, answer, context, button, save } = await setup({
    notes: { capture: { page: { title: "Test" } }, writer },
  });
  scope.click();
  button("Send selection and ask").click();
  await waitFor(() => expect(answer.value).toBe("Twelve"));
  expect(context().textContent).toContain("Page analysis · Selected text");
  expect(context().textContent).toContain("How many?");
  expect(context().textContent).toContain("test / Open · 38 tokens");
  const original = context().textContent;
  fireEvent.input(question, { target: { value: "What topics?" } });
  scope.click();
  actions.ask.mockRejectedValueOnce(Error("module_model_request_timeout"));
  button("Send page and ask").click();
  await waitFor(() => expect(assistant.element.textContent).toContain("timed out"));
  expect(context().textContent).toBe(original);
  const pending = Promise.withResolvers();
  actions.ask.mockReturnValueOnce(pending.promise);
  button("Send page and summarize").click();
  expect(context().textContent).toBe(original);
  button("Cancel model request").click();
  pending.resolve({ text: "Late", model: other });
  await waitFor(() => expect(assistant.element.textContent).toContain("request cancelled"));
  expect(context().textContent).toBe(original);
  expect(answer.value).toBe("Twelve");
  button("Save analysis to Artifacts").click();
  await waitFor(() => expect(save).toHaveBeenCalledOnce());
  expect(save).toHaveBeenCalledWith(expect.objectContaining({
    text: "Twelve", kind: "analysis", question: "How many?", selectionOnly: true, model,
  }));
  button("Save analysis to Notes").click();
  await waitFor(() => expect(button("Save analysis to notebook").disabled).toBe(false));
  button("Save analysis to notebook").click();
  await waitFor(() => expect(note).toHaveBeenCalledOnce());
  expect(note.mock.calls[0][0]).toBe(save.mock.calls[0][0]);
  expect(actions.ask).toHaveBeenCalledTimes(3);
  expect(actions.cancel).toHaveBeenCalledOnce();
});

it("records inputs before verification and clears them on replacement or a model switch", async () => {
  const pending = Promise.withResolvers();
  const { el, question, actions, scope, answer, context, button } = await setup({ verifyPage: () => pending.promise });
  question.value = "Open";
  button("Send page and ask").click();
  scope.click();
  question.value = "Other";
  pending.resolve();
  await waitFor(() => expect(answer.value).toBe("Twelve"));
  expect(context().textContent).toContain("Page analysis · Page content");
  expect(context().textContent).not.toContain("Other");
  setLocale("zh-CN");
  expect(context().textContent).toContain("网页分析 · 网页内容");
  expect(context().textContent).toContain("原问题");
  expect(context().textContent).toContain("test / Open · 38 Token");
  expect(context().querySelector(".browser-answer-question bdi").textContent).toBe("Open");
  setLocale("en");
  actions.ask.mockResolvedValueOnce({ text: "New summary", model });
  button("Send selection and summarize").click();
  await waitFor(() => expect(answer.value).toBe("New summary"));
  expect(context().textContent).toContain("Page summary · Selected text");
  expect(context().textContent).not.toMatch(/Original question|tokens/);
  const select = getByRole(el, "combobox");
  fireEvent.change(select, { target: { value: JSON.stringify(["test", "2"]) } });
  await waitFor(() => expect(answer.hidden).toBe(true));
  expect(el.textContent).not.toContain("Page summary");
  expect(answer.hasAttribute("aria-describedby")).toBe(false);
});

it.each(["page", "selection"])("keeps the original %s translation scope and target independently of draft controls", async scope => {
  const { el, context, answer, button, scope: input } = await setup({
    translationSource: { text: "test", scope, truncated: scope === "selection" },
  });
  if (scope === "page") input.click();
  const language = getByRole(el, "combobox", { name: "Target language" });
  language.value = "ja";
  button(scope === "page" ? "Send page text to translate" : "Send selection to translate").click();
  await waitFor(() => expect(answer.value).toBe("Twelve"));
  language.value = "fr";
  const result = context().textContent;
  expect(result).toContain(scope === "page" ? "Page translation · Page content" : "Page translation · Selected text");
  expect(result.includes("Partial capture")).toBe(scope === "selection");
  expect(result).toContain("Japanese · test / Open");
  expect(result).not.toMatch(/French|How many/);
  setLocale("zh-CN");
  expect(context().textContent).toContain("日语 · test / Open");
});

it("keeps literal long questions available without expanding them on every reply", async () => {
  const { question, context, answer, button } = await setup();
  const literal = `<img> $&\n${"文".repeat(4900)}\nLast line`;
  question.value = literal;
  button("Send page and ask").click();
  await waitFor(() => expect(answer.value).toBe("Twelve"));
  const details = context().querySelector("details");
  expect(details.open).toBe(false);
  expect(details.querySelector("summary").textContent).toContain("Original question");
  expect(details.querySelector("img")).toBeNull();
  details.querySelector("summary").click();
  expect(details.open).toBe(true);
  expect(details.querySelector("p").textContent).toBe(literal);
  setLocale("zh-CN");
  expect(details.querySelector("summary").textContent).toContain("原问题");
  expect(details.open).toBe(true);
  expect(details.querySelector("p").textContent).toBe(literal);
});

it("does not attach a single-page question or scope to comparisons and images", async () => {
  const { el, context, answer, button, scope, actions } = await setup({ verifyComparison: vi.fn() });
  scope.click();
  el.append(assistant.compare.button);
  assistant.compare.setSources([{ title: "First", url: "https://one.test" }, { title: "Second", url: "https://two.test" }]);
  assistant.compare.button.click();
  await waitFor(() => expect(answer.value).toBe("Twelve"));
  expect(context().textContent).toContain("Web page comparison");
  expect(context().textContent).not.toMatch(/Selected text|Page content|How many/);
  const preview = { source: { url: "https://one.test/image" }, pageUrl: "https://one.test", pngBase64: "AA==" };
  await assistant.reviewImage(async () => preview);
  actions.ask.mockResolvedValueOnce({ text: "Image answer", model });
  button("Send only this image").click();
  await waitFor(() => expect(answer.value).toBe("Image answer"));
  expect(context().textContent).toContain("Image analysis");
  expect(context().textContent).not.toMatch(/Selected text|Page content|How many|comparison/);
});
