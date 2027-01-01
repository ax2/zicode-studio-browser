import { appendAnswerAttachments } from "./browser-analysis-attachments.js";
import { t, randomId } from "../studio-browser-sdk.js";
import { analysisLimitLabels, analysisTextLimits } from "./browser-analysis-source.js";
import { createBrowserImageReview, sameReviewedImage } from "./browser-image-review.js";
import { setCaptureName } from "./browser-capture-language.js";
import { createBrowserNoteClip } from "./browser-note-clip.js";
import { comparisonAnswerRow, comparisonAnswerSnapshot, watchComparisonAnswer } from "./browser-comparison-answer.js";
import { browserComparisonPrompt } from "./browser-chat-draft.js";
import { createAnswerContext } from "./browser-answer-context.js";
import { browserTranslationDefault, browserTranslationLanguages, browserTranslationPrompt } from "./browser-translation.js";
import { browserArtifactSaveMessage } from "./browser-analysis-artifact.js";
import { setCaptureLabel } from "./browser-capture-status.js";

const label = (element, value) => { element.dataset.i18nText = value; element.textContent = t(value); };
function button(value, listener) {
  const element = document.createElement("button"); element.type = "button";
  element.className = "ui-button ui-button--secondary ui-button--sm"; label(element, value);
  element.addEventListener("click", listener); return element;
}
const name = model => model.provider === "app-local" ? `${model.name} / ${model.modelId}` : model.alias ? `${model.alias} · ${model.provider} / ${model.modelId}` : `${model.provider} / ${model.name || model.modelId}`;
const selectionKey = selection => selection ? JSON.stringify([selection.provider, selection.modelId]) : "";
const modelErrorCode = reason => reason?.code === "browser_model_context_changed" ? reason.code :
  reason instanceof Error ? reason.message : String(reason ?? "");
const maxBrowserModelPromptBytes = 256 * 1024; // Pi's browser_model_request limit.
// SDK 1.1.1 compares the complete prompt's UTF-16 length in askDesktop and localCompletion.
const standaloneLimit = model => model.provider === "app-local" ? 65_536 : 4_000;
const staleModelErrors = new Set(["browser_model_context_changed", "module_model_config_changed", "module_model_selection_unavailable"]);

export function browserModelError(reason) {
  const code = modelErrorCode(reason);
  if (code === "browser_model_context_changed") return t("Page or conversation changed. Read the page again.");
  if (code === "module_model_request_cancelled") return t("Model request cancelled.");
  if (code === "module_model_request_timeout") return t("The model request timed out. It was not retried.");
  if (code === "module_model_proxy_unreachable") return t("The model proxy could not connect. Check the proxy in model settings.");
  if (code === "module_model_provider_rejected") return t("The model provider rejected the request. Check the API key, model access, or usage limits.");
  if (code === "module_model_config_changed") return t("Model configuration changed. Reload the models before sending.");
  if (code === "module_model_selection_unavailable") return t("The selected model is unavailable. Choose another model or configure Pi.");
  if (code === "module_model_prompt_invalid") return t("This request exceeds the model input limit. Use less text or fewer attachments.");
  if (code === "module_model_image_unsupported") return t("Use a browser model that supports images.");
  if (code === "module_model_image_invalid") return t("Invalid browser image response");
  if (code === "module_model_translation_incomplete") return t("Translation was cut off. Select a shorter passage and try again.");
  if (code.startsWith("module_model_")) return t("The model request could not be completed. Check the selected model and credentials.");
  return t("Could not load Pi models. Check model settings and retry.");
}

