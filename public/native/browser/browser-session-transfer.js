import { t } from "../studio-browser-sdk.js";
import { createSessionSelection, sessionAddressLabel } from "./browser-session-selection.js";
import { createTabGroupLabel } from "./browser-tab-group-labels.js";
import { groupBrowserTabs } from "./browser-tab-order.js";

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
  preview.tabIndex = -1;
  preview.setAttribute("aria-label", t("Tabs to add"));
  const actions = make("footer");
  const close = btn("Close", () => dialog.close());
  actions.append(close);
  let review = null,
    busy = false;
  const profile = make("p");
  profile.textContent = `${t("Target browser profile")} · ${state.profileName || state.profileId}`;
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
    preview.replaceChildren();
    actions.replaceChildren(close);
    if (old && dialog.open) fieldset.prepend(selected.list, selected.selection, save);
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
    }, save),
  );
  save.classList.add("ui-button--primary");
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
      const ordered = groupBrowserTabs(review.tabs);
      const groupLabel = createTabGroupLabel(ordered);
      for (const tab of ordered) {
        const li = make("li");
        if (tab.group?.name) {
          const group = make("bdi");
          group.setAttribute("translate", "no");
          group.textContent = groupLabel(tab.group);
          li.append(group);
        }
        li.append(sessionAddressLabel(tab.url));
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
        }, choose),
      );
      apply.classList.add("ui-button--primary");
      apply.disabled = !review.tabs.length;
      selected.list.remove();
      selected.selection.remove();
      save.remove();
      preview.append(profile, hint, urls);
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
