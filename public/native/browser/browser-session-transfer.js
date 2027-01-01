import { t } from "../studio-browser-sdk.js";
import { labelControl } from "./browser-control-labels.js";
import { createSessionSelection } from "./browser-session-selection.js";
import { showSessionPreview } from "./browser-session-preview.js";

export function showSessionTransfer({ state, request, restored, onClose }) {
  const make = (tag, text) => {
    const el = document.createElement(tag);
    if (text) el.textContent = t(text);
    return el;
  };
  const dialog = make("dialog");
  dialog.className = "browser-tab-search-dialog browser-profile-backup browser-session-transfer ui-panel";
  labelControl(dialog, "Exchange saved tabs", "aria-label");
  const heading = make("h2");
  function btn(text, handler) {
    const b = make("button", text);
    b.type = "button";
    b.className = "ui-button";
    b.onclick = handler;
    return b;
  }
  function action(text, handler) {
    const button = btn("", handler);
    labelControl(button, text, "text");
    return button;
  }
  const status = make("p");
  status.setAttribute("role", "status");
  const preview = make("section");
  preview.tabIndex = -1;
  labelControl(preview, "Tabs to add", "aria-label");
  const actions = make("footer");
  const close = action("Close", () => dialog.close());
  actions.append(close);
  let review = null,
    busy = false;
  let lookup;
  const fieldset = make("fieldset");
  async function run(work, trigger) {
    if (busy) return;
    busy = true;
    fieldset.disabled = true;
    status.textContent = "";
    try {
      await work();
    } catch (e) {
      status.textContent = t(String(e?.message ?? e));
    } finally {
      busy = false;
      fieldset.disabled = false;
      if (dialog.open) {
        const focus = review ? preview : trigger;
        focus.focus({ preventScroll: true });
        (status.textContent ? status : focus).scrollIntoView?.({ block: "nearest" });
      }
    }
  }
  async function discard() {
    const old = review;
    review = null;
    lookup?.dispose?.();
    lookup = undefined;
    preview.removeAttribute("aria-describedby");
    preview.replaceChildren();
    actions.replaceChildren(close);
    if (old && dialog.open) fieldset.prepend(selected.list, selected.selection, save);
    if (old) await request({ kind: "cancel", reviewId: old.reviewId });
  }
  const save = action("Save selected tabs", () =>
    run(async () => {
      const ids = selected.ids();
      if (!ids.length) throw Error("Select tabs to export");
      const result = await request({
        kind: "export",
        profile: state.profileId,
        revision: state.session.revision,
        ids,
      });
      if (result) {
        const message = result.downloadStarted ? t("Session download requested") : t("Tabs saved");
        status.textContent = `${message} · ${result.saved} / ${ids.length}`;
      }
    }, save),
  );
  save.classList.add("ui-button--primary");
  const selected = createSessionSelection({ tabs: state.session.tabs, make, btn, save });
  const choose = action("Review session file", () =>
    run(async () => {
      await discard();
      const result = await request({ kind: "preview" });
      if (!result) return;
      if (!dialog.open) {
        await request({ kind: "cancel", reviewId: result.reviewId });
        return;
      }
      review = result;
      const apply = action("Add tabs to this profile", () => {
        if (apply.disabled || !dialog.open || !apply.isConnected || result !== review) return;
        return run(async () => {
          const added = review.tabs;
          let session;
          try {
            session = await request({ kind: "apply", confirmed: true, reviewId: review.reviewId });
          } catch (error) {
            await discard().catch(() => {});
            throw error;
          }
          review = null;
          restored(session, added);
          dialog.close();
        }, choose);
      });
      apply.classList.add("ui-button--primary");
      selected.list.remove();
      selected.selection.remove();
      save.remove();
      lookup = showSessionPreview({ preview, review, existing: state.session.tabs, apply, make });
      actions.append(apply);
    }, choose),
  );
  fieldset.append(
    selected.list,
    selected.selection,
    save,
    choose,
    preview,
    actions,
  );
  const explanation = make("p");
  labelControl(explanation, "Only web addresses and groups are saved. Query strings and fragments are removed.", "text");
  labelControl(heading, "Exchange saved tabs", "text");
  dialog.append(
    heading,
    explanation,
    fieldset,
    status,
  );
  dialog.oncancel = (e) => {
    if (busy) e.preventDefault();
  };
  dialog.addEventListener("keydown", event => {
    if (busy || !lookup?.input || event.isComposing || event.keyCode === 229 || event.altKey || event.shiftKey) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
      event.preventDefault();
      event.stopPropagation();
      lookup.input.focus();
      lookup.input.select();
    }
  });
  const refresh = () => lookup?.refresh();
  window.addEventListener("zicode:locale-changed", refresh);
  dialog.onclose = () => {
    window.removeEventListener("zicode:locale-changed", refresh);
    void discard().catch(() => {});
    dialog.remove();
    onClose();
  };
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}
