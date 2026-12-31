import { randomId, t } from "../studio-browser-sdk.js";
import { setCaptureLabel } from "./browser-capture-status.js";

const examples = [
  ["Explain", "Explain the main idea and key terms in plain language. Cite the source."],
  ["Extract facts", "List the key facts and figures with their units and sources. Flag any gaps."],
];

export function createBrowserQuestionExamples(question, host, localize) {
  const element = document.createElement("div");
  element.className = "ui-toolbar browser-capture-prepare browser-question-examples";
  element.setAttribute("role", "group");
  const label = document.createElement("span");
  label.id = `browser-question-examples-${randomId()}`;
  element.setAttribute("aria-labelledby", label.id);
  localize(() => setCaptureLabel(label, "Insert question"));
  element.append(label);

  const buttons = examples.map(([title, prompt]) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "ui-button ui-button--secondary ui-button--sm";
    localize(() => {
      setCaptureLabel(button, title);
      button.title = t(prompt);
    });
    button.addEventListener("click", () => {
      if (!question.isConnected || question.disabled || question.value) return;
      question.value = t(prompt);
      question.focus();
      question.dispatchEvent(new Event("input", { bubbles: true }));
    });
    element.append(button);
    return button;
  });

  // Keep both rows in the assistant when the focused field and examples fit together.
  function reveal() {
    if (element.hidden || document.activeElement !== question) return;
    const bottom = element.getBoundingClientRect().bottom;
    if (bottom - question.getBoundingClientRect().top > host.clientHeight) return;
    const overflow = bottom - host.getBoundingClientRect().top - host.clientTop - host.clientHeight;
    if (overflow > 0) host.scrollTop += Math.ceil(overflow);
  }

  function update() {
    element.hidden = Boolean(question.value);
    for (const button of buttons) button.disabled = question.disabled || element.hidden;
    reveal();
  }
  question.addEventListener("input", update);
  question.addEventListener("focus", reveal);
  update();
  return { element, update };
}
