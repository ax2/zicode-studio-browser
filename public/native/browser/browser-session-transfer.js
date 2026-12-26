import { t } from "../studio-browser-sdk.js";
import { createSessionSelection } from "./browser-session-selection.js";

export function showSessionTransfer({ state, request, restored, onClose }) {
  const make = (tag, text) => {
    const el = document.createElement(tag);
    if (text) el.textContent = t(text);
    return el;
  };
  const dialog = make("dialog");
  dialog.className = "browser-tab-search-dialog browser-profile-backup browser-session-transfer ui-panel";
  dialog.setAttribute("aria-label", t("Exchange saved tabs"));
  const heading = make("h2", "Exchange saved tabs");
  function btn(text, handler) {
    const b = make("button", text);
    b.type = "button";
    b.className = "ui-button";
    b.onclick = handler;
    return b;
  }
  const status = make("p");
  status.setAttribute("role", "status");
  const preview = make("section");
  const actions = make("footer");
  const close = btn("Close", () => dialog.close());
  actions.append(close);
  let review = null,
    busy = false;
  const profile = make("p");
  profile.textContent = `${t("Target browser profile")} · ${state.profileName || state.profileId}`;
  const fieldset = make("fieldset");
  async function run(work) {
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
    }
  }
  async function discard() {
    const old = review;
    review = null;
    preview.replaceChildren();
    actions.replaceChildren(close);
    if (old) await request({ kind: "cancel", reviewId: old.reviewId });
  }
  const save = btn("Save selected tabs", () =>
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
    }),
  );
  const selected = createSessionSelection({ tabs: state.session.tabs, make, btn, save });
  const choose = btn("Review session file", () =>
    run(async () => {
      await discard();
      const result = await request({ kind: "preview" });
      if (!result) return;
      if (!dialog.open) {
        await request({ kind: "cancel", reviewId: result.reviewId });
        return;
      }
      profile.textContent = `${t("Target browser profile")} · ${result.profile}`;
      review = result;
      const urls = make("ol");
      for (const tab of review.tabs) {
        const li = make("li");
        li.textContent = tab.url;
        urls.append(li);
      }
      const hint = make("p");
      const counts = [`${t("Tabs to add")} · ${review.tabs.length}`];
      if (review.skipped) {
        const reasons = review.skipReasons;
        const details = [];
        if (reasons?.unsupported) details.push(`${t("Unsupported address")} ${reasons.unsupported}`);
        if (reasons?.credentials) details.push(`${t("Contains credentials")} ${reasons.credentials}`);
        if (reasons?.tooLong) details.push(`${t("Address too long")} ${reasons.tooLong}`);
        counts.push(`${t("Skipped tabs")} · ${review.skipped}`, ...details);
      }
      hint.className = "browser-session-counts";
      for (const count of counts) {
        const item = make("span");
        item.textContent = count;
        hint.append(item);
      }
      const apply = btn("Add tabs to this profile", () =>
        run(async () => {
          const added = review.tabs;
          const session = await request({
            kind: "apply",
            confirmed: true,
            reviewId: review.reviewId,
          });
          review = null;
          restored(session, added);
          dialog.close();
        }),
      );
      apply.classList.add("ui-button--primary");
      apply.disabled = !review.tabs.length;
      preview.append(profile, urls, hint);
      actions.append(apply);
    }),
  );
  fieldset.append(
    selected.list,
    selected.selection,
    save,
    choose,
    preview,
    actions,
  );
  dialog.append(
    heading,
    make("p", "Only web addresses and groups are saved. Query strings and fragments are removed."),
    fieldset,
    status,
  );
  dialog.oncancel = (e) => {
    if (busy) e.preventDefault();
  };
  dialog.onclose = () => {
    void discard().catch(() => {});
    dialog.remove();
    onClose();
  };
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}
