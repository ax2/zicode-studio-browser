import { randomId } from "../studio-browser-sdk.js";
import { browserAnalysisLabel } from "./browser-analysis-source.js";
import { captureLabel, captureValue } from "./browser-capture-language.js";
import { browserTranslationLanguages } from "./browser-translation.js";

function originalQuestion(question) {
  const long = question.length > 120 || question.split("\n", 4).length > 3;
  const row = document.createElement(long ? "details" : "p");
  row.className = "browser-answer-question";
  const label = captureLabel("Original question", "strong");
  if (long) {
    const summary = document.createElement("summary");
    const line = Array.from(question.replace(/\s+/g, " "));
    const preview = line.length > 48 ? `${line.slice(0, 48).join("")}…` : line.join("");
    const excerpt = document.createElement("span");
    excerpt.append(" · ", captureValue(preview, "bdi"));
    summary.append(label, excerpt);
    row.append(summary);
    const full = captureValue(question, "p");
    full.dir = "auto";
    row.append(full);
  } else {
    row.append(label, " · ", captureValue(question, "bdi"));
  }
  return row;
}

// Only a completed result can change this description. The next draft may already differ.
export function createAnswerContext(answer, modelLine) {
  const element = document.createElement("div");
  element.className = "browser-answer-context";
  element.id = `browser-answer-${randomId()}`;
  element.hidden = true;
  element.append(modelLine);
  return {
    element,
    clear() {
      answer.removeAttribute("aria-describedby");
      element.hidden = true;
      modelLine.replaceChildren();
      element.replaceChildren(modelLine);
    },
    show({ kind, question, selectionOnly, translation }, model, usage) {
      const heading = captureLabel("Last completed answer", "strong");
      modelLine.replaceChildren(heading, " · ", captureLabel(browserAnalysisLabel(kind)));
      if (translation || kind === "analysis" || kind === "summary") {
        const selection = translation ? translation.scope === "selection" : selectionOnly;
        modelLine.append(" · ", captureLabel(selection ? "Selected text" : "Page content"));
      }
      if (translation?.truncated) modelLine.append(" · ", captureLabel("Partial capture"));
      const info = document.createElement("span");
      info.className = "browser-answer-model";
      if (translation) info.append(captureLabel(browserTranslationLanguages[translation.language]), " · ");
      info.append(captureValue(model, "bdi"));
      if (Number.isSafeInteger(usage?.totalTokens)) info.append(` · ${usage.totalTokens} `, captureLabel("tokens"));
      modelLine.append(" ", info);
      modelLine.hidden = false;
      element.replaceChildren(modelLine);
      if (question) element.append(originalQuestion(question));
      element.hidden = false;
      answer.setAttribute("aria-describedby", element.id);
    },
  };
}
