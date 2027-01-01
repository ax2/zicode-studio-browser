import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, waitFor } from "@testing-library/dom";
import { getLocale, setLocale, t } from "../../i18n.js";
import { showBrowserCapture } from "./browser-capture-preview.js";
import { createBrowserModelAssistant } from "./browser-model-assistant.js";

const initialLocale = getLocale();
const first = { provider: "Demo", modelId: "a", name: "Book $& $$ $` $' <reference>", supportsImages: true };
const second = { provider: "Demo", modelId: "b", name: "Guide $&" };
const current = { browser: null, currentPiModel: first, effectiveBrowserModel: first, models: [first, second], revision: "initial" };
const destination = "Page content is sent only when you choose to send it. Destination: {model}";
const display = `Demo / ${first.name}`;
const controllers = [];

afterEach(() => {
  for (const dispose of controllers.splice(0)) dispose();
  document.body.replaceChildren();
  setLocale(initialLocale);
});

async function mounted({ shared = false, value = current, locale = "en" } = {}) {
  setLocale(locale);
  const actions = { shared, autoLoad: () => true, load: vi.fn(async () => value), save: vi.fn(), ask: vi.fn(), cancel: vi.fn() };
  const host = document.createElement("aside"), trigger = document.createElement("button");
  document.body.append(trigger, host);
  const capture = { tab: "one", documentRevision: "fixture", capturedAt: "2026-12-31T09:00:00.000Z",
    page: { title: "Example", url: "https://example.test/", text: "Read once", selection: "Read" } };
  const panel = showBrowserCapture(capture, vi.fn(), vi.fn(), undefined, { peers: [{ tab: "two", title: "Peer", url: "https://example.test/peer" }], verify: vi.fn() }, false,
    { host, trigger, modelActions: actions, verifyPage: vi.fn() });
  controllers.push(panel.disposeBrowserModel);
  const model = panel.querySelector(".browser-model-assistant");
  const select = model.querySelector("select");
  const button = key => panel.querySelector(`button[data-i18n-text="${key}"]`);
  const compare = button("Send reviewed tabs and compare");
  const switchTo = language => { setLocale(language); panel.refreshBrowserCaptureLanguage(); };
  await waitFor(() => expect(select.disabled).toBe(false));
  return { actions, panel, model, select, button, compare, switchTo };
}

it.each([true, false])("shows the active standalone model exactly once (listed=%s)", async listed => {
  const local = { provider: "app-local", modelId: "guide", alias: "Reading", name: "Reading · model.example" };
  const value = { browser: { provider: local.provider, modelId: local.modelId },
    models: listed ? [first, local] : [first], effectiveBrowserModel: local };
  const { select, switchTo, actions } = await mounted({ shared: true, value });
  for (const locale of ["en", "zh-CN"]) {
    switchTo(locale);
    expect(select.options).toHaveLength(3);
    expect(select.selectedOptions[0].textContent).toBe("Reading · model.example / guide");
    expect(select.title).toBe("Reading · model.example / guide");
  }
  expect(actions.save).not.toHaveBeenCalled();
  expect(actions.ask).not.toHaveBeenCalled();
});

it.each([true, false])("preserves literal names, scope, caret and choices in a live panel (shared=%s)", async shared => {
  const { actions, panel, model, select, compare, switchTo } = await mounted({ shared, locale: "zh-CN" });
  const question = panel.querySelector(".browser-capture-question textarea");
  const scope = panel.querySelector('input[type="checkbox"]');
  const language = model.querySelector(".browser-translation-actions select");
  const option = select.options[0];
  fireEvent.click(scope);
  fireEvent.change(language, { target: { value: "ja" } });
  fireEvent.input(question, { target: { value: "My question" } });
  question.focus();
  question.setSelectionRange(2, 8, "backward");
  for (const locale of ["zh-CN", "en", "zh-CN"]) {
    switchTo(locale);
    const expected = t(destination).replace("{model}", () => display);
    expect(compare.title).toBe(expected);
    const description = document.getElementById(compare.getAttribute("aria-describedby"));
    expect(description.textContent).toBe(expected);
    expect(model.contains(description)).toBe(true);
    for (const control of model.querySelectorAll('button[data-i18n-text^="Send"]:not(.browser-image-review button)')) {
      expect(control.getAttribute("aria-describedby")).toBe(description.id);
    }
    expect(model.querySelector("reference")).toBeNull();
    expect(model.getAttribute("aria-label")).toBe(t("Browser model"));
    expect(model.querySelector("textarea").getAttribute("aria-label")).toBe(t("Browser model answer"));
    expect(select.selectedOptions[0]).toBe(option);
    expect(option.textContent).toBe(`${t(shared ? "Follow Studio default" : "Follow Pi")} — ${display}`);
    expect(select.title).toBe(option.textContent);
    expect(select.options[1].textContent).toBe(display);
    expect(scope.checked).toBe(true);
    expect(language.value).toBe("ja");
    expect(document.activeElement).toBe(question);
    expect([question.value, question.selectionStart, question.selectionEnd, question.selectionDirection])
      .toEqual(["My question", 2, 8, "backward"]);
  }
  expect(actions.load).toHaveBeenCalledOnce();
  for (const op of [actions.save, actions.ask, actions.cancel]) expect(op).not.toHaveBeenCalled();
});

