import { afterEach, expect, it, vi } from "vitest";
import { waitFor, within } from "@testing-library/dom";
import { getLocale, setLocale } from "../../i18n.js";
import { showBrowserCapture } from "./browser-capture-preview.js";

const original = getLocale();
afterEach(() => {
  document.body.replaceChildren();
  setLocale(original);
});

function open(selection, prepare = vi.fn(), selectionOnly = true) {
  setLocale("en");
  const host = document.createElement("aside");
  document.body.append(host);
  const questionDraft = { value: "Explain this", selectionOnly, remember: vi.fn(), clear: vi.fn() };
  const model = { provider: "offline", modelId: "test", name: "Test" };
  const modelActions = {
    autoLoad: () => true, load: async () => ({ effectiveBrowserModel: model }), request: vi.fn(),
  };
  const page = { title: "Manual", url: "https://docs.example/", selection, text: "Entire page" };
  const capture = { tab: "manual", documentRevision: 2, page };
  const panel = showBrowserCapture(capture, vi.fn(), prepare, undefined, undefined, false, {
    host, trigger: document.createElement("button"), questionDraft, modelActions, verifyPage: vi.fn(),
  });
  const ui = within(panel);
  const button = name => ui.getByRole("button", { name });
  const scope = () => ui.getByRole("checkbox", { name: "Use only selected text for AI and Chat drafts" });
  const question = ui.getByRole("textbox", { name: "Question about this page" });
  return { ui, button, prepare, modelActions, questionDraft, question, scope };
}

it.each(["", "   "])("keeps the question and blocks absent selection %j until explicit opt-in", async selection => {
  const { ui, button, prepare, modelActions, questionDraft, question, scope } = open(selection);
  await ui.findByText(/Destination: offline/);
  const notice = ui.getByText(/No text is selected/);
  expect(notice.hidden).toBe(false);
  expect(question.getAttribute("aria-describedby")).toBe(notice.id);
  expect(question.value).toBe("Explain this");
  expect(scope().checked).toBe(true);
  expect(document.activeElement).toBe(scope());
  expect(scope().disabled).toBe(false);
  expect(ui.queryByRole("textbox", { name: "Page content" })).toBeNull();
  for (const name of ["Prepare chat draft", "Prepare summary draft", "Send selection and ask",
    "Send selection and summarize", "Send page text to translate"]) {
    const control = button(name);
    expect(control.disabled).toBe(true);
    control.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  }
  expect(prepare).not.toHaveBeenCalled();
  expect(modelActions.request).not.toHaveBeenCalled();
  expect(questionDraft.remember).not.toHaveBeenCalled();
  scope().click();
  expect(questionDraft.remember).toHaveBeenCalledWith(question.value, false);
  expect(notice.hidden).toBe(true);
  expect(question.hasAttribute("aria-describedby")).toBe(false);
  expect(ui.getByRole("textbox", { name: "Page content" }).value).toContain("Entire page");
  for (const name of ["Prepare chat draft", "Prepare summary draft", "Send page and ask",
    "Send page and summarize", "Send page text to translate"]) expect(button(name).disabled).toBe(false);
  scope().click();
  expect(button("Prepare chat draft").disabled).toBe(true);
  expect(button("Send selection and ask").disabled).toBe(true);
  expect(notice.hidden).toBe(false);
  expect(questionDraft.remember).toHaveBeenLastCalledWith(question.value, true);
});

it("does not show a selection override without an earlier restriction or a selection", () => {
  const { ui, button } = open("", vi.fn(), false);
  expect(ui.queryByRole("checkbox")).toBeNull();
  expect(ui.getByRole("textbox", { name: "Page content" }).value).toBe("Entire page");
  expect(button("Prepare chat draft").disabled).toBe(false);
});

it.each(["failure", "cancel"])("retains the question scope after draft %s", async outcome => {
  const pending = Promise.withResolvers();
  const { ui, button, questionDraft, scope, question } = open("Just this", () => pending.promise);
  question.value = "Updated question";
  question.dispatchEvent(new Event("input"));
  expect(questionDraft.remember).toHaveBeenCalledWith(question.value, true);
  button("Prepare chat draft").click();
  expect(scope().disabled).toBe(true);
  if (outcome === "cancel") {
    button("Cancel draft preparation").click();
    pending.resolve();
  } else {
    pending.reject(new Error("Could not prepare"));
    await ui.findByText("Could not prepare");
  }
  await waitFor(() => expect(scope().disabled).toBe(false));
  expect(scope().checked).toBe(true);
  expect(questionDraft.clear).not.toHaveBeenCalled();
  expect(question.value).toBe("Updated question");
  expect(ui.getByRole("textbox", { name: "Selected text" }).value).toBe("Just this");
});
