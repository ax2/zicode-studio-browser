import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, getByRole, waitFor } from "@testing-library/dom";
import { setLocale } from "../../i18n.js";
import { createBrowserModelAssistant } from "./browser-model-assistant.js";
import { browserComparisonPrompt } from "./browser-chat-draft.js";
import { browserTranslationPrompt } from "./browser-translation.js";

const studio = { provider: "studio", modelId: "guide", fingerprint: "s" };
const local = { provider: "app-local", modelId: "guide", fingerprint: "l" };
const snapshot = model => ({
  effectiveBrowserModel: model, models: [studio, local], browser: model, revision: model.fingerprint,
});
let assistant;
afterEach(() => {
  assistant?.dispose();
  document.body.replaceChildren();
  setLocale("zh-CN");
});

async function setup({ model = studio, shared = true, translationSource } = {}) {
  setLocale("en");
  const question = document.createElement("textarea");
  question.value = "Original question";
  const prompt = vi.fn(() => question.value);
  const verifyPage = vi.fn(), verifyComparison = vi.fn();
  const actions = {
    shared, autoLoad: () => true, load: vi.fn(async () => snapshot(model)),
    save: vi.fn(async selection => snapshot(selection.provider === local.provider ? local : studio)),
    ask: vi.fn(async () => ({ text: "Existing answer", model })),
  };
  assistant = createBrowserModelAssistant({
    actions, question, prompt, translationSource, verifyPage, verifyComparison,
    isCurrent: () => true, setBusy: vi.fn(),
  });
  const { element, compare } = assistant;
  element.append(compare.button, compare.notice);
  document.body.append(question, element);
  const button = name => getByRole(element, "button", { name });
  const select = getByRole(element, "combobox", { name: "Browser model" });
  const send = button("Send page and ask");
  const answer = element.querySelector("textarea[readonly]");
  await waitFor(() => expect(send.disabled).toBe(false));
  return { element, question, prompt, actions, verifyPage, verifyComparison, button, compare, select, send, answer };
}

it.each([
  ["Studio", studio, 4000], ["app-local", local, 65536],
])("uses the %s UTF-16 limit on the final prompt, preserving the answer and a usable model", async (_, model, limit) => {
  const { element, question, prompt, actions, verifyPage, select, send, answer } = await setup({ model });
  send.click();
  await waitFor(() => expect(answer.value).toBe("Existing answer"));
  const exact = `${"中".repeat(limit - 2)}🧭`;
  expect(exact.length).toBe(limit);
  fireEvent.input(question, { target: { value: "Follow up" } });
  prompt.mockReturnValueOnce(`${exact}!`);
  send.focus();
  send.click();
  await waitFor(() => expect(element.textContent).toContain("Shorten your question"));
  expect(element.textContent).toContain(`${limit + 1} / ${limit}`);
  expect(question.value).toBe("Follow up");
  expect(answer.value).toBe("Existing answer");
  expect(select.disabled).toBe(false);
  expect(send.disabled).toBe(false);
  expect(document.activeElement).toBe(send);
  expect(verifyPage).toHaveBeenCalledOnce();
  expect(actions.ask).toHaveBeenCalledOnce();
  setLocale("zh-CN");
  expect(element.textContent).toContain("缩短问题");
  setLocale("en");
  prompt.mockReturnValueOnce(exact);
  send.click();
  await waitFor(() => expect(actions.ask).toHaveBeenCalledTimes(2));
  expect(actions.ask.mock.calls[1][0]).toMatchObject({ prompt: exact, confirmed: true, expectedModelFingerprint: model.fingerprint });
  expect(actions.load).toHaveBeenCalledOnce();
  expect(verifyPage).toHaveBeenCalledTimes(2);
  expect(element.textContent).not.toContain("Shorten your question");
});

it("keeps the Pi byte limit even when the provider happens to be called app-local", async () => {
  const { prompt, actions, verifyPage, send, element } = await setup({ model: local, shared: false });
  const exact = "🧭".repeat(65536);
  prompt.mockReturnValueOnce(`${exact}a`);
  send.click();
  await waitFor(() => expect(element.textContent).toContain("This request exceeds the model input limit."));
  expect(verifyPage).not.toHaveBeenCalled();
  expect(actions.ask).not.toHaveBeenCalled();
  prompt.mockReturnValueOnce(exact);
  send.click();
  await waitFor(() => expect(actions.ask).toHaveBeenCalledOnce());
  expect(actions.ask.mock.calls[0][0].prompt).toBe(exact);
});