export function createBrowserModelAssistant({ actions, question, selectionScope, prompt, page, isCurrent, setBusy, artifacts, notes, canStart = () => true, canUsePage = () => true, verifyPage, verifyComparison, translationSource }) {
  const element = document.createElement("section"); element.className = "ui-card browser-model-assistant";
  setCaptureName(element, "Browser model");
  const field = document.createElement("label"), title = document.createElement("span"); label(title, "Browser model");
  const select = document.createElement("select"); select.className = "ui-select";
  select.setAttribute("translate", "no");
  field.append(title, select);
  const hint = document.createElement("p");
  label(hint, actions.shared ? "The browser can use the Studio default or its own model." :
    "Follows Pi by default. Choosing a browser model does not change Chat.");
  const destination = document.createElement("p"), status = document.createElement("p"); status.setAttribute("role", "status");
  const toolbar = document.createElement("div"); toolbar.className = "ui-toolbar";
  const refresh = button(actions.shared ? "Refresh shared models" : "Load Pi models", () => void load());
  const ask = button("Send page and ask", () => void send("analysis"));
  const summarize = button("Send page and summarize", () => void send("summary"));
  ask.classList.add("browser-capture-prepare");
  summarize.classList.add("browser-capture-prepare");
  function updateSendLabels() {
    label(ask, selectionScope.checked ? "Send selection and ask" : "Send page and ask");
    label(summarize, selectionScope.checked ? "Send selection and summarize" : "Send page and summarize");
  }
  if (selectionScope) updateSendLabels();
  selectionScope?.addEventListener("change", updateSendLabels);
  selectionScope?.addEventListener("change", controls);
  const cancel = button("Cancel model request", cancelRequest);
  const translation = translationSource && document.createElement("div");
  const language = translation && document.createElement("select");
  const translate = translation && button(translationSource.scope === "selection" ? "Send selection to translate" : "Send page text to translate", () => void send("translation"));
  if (translation) {
    const field = document.createElement("label"), title = document.createElement("span");
    label(title, "Target language");
    field.className = "ui-toolbar";
    language.className = "ui-select";
    for (const [value, name] of Object.entries(browserTranslationLanguages)) {
      const option = document.createElement("option"); option.value = value; label(option, name); language.append(option);
    }
    language.value = browserTranslationDefault();
    field.append(title, language);
    translation.className = "ui-toolbar browser-capture-prepare browser-translation-actions";
    translation.append(field, translate);
  }
  function promptFits(prompt) {
    if (!actions.shared) return new TextEncoder().encode(prompt).byteLength <= maxBrowserModelPromptBytes;
    const model = snapshot?.effectiveBrowserModel;
    return !model || prompt.length <= standaloneLimit(model);
  }
  const compareNotice = document.createElement("p");
  compareNotice.setAttribute("role", "status");
  label(compareNotice, "The reviewed tabs exceed the model input limit. Compare fewer tabs or prepare a draft.");
  compareNotice.hidden = true;
  const compareButton = verifyComparison && button("Send reviewed tabs and compare", () => void send("comparison", comparison));
  destination.id = `browser-model-destination-${randomId()}`;
  for (const action of [ask, summarize, translate, compareButton]) action?.setAttribute("aria-describedby", destination.id);
  let comparison;
  const compare = compareButton && {
    button: compareButton,
    notice: compareNotice,
    setSources(sources, getTabs) {
      if (comparison?.sources === sources || (!comparison && !sources)) return;
      const prompt = sources && browserComparisonPrompt(sources);
      const exceedsLimit = Boolean(prompt && !promptFits(prompt));
      comparison = sources ? { sources, prompt, exceedsLimit, getTabs } : undefined;
      compareNotice.hidden = !exceedsLimit;
      controls();
    },
  };
  const imageReview = createBrowserImageReview(() => void send("image"), clearImage);
  const answer = document.createElement("textarea"); answer.className = "ui-textarea"; answer.rows = 5; answer.readOnly = true; answer.hidden = true;
  setCaptureName(answer, "Browser model answer");
  const answerModel = document.createElement("p"); answerModel.hidden = true; answerModel.setAttribute("role", "status");
  const answerSources = document.createElement("ol");
  answerSources.hidden = true;
  answerSources.className = "browser-comparison-answer";
  answerSources.setAttribute("role", "list");
  answerSources.setAttribute("aria-label", t("Comparison sources"));
  answerSources.setAttribute("data-i18n-aria-label", "Comparison sources");
  const save = button("Save analysis to Artifacts", () => void saveAnalysis());
  const open = button("Open saved artifact", () => {
    if (!savedArtifact || busy || !canStart() || !current()) return;
    try {
      artifacts.open(savedArtifact);
      if (current()) setCaptureLabel(saveStatus, "Analysis saved to Artifacts");
    } catch { setCaptureLabel(saveStatus, "Page or destination changed. Read the page again."); }
  });
  const saveStatus = document.createElement("p"); saveStatus.setAttribute("role", "status");
  const answerContext = createAnswerContext(answer, answerModel);
  const noteSlot = document.createElement("div"); noteSlot.hidden = true;
  let analysis, savedArtifact;
  let snapshot, busy = false, disposed = false, pending, reviewed, generation = 0;
  const current = () => !disposed && isCurrent();
  function controls() {
    const blocked = busy || !canStart();
    select.disabled = blocked || !snapshot;
    refresh.disabled = blocked;
    const pageBlocked = blocked || !snapshot?.effectiveBrowserModel || !canUsePage();
    ask.disabled = pageBlocked || !question?.value.trim();
    summarize.disabled = pageBlocked;
    if (translation) translate.disabled = language.disabled = pageBlocked;
    if (compareButton) {
      compareButton.disabled = blocked || !snapshot?.effectiveBrowserModel || !comparison || comparison.exceedsLimit;
    }
    cancel.hidden = !pending;
    cancel.classList.toggle("hidden", cancel.hidden);
    cancel.setAttribute("aria-disabled", String(pending?.cancelled === true));
    imageReview.controls(snapshot?.effectiveBrowserModel, blocked);
    save.hidden = !artifacts || !analysis;
    save.disabled = blocked || !analysis || Boolean(savedArtifact);
    open.hidden = !savedArtifact;
    open.disabled = blocked;
    save.classList.toggle("hidden", save.hidden);
    open.classList.toggle("hidden", open.hidden);
    noteSlot.inert = blocked;
  }
  let stopWatchingSources;
  function showComparisonSources(sources) {
    stopWatchingSources?.();
    answerSources.hidden = !sources;
    answerSources.replaceChildren(...(sources ?? []).map(comparisonAnswerRow));
    stopWatchingSources = sources && watchComparisonAnswer(answerSources);
  }
  function showNoteAction(result) {
    noteSlot.replaceChildren();
    noteSlot.hidden = !notes || !result?.text?.trim();
    if (noteSlot.hidden) return;
    const isOpen = () => current() && analysis === result;
    const clip = createBrowserNoteClip({
      capture: notes.capture,
      analysis: result,
      writer: notes.writer(isOpen, result),
      isOpen,
      canStart: () => !busy && canStart(),
      setBusy(value, scope) {
        if (scope === "setup") return setBusy(value, scope);
        busy = value; setBusy(value); controls();
      },
    });
    noteSlot.append(clip.button, clip.panel, clip.open);
  }
  let refreshChoices;
  function refreshLanguage() {
    refreshChoices?.();
    const model = snapshot?.effectiveBrowserModel;
    const recipient = model && name(model);
    const message = recipient
      ? t("Page content is sent only when you choose to send it. Destination: {model}").replace("{model}", () => recipient)
      : snapshot ? t("The selected model is unavailable. Choose another model or configure Pi.") : "";
    select.title = snapshot ? select.selectedOptions[0]?.textContent ?? "" : "";
    destination.textContent = message;
    if (compareButton) compareButton.title = message;
    imageReview.refreshLanguage(model?.supportsImages ? recipient : undefined);
  }
  function render(value) {
    snapshot = value;
    // The same reviewed tabs may fit a different model after a refresh or a new choice.
    if (actions.shared && comparison) {
      comparison.exceedsLimit = !promptFits(comparison.prompt);
      compareNotice.hidden = !comparison.exceedsLimit;
    }
    const inherit = document.createElement("option"); inherit.value = "";
    let unavailable;
    select.replaceChildren(inherit);
    for (const model of value.models ?? []) {
      const option = document.createElement("option"); option.value = selectionKey(model); option.textContent = name(model); select.append(option);
    }
    const selected = selectionKey(value.browser);
    if (value.effectiveBrowserModel?.provider === "app-local" && selected) {
      const active = document.createElement("option"); active.value = selected; active.textContent = name(value.effectiveBrowserModel); select.append(active);
    }
    if (selected && ![...select.options].some(option => option.value === selected)) {
      unavailable = document.createElement("option"); unavailable.value = selected; select.append(unavailable);
    }
    select.value = selected;
    refreshChoices = () => {
      const follow = actions.shared ? t("Follow Studio default") : t("Follow Pi");
      inherit.textContent = value.currentPiModel ? `${follow} — ${name(value.currentPiModel)}` : follow;
      if (unavailable) unavailable.textContent = `${t("Unavailable model")} — ${value.browser.provider} / ${value.browser.modelId}`;
    };
    refreshLanguage();
    controls();
  }
  function invalidateModelConfiguration() {
    if (actions.shared) compareNotice.hidden = true;
    snapshot = undefined;
    refreshLanguage();
  }
  async function load() {
    if (busy || !canStart() || !current()) return;
    const mine = ++generation; busy = true; setBusy(true, "setup"); controls(); status.textContent = t("Loading models…");
    try {
      invalidateModelConfiguration();
      const value = await actions.load();
      if (!current() || mine !== generation) return;
      render(value); status.textContent = "";
    } catch (reason) {
      if (current() && mine === generation) {
        invalidateModelConfiguration();
        status.textContent = browserModelError(reason);
      }
    }
    finally {
      setBusy(false, "setup");
      if (current() && mine === generation) { busy = false; controls(); }
    }
  }
  select.addEventListener("change", async () => {
    if (busy || !canStart() || !snapshot || !current()) return;
    const before = snapshot;
    invalidateModelConfiguration();
    const selection = select.value ? (() => { const [provider, modelId] = JSON.parse(select.value); return { provider, modelId }; })() : null;
    busy = true; setBusy(true, "setup"); controls(); status.textContent = "";
    try {
      const value = await actions.save(selection, before.revision);
      if (current()) {
        analysis = undefined; savedArtifact = undefined; setCaptureLabel(saveStatus);
        answer.hidden = true; answer.value = "";
        answerContext.clear();
        imageReview.showResult();
        showComparisonSources();
        showNoteAction();
        render(value);
      }
    } catch (reason) {
      if (current()) {
        select.value = selectionKey(before.browser);
        invalidateModelConfiguration();
        status.textContent = browserModelError(reason);
      }
    }
    finally {
      setBusy(false, "setup");
      if (current()) { busy = false; controls(); }
    }
  });
  function clearImage() {
    reviewed = undefined;
    imageReview.clear();
  }
  function cancelRequest() {
    if (!pending) return false;
    if (pending.cancelled) return true;
    pending.cancelled = true;
    if (current()) {
      status.textContent = t("Cancelling model request…");
      controls();
    }
    if (pending.sent) void actions.cancel(pending.id);
    return true;
  }
  async function reviewImage(read) {
    if (busy || !canStart() || !current()) return;
    clearImage();
    busy = true; setBusy(true); controls();
    status.textContent = t("Preparing image preview…");
    try {
      const preview = await read();
      if (!current()) return;
      if (!preview) throw Error("The image changed. Preview it again.");
      reviewed = { preview, read };
      imageReview.show(preview);
      status.textContent = "";
    } catch (reason) {
      if (current()) status.textContent = t(String(reason?.message ?? reason));
    } finally { busy = false; setBusy(false); if (current()) controls(); }
  }
  async function send(kind, reviewedComparison) {
    const model = snapshot?.effectiveBrowserModel;
    const visual = kind === "image" ? reviewed : undefined;
    const targetLanguage = kind === "translation" ? language?.value : undefined;
    if (kind === "translation" && (!translationSource || !Object.hasOwn(browserTranslationLanguages, targetLanguage))) return;
    const reviewRequired = kind === "image" && (!visual || !model?.supportsImages) ||
      kind === "comparison" && (!reviewedComparison || reviewedComparison.exceedsLimit);
    if (busy || !canStart() || !model || !current() || reviewRequired || (kind === "analysis" && !question?.value.trim())) return;
    if (!visual && !reviewedComparison && !canUsePage()) return;
    const mine = ++generation;
    const requestedQuestion = kind === "analysis" ? question.value.trim() : "";
    const selectionOnly = (kind === "analysis" || kind === "summary") && selectionScope?.checked;
    const limits = analysisTextLimits(page, { kind, selectionOnly });
    const request = { id: `browser-${randomId()}`, cancelled: false, sent: false };
    const expectedRevision = snapshot.revision;
    const trigger = reviewedComparison ? compareButton : element.contains(document.activeElement) ? document.activeElement : null;
    const verifyText = reviewedComparison
      ? isSending => verifyComparison(reviewedComparison.sources, isSending)
      : !visual && verifyPage;
    let completed = false;
    pending = request; busy = true; setBusy(true); controls();
    if (trigger) cancel.focus({ preventScroll: !reviewedComparison });
    status.textContent = t(visual ? "Preparing image preview…" : reviewedComparison ? "Checking reviewed tabs…" :
      verifyText ? "Checking the reviewed page…" : "Sending reviewed page content to the selected model…");
    try {
      // Build the exact reviewed message before any asynchronous check.
      const pageRequest = kind === "analysis" || kind === "summary" ? prompt(kind === "summary") : undefined;
      const pagePrompt = typeof pageRequest === "string" ? pageRequest : pageRequest?.prompt;
      const textPrompt = visual ? undefined : reviewedComparison?.prompt ??
        (targetLanguage ? browserTranslationPrompt(translationSource, targetLanguage) : pagePrompt);
      if (textPrompt && !promptFits(textPrompt)) {
        if (actions.shared) {
          const hint = document.createElement("span");
          label(hint, "This request exceeds the model input limit. Shorten your question, select less text or remove attachments.");
          status.replaceChildren(hint, ` (${textPrompt.length} / ${standaloneLimit(model)})`);
        } else {
          status.textContent = browserModelError("module_model_prompt_invalid");
        }
        return;
      }
      if (visual) {
        const latest = await visual.read();
        if (request.cancelled) throw Error("module_model_request_cancelled");
        if (!current() || mine !== generation) return;
        if (!sameReviewedImage(visual.preview, latest)) {
          clearImage();
          status.textContent = t("The image changed. Preview it again.");
          return;
        }
        status.textContent = t("Sending this image to the selected model…");
      }
      if (verifyText) {
        await verifyText(() => current() && mine === generation && !request.cancelled);
        if (request.cancelled) throw Error("module_model_request_cancelled");
        if (!current() || mine !== generation) return;
        if (reviewedComparison && comparison !== reviewedComparison) {
          throw Error("A selected tab changed. Reopen the page preview and try again.");
        }
        status.textContent = t("Sending reviewed page content to the selected model…");
      }
      const answerEvidence = reviewedComparison && comparisonAnswerSnapshot(reviewedComparison);
      request.sent = true;
      const value = await actions.ask({
        requestId: request.id, confirmed: true, expectedRevision, expectedModelFingerprint: model.fingerprint,
        ...(visual
          ? { prompt: t("Describe the visible content of this image."), image: visual.preview.pngBase64 }
          : { prompt: textPrompt, ...(targetLanguage && { purpose: "translation" }) }),
      });
      if (request.cancelled) throw Error("module_model_request_cancelled");
      if (!current() || mine !== generation) return;
      savedArtifact = undefined; setCaptureLabel(saveStatus);
      analysis = { text: value.text, model: value.model, kind, question: requestedQuestion, generatedAt: new Date().toISOString(),
        ...(selectionOnly && { selectionOnly: true }) };
      if (page && (kind === "analysis" || kind === "summary")) analysis.textLimits = limits;
      if (targetLanguage) {
        analysis.translation = { language: targetLanguage, scope: translationSource.scope, truncated: translationSource.truncated };
      }
      if (pageRequest?.attachments) analysis.attachments = pageRequest.attachments;
      imageReview.showResult(visual?.preview);
      if (visual) {
        const { source, pageUrl, capturedAt, documentRevision, frame } = visual.preview;
        analysis.image = { source, pageUrl, capturedAt, documentRevision, frame };
        clearImage();
      }
      if (reviewedComparison) {
        analysis.sources = reviewedComparison.sources.map(({ title, url, capturedAt, documentRevision, selectionOnly, selectionTruncated, textTruncated }) => ({
          title, url, capturedAt, documentRevision,
          ...(selectionOnly && { selectionOnly }),
          ...(!selectionOnly && textTruncated && { textTruncated: true }),
          ...((selectionOnly || selectionTruncated) && { selectionTruncated }),
        }));
      }
      showComparisonSources(answerEvidence);
      showNoteAction(analysis);
      answer.value = value.text; answer.hidden = false; completed = true;
      answerContext.show(analysis, name(value.model), value.usage);
      appendAnswerAttachments(answerModel, analysis.attachments);
      status.textContent = "";
      for (const key of analysisLimitLabels(limits)) {
        const notice = document.createElement("span");
        label(notice, key);
        answerModel.append(document.createElement("br"), notice);
      }
    } catch (reason) {
      if (!current() || mine !== generation) return;
      if (request.cancelled) status.textContent = t("Model request cancelled.");
      else {
        if (staleModelErrors.has(modelErrorCode(reason))) invalidateModelConfiguration();
        status.textContent = (visual || verifyText) && !request.sent
          ? t(String(reason?.message ?? reason)) : browserModelError(reason);
      }
    } finally {
      const restoreFocus = current() && document.activeElement === cancel;
      pending = undefined; busy = false; setBusy(false);
      if (current()) controls();
      if (restoreFocus) {
        if (reviewedComparison && completed) answer.focus();
        else (trigger?.disabled ? refresh : trigger)?.focus({ preventScroll: !reviewedComparison });
      }
    }
  }
  async function saveAnalysis() {
    if (busy || !canStart() || !analysis || savedArtifact || !artifacts || !current()) return;
    const mine = generation;
    busy = true; setBusy(true); controls(); setCaptureLabel(saveStatus, "Saving…");
    try {
      const result = await artifacts.save(analysis);
      if (current() && mine === generation) {
        savedArtifact = result;
        setCaptureLabel(saveStatus, "Analysis saved to Artifacts");
      }
    } catch (error) {
      if (current() && mine === generation) setCaptureLabel(saveStatus, browserArtifactSaveMessage(error));
    } finally { busy = false; setBusy(false); if (current()) controls(); }
  }
  question?.addEventListener("input", controls);
  toolbar.append(refresh, ask, summarize, cancel); element.append(field, hint, destination, toolbar);
  if (actions.openModelSettings) toolbar.append(button("Configure shared models", actions.openModelSettings));
  if (translation) element.append(translation);
  element.append(imageReview.element, status, answerContext.element, imageReview.resultSource, answerSources, answer);
  if (artifacts) element.append(save, open, saveStatus);
  if (notes) element.append(noteSlot);
  controls();
  if (actions.autoLoad()) queueMicrotask(() => void load());
  return { element, compare, controls, refreshLanguage, reviewImage, cancel: cancelRequest, dispose() {
    if (disposed) return; disposed = true; generation += 1;
    question?.removeEventListener("input", controls);
    selectionScope?.removeEventListener("change", updateSendLabels);
    selectionScope?.removeEventListener("change", controls);
    clearImage();
    comparison = undefined;
    showComparisonSources();
    cancelRequest();
  } };
}