it("translates the missing-model choice without selecting a fallback", async () => {
  const value = { ...current, models: [], browser: { provider: "Demo", modelId: "missing" }, effectiveBrowserModel: null };
  const { select, compare, switchTo, button } = await mounted({ value });
  const option = select.selectedOptions[0];
  select.focus();
  for (const locale of ["zh-CN", "en"]) {
    switchTo(locale);
    expect(document.activeElement).toBe(select);
    expect(select.selectedOptions[0]).toBe(option);
    expect(option.textContent).toBe(`${t("Unavailable model")} — Demo / missing`);
    expect(compare.title).toBe(t("The selected model is unavailable. Choose another model or configure Pi."));
    expect(button("Send page and summarize").disabled).toBe(true);
  }
});

it("hides the last destination while switching and does not restore it on a failed refresh", async () => {
  const { actions, model, select, button, compare, switchTo } = await mounted();
  const saving = Promise.withResolvers();
  actions.save.mockReturnValueOnce(saving.promise);
  const option = select.options[2];
  const send = button("Send page and summarize");
  fireEvent.change(select, { target: { value: option.value } });
  switchTo("zh-CN");
  expect(compare.title).toBe("");
  expect(select.selectedOptions[0]).toBe(option);
  expect(select.title).toBe("");
  expect(send.disabled).toBe(true);
  saving.resolve({ ...current, browser: second, effectiveBrowserModel: second });
  await waitFor(() => expect(send.disabled).toBe(false));
  expect(compare.title).toBe(t(destination).replace("{model}", () => "Demo / Guide $&"));
  expect(actions.save).toHaveBeenCalledExactlyOnceWith({ provider: "Demo", modelId: "b" }, "initial");
  const reloading = Promise.withResolvers();
  actions.load.mockReturnValueOnce(reloading.promise);
  const refresh = button("Load Pi models");
  refresh.click();
  switchTo("en");
  expect(compare.title).toBe("");
  reloading.reject(new Error("module_model_config_changed"));
  await waitFor(() => expect(refresh.disabled).toBe(false));
  switchTo("zh-CN");
  expect(compare.title).toBe("");
  expect(model.textContent).not.toContain("接收模型");
  expect(send.disabled).toBe(true);
  expect(select.disabled).toBe(true);
  expect(actions.load).toHaveBeenCalledTimes(2);
  expect(actions.ask).not.toHaveBeenCalled();
});

it("does not reinstate a rolled-back model until a fresh configuration is available", async () => {
  const { actions, select, compare, switchTo, button } = await mounted({ shared: true });
  const refresh = button("Refresh shared models");
  const send = button("Send page and summarize");
  actions.save.mockRejectedValueOnce(new Error("module_model_config_changed"));
  fireEvent.change(select, { target: { value: select.options[2].value } });
  await waitFor(() => expect(refresh.disabled).toBe(false));
  switchTo("zh-CN");
  expect(select.value).toBe("");
  expect(select.disabled).toBe(true);
  expect(compare.title).toBe("");
  expect(send.disabled).toBe(true);
  refresh.click();
  await waitFor(() => expect(send.disabled).toBe(false));
  expect(compare.title).toBe(t(destination).replace("{model}", () => display));
  expect(actions.load).toHaveBeenCalledTimes(2);
  expect(actions.ask).not.toHaveBeenCalled();
});

it("uses the same literal destination in the image preview without rereading the image", async () => {
  setLocale("en");
  const read = vi.fn(async () => ({ source: { url: "https://example.test/a.png" }, pageUrl: "https://example.test/",
    documentRevision: "one", capturedAt: "fixture", pngBase64: "AA==" }));
  const actions = { autoLoad: () => true, load: async () => current, ask: vi.fn() };
  const controller = createBrowserModelAssistant({ actions, isCurrent: () => true, setBusy: vi.fn() });
  controllers.push(controller.dispose);
  document.body.append(controller.element);
  await waitFor(() => expect(controller.element.querySelector("select").disabled).toBe(false));
  await controller.reviewImage(read);
  const preview = controller.element.querySelector(".browser-image-review");
  expect(preview.textContent).toContain(`Image destination: ${display}`);
  setLocale("zh-CN");
  controller.refreshLanguage();
  expect(preview.textContent).toContain(`图片发送至 ${display}`);
  expect(preview.querySelector("img").alt).toBe(t("Image preview for AI"));
  const send = preview.querySelector("button");
  expect(document.getElementById(send.getAttribute("aria-describedby")).textContent).toBe(`图片发送至 ${display}`);
  expect(document.activeElement).toBe(preview);
  expect(read).toHaveBeenCalledOnce();
  expect(actions.ask).not.toHaveBeenCalled();
});