it("measures the summary and translation instructions as well as the page", async () => {
  const source = { text: "译".repeat(3900), scope: "page", url: "https://guide.test/" };
  const { element, prompt, actions, verifyPage, button } = await setup({ translationSource: source });
  const summary = button("Send page and summarize");
  prompt.mockReturnValueOnce("文".repeat(4001));
  summary.click();
  await waitFor(() => expect(element.textContent).toContain("4001 / 4000"));
  expect(prompt).toHaveBeenCalledWith(true);
  const language = getByRole(element, "combobox", { name: "Target language" });
  language.value = "ja";
  const message = browserTranslationPrompt(source, "ja");
  expect(message.length).toBeGreaterThan(4000);
  button("Send page text to translate").click();
  await waitFor(() => expect(element.textContent).toContain(`${message.length} / 4000`));
  expect(language.value).toBe("ja");
  expect(verifyPage).not.toHaveBeenCalled();
  expect(actions.ask).not.toHaveBeenCalled();
});

it("rechecks the reviewed comparison after a choice or refresh without re-reading or automatically sending it", async () => {
  const { actions, verifyComparison, compare, select, button } = await setup();
  const sources = [{ text: "甲".repeat(2000) }, { text: "乙".repeat(2000) }];
  const reviewed = browserComparisonPrompt(sources);
  compare.setSources(sources);
  expect(compare.button.disabled).toBe(true);
  expect(compare.notice.hidden).toBe(false);
  compare.button.click();
  expect(verifyComparison).not.toHaveBeenCalled();
  fireEvent.change(select, { target: { value: JSON.stringify([local.provider, local.modelId]) } });
  await waitFor(() => expect(compare.button.disabled).toBe(false));
  expect(compare.notice.hidden).toBe(true);
  compare.setSources(sources);
  expect(actions.ask).not.toHaveBeenCalled();
  button("Refresh shared models").click();
  await waitFor(() => expect(select.disabled).toBe(false));
  expect(compare.button.disabled).toBe(true);
  expect(compare.notice.hidden).toBe(false);
  expect(verifyComparison).not.toHaveBeenCalled();
  actions.load.mockResolvedValueOnce(snapshot(local));
  button("Refresh shared models").click();
  await waitFor(() => expect(compare.button.disabled).toBe(false));
  expect(compare.notice.hidden).toBe(true);
  compare.button.click();
  await waitFor(() => expect(actions.ask).toHaveBeenCalledOnce());
  expect(verifyComparison).toHaveBeenCalledOnce();
  expect(actions.ask.mock.calls[0][0]).toMatchObject({ prompt: reviewed, expectedModelFingerprint: local.fingerprint });
  compare.setSources(undefined);
  expect(compare.notice.hidden).toBe(true);
});

it("drops a stale comparison warning until a model is available again", async () => {
  const { actions, compare, select, button } = await setup();
  const reviewed = [{ text: "A".repeat(4000) }, { text: "B" }];
  compare.setSources(reviewed);
  expect(compare.notice.hidden).toBe(false);
  actions.load.mockRejectedValueOnce(Error("module_model_config_changed"));
  button("Refresh shared models").click();
  await waitFor(() => expect(assistant.element.textContent).toContain("Model configuration changed."));
  expect(compare.notice.hidden).toBe(true);
  expect(compare.button.disabled).toBe(true);
  button("Refresh shared models").click();
  await waitFor(() => expect(select.disabled).toBe(false));
  expect(compare.notice.hidden).toBe(false);
  expect(compare.button.disabled).toBe(true);
  expect(actions.ask).not.toHaveBeenCalled();
});

it("still invalidates a genuinely stale configuration on an in-budget request", async () => {
  const { actions, select, send, element } = await setup();
  actions.ask.mockRejectedValueOnce(Error("module_model_config_changed"));
  send.click();
  await waitFor(() => expect(element.textContent).toContain("Model configuration changed."));
  expect(select.disabled).toBe(true);
  expect(send.disabled).toBe(true);
  expect(actions.ask).toHaveBeenCalledOnce();
});
