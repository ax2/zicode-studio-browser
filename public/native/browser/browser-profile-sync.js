import { randomId, t } from "../studio-browser-sdk.js";
import { searchProviders } from "./browser-address.js";
import { createBookmarkSyncTree } from "./browser-bookmark-sync-tree.js";

const labels = { userAgent: "User-Agent", searchEngine: "Search engine", verticalTabs: "Tab layout" };
const bookmarkTransferLimit = 128;
const uncertainResult = "Could not confirm the sync result. Check the current profile before trying again.";
const staleReviewMessage = "Browser sync changed; review the operation again";
const approvals = {
  pair: "Approve pairing",
  send: "Approve and create transfer",
  receive: "Approve and apply settings",
  sendBookmarks: "Approve bookmark transfer",
  receiveBookmarks: "Approve and add bookmarks",
  revoke: "Revoke pairing",
};

function matchesPreview(request, details) {
  if (!details) return false;
  if (request === "previewBookmarkHistory") return details.kind === "receiveBookmarks" && details.restoring === true;
  if (request === "previewSettingHistory") return details.kind === "receive" && details.restoring === true;
  if (details.restoring) return false;
  switch (request) {
    case "previewPeer": return details.kind === "pair";
    case "previewRevoke": return details.kind === "revoke";
    case "previewSend": return details.kind === "send";
    case "previewBookmarkSend": return details.kind === "sendBookmarks";
    case "previewReceive": return details.kind === "receive" || details.kind === "receiveBookmarks";
    default: return false;
  }
}

function node(tag, text) {
  const element = document.createElement(tag);
  if (text && tag === "label") element.append(node("span", text));
  else if (text) {
    element.dataset.i18nText = text;
    element.textContent = t(text);
  }
  return element;
}

function button(label, action, primary = false) {
  const control = node("button", label);
  control.type = "button";
  control.className = `ui-button ui-button--${primary ? "primary" : "secondary"}`;
  control.onclick = action;
  return control;
}

function textField(label, value, readOnly = false, limit = 0) {
  const wrapper = node("label", label);
  const field = document.createElement("textarea");
  field.className = "ui-input";
  field.rows = 2;
  field.value = value;
  field.readOnly = readOnly;
  field.spellcheck = false;
  if (limit) field.maxLength = limit;
  wrapper.append(field);
  return [wrapper, field];
}

function settingValue(field, value) {
  if (value === null) return t("Inherited default");
  if (field === "searchEngine") return t(searchProviders.find(([id]) => id === value)?.[1] ?? value);
  if (field === "verticalTabs") return t(value ? "Vertical tabs" : "Horizontal tabs");
  return value;
}

function renderChanges(changes) {
  const list = node("dl");
  for (const { field, current, value } of changes) {
    list.append(node("dt", labels[field]));
    const description = node("dd");
    description.textContent = current === undefined
      ? settingValue(field, value)
      : `${settingValue(field, current)} → ${settingValue(field, value)}`;
    list.append(description);
  }
  return list;
}

export function showBrowserProfileSync({ profiles, request, onRestore, onClose }) {
  const dialog = node("dialog");
  dialog.className = "browser-tab-search-dialog browser-profile-sync ui-panel";
  dialog.dataset.i18nAriaLabel = "Browser profile sync";
  dialog.setAttribute("aria-label", t("Browser profile sync"));
  const heading = node("h2", "Browser profile sync");
  const profileLabel = node("label", "Browser profile");
  const target = document.createElement("select");
  target.className = "ui-select";
  const defaultProfile = node("option", "Default browser profile");
  defaultProfile.value = profiles.defaultProfileId;
  target.add(defaultProfile);
  for (const { id, name } of profiles.profiles) {
    const option = new Option(name, id);
    option.setAttribute("translate", "no");
    target.add(option);
  }
  target.value = profiles.currentProfileId;
  profileLabel.append(target);
  const content = node("section");
  const preview = node("section");
  const status = node("p");
  status.setAttribute("role", "status");
  const error = node("p");
  error.setAttribute("role", "alert");
  const close = button("Close", () => dialog.close());
  let busy = false;
  let review = null;
  let revision = 0;
  let nextFocus, nextConfirmation;

  let visibleTree;
  const versionLabels = new Map();
  function clearPreview() {
    visibleTree = undefined;
    preview.replaceChildren();
  }
  function refreshLanguage() {
    for (const [option, label] of versionLabels) option.textContent = label();
    visibleTree?.refreshLanguage();
    review?.refreshProfile?.();
  }

  function call(kind, args) {
    return request({ kind, profileId: target.value, ...args });
  }

  // Cancelling a previous review can outlive the dialog that requested its replacement.
  function profileContext() {
    const at = revision, profileId = target.value;
    return { profileId, current: () => dialog.open && at === revision && target.value === profileId };
  }

  async function discard() {
    const result = review;
    review = null;
    clearPreview();
    if (result) {
      await request({ kind: "cancel", reviewId: result.reviewId });
    }
  }

  function clearVersionError() {
    if (error.parentNode !== content) return;
    error.textContent = "";
    delete error.dataset.i18nText;
    close.before(error);
  }

  function discardOnEdit(kind) {
    if (kind === "previewBookmarkHistory") clearVersionError();
    if (review?.kind !== kind) return;
    // Invalidate locally before awaiting the host. Keep the field editable during cancellation.
    void discard().catch(() => {});
  }

  async function run(task) {
    if (busy || !dialog.open) return;
    busy = content.inert = preview.inert = target.disabled = close.disabled = true;
    clearVersionError();
    status.textContent = error.textContent = "";
    try {
      await task();
    } catch (cause) {
      if (dialog.open) error.textContent = t(String(cause?.message ?? cause));
    } finally {
      busy = content.inert = preview.inert = target.disabled = close.disabled = false;
      if (dialog.open && nextConfirmation) status.textContent = t(nextConfirmation);
      nextConfirmation = undefined;
      if (dialog.open && nextFocus?.isConnected) nextFocus.focus();
      if (dialog.open && error.parentNode === content) error.scrollIntoView?.({ block: "nearest" });
      nextFocus = undefined;
    }
  }

  function checkDevice(fingerprint, operation) {
    const text = node("label", operation === "revoke"
      ? "I reviewed the displayed fingerprint and want to revoke this pairing on this device."
      : "I verified this complete fingerprint with the other device.");
    const input = document.createElement("input");
    input.type = "checkbox";
    text.prepend(input);
    const code = node("code");
    code.textContent = fingerprint;
    return { input, text, code };
  }

  function requireFreshBookmarkSelection(chooser, cause) {
    clearPreview();
    nextFocus = chooser;
    throw new Error("Bookmarks changed. Open the bookmark chooser again.", { cause });
  }

  function reviewButton(label, kind, readArgs) {
    const trigger = button(label, () => void run(() => reviewOperation(kind, readArgs?.(), trigger)));
    return trigger;
  }

  async function submitReview(command, args, current, retryButton) {
    // Approval may consume the review even if the reply never arrives. Never cancel or replay it.
    const { reviewId, kind } = review;
    review = null;
    try {
      return await call(command, { reviewId, ...args });
    } catch (cause) {
      if (current()) {
        if (kind === "previewBookmarkSend" && (cause?.message ?? cause) === staleReviewMessage) {
          requireFreshBookmarkSelection(retryButton, cause);
        }
        clearPreview();
        nextFocus = retryButton;
      }
      throw cause;
    }
  }

  async function reviewOperation(kind, args, retryButton, versionCount) {
    // Keep the sender choices visible until the Host returns a valid preview.
    const bookmarkSend = kind === "previewBookmarkSend";
    const expectedRows = bookmarkSend && visibleTree.transferRows(args.bookmarkIds);
    const { profileId, current } = profileContext();
    if (!bookmarkSend) await discard();
    if (!current()) return;
    let result;
    try {
      result = await call(kind, args);
    } catch (cause) {
      if (bookmarkSend && current() && (cause?.message ?? cause) === staleReviewMessage) {
        requireFreshBookmarkSelection(retryButton, cause);
      }
      throw cause;
    }
    if (!result?.reviewId) throw new Error("Browser sync preview is unavailable");
    if (!current() || result.profileId !== profileId) {
      await request({ kind: "cancel", reviewId: result.reviewId });
      return;
    }
    const { peerFingerprint, peerProfileId, preview: details, reviewId } = result;
    // Build the entire tree before exposing a confirmation or replacing the sender's choices.
    const receivingBookmarks = details?.kind === "receiveBookmarks";
    let bookmarkTree;
    try {
      if (!matchesPreview(kind, details) || typeof peerFingerprint !== "string" || !peerFingerprint.trim()) {
        throw new Error("Browser sync preview is unavailable");
      }
      if (receivingBookmarks || bookmarkSend) {
        // The stored count covers the whole tree, including empty folders and excluded entries.
        if (kind === "previewBookmarkHistory" && details.tree?.folders?.length + details.tree?.bookmarks?.length !== versionCount) {
          throw new Error("This bookmark version is unavailable. Review another version.");
        }
        bookmarkTree = createBookmarkSyncTree(details.tree, receivingBookmarks ? {
          selectable: true, restoring: details.restoring, selectionExclusions: details.selectionExclusions,
          linkChanges: details.linkChanges, onSelection: () => updateApproval(),
        } : {});
        if (bookmarkSend && JSON.stringify(bookmarkTree.transferRows()) !== JSON.stringify(expectedRows)) {
          throw new Error("Browser sync preview is unavailable");
        }
      }
    } catch (cause) {
      nextFocus = retryButton;
      try { await request({ kind: "cancel", reviewId }); } catch { /* Keep the original preview error. */ }
      if (current() && kind === "previewBookmarkHistory") {
        retryButton.after(error);
        error.dataset.i18nText = cause.message;
      }
      throw cause;
    }
    if (bookmarkSend) clearPreview();
    visibleTree = bookmarkTree;
    const pending = { kind, reviewId };
    review = pending;
    const peer = checkDevice(peerFingerprint, details.kind);
    const bookmarkSelection = receivingBookmarks ? bookmarkTree : undefined;
    const keepVersion = document.createElement("input");
    keepVersion.type = "checkbox";
    const information = node("p");
    const profile = node("code");
    profile.textContent = peerProfileId;
    information.append(node("span", "Other device's browser profile"), " ", profile);
    const selected = node("p");
    pending.refreshProfile = () => {
      selected.textContent = t("Selected profile") + " · " + target.selectedOptions[0].textContent;
    };
    pending.refreshProfile();
    const hasChanges = Object.keys(details.linkChanges ?? {}).length > 0;
    const actionTitle = details.restoring
      ? (details.kind === "receive" ? "Restore reviewed settings" : "Restore selected bookmarks")
      : hasChanges ? "Approve selected bookmark changes" : approvals[details.kind];
    const approve = button(actionTitle, () => {
      if (!current() || review !== pending || approve.disabled) return;
      void run(async () => {
        const approved = await submitReview("approve", {
          fingerprint: peerFingerprint, confirmed: peer.input.checked,
          ...bookmarkSelection?.approval(),
          ...(keepVersion.checked ? { keepVersion: true } : {}),
        }, current, retryButton);
        if (!current()) return;
        clearPreview();
        const expectedKind = bookmarkSend ? "send" : details.kind;
        if (approved?.kind !== expectedKind ||
            (expectedKind === "send" && (typeof approved.transfer !== "string" || !approved.transfer.trim()))) {
          nextFocus = retryButton;
          throw new Error(uncertainResult);
        }
        if (approved.kind === "send") {
          preview.append(textField("Encrypted transfer code", approved.transfer, true)[0]);
        } else if (approved.kind === "receive") {
          await refresh({ confirmation: "Browser sync settings applied", restoreSettings: true });
        } else if (approved.kind === "receiveBookmarks") {
          await refresh({ confirmation: details.restoring ? "Bookmark version restored" :
            hasChanges ? "Selected bookmark changes applied" : "Browser bookmarks added" });
        } else {
          await refresh({ confirmation: approved.kind === "pair" ? "Browser sync device paired" : "Browser sync device revoked" });
        }
      });
    }, true);
    const cancel = button("Cancel", () => void run(discard));
    const updateApproval = () => {
      approve.disabled = !peer.input.checked || Boolean(bookmarkSelection && !bookmarkSelection.approval()?.bookmarkIds.length);
    };
    updateApproval();
    peer.input.onchange = updateApproval;
    preview.append(node("h3", actionTitle), selected, information, peer.code);
    if (details.changes) preview.append(renderChanges(details.changes));
    if (details.kind === "receive") {
      if (details.restoring) {
        preview.append(node("p", "Restore only the settings shown here and save a new local version. Pairing will stay unchanged."));
      } else {
        const keep = node("label", "Save the received settings as a local version");
        keep.prepend(keepVersion);
        preview.append(keep, node("small", "Keep the last 10 settings versions until this pairing is revoked."));
      }
    }
    if (bookmarkSend) preview.append(bookmarkTree.element);
    if (receivingBookmarks) {
      preview.append(node("p", details.restoring
        ? "Select entries to restore and review any changes to your current bookmarks."
        : hasChanges
        ? "Select entries to add or restore. Review the arrows and choose a version for each conflict."
        : "Selected entries will be added to this window's bookmarks."), bookmarkSelection.element);
      if (details.restoring) {
        preview.append(node("p", "Restoring saves a new local version. Other bookmarks and pairing stay unchanged."));
      } else {
        const keep = node("label", "Save a local version of the selected bookmarks after applying");
        keep.prepend(keepVersion);
        preview.append(keep, node("small", "Keep up to 10 versions with parent folders, without URL queries or fragments. Revoking removes this history."));
      }
    }
    if (details.kind === "pair" && details.bookmarkScope) {
      preview.append(node("p", "This pairing can transfer bookmarks in this window."));
    }
    if (details.kind === "revoke") {
      preview.append(node("p", "Revoking also removes local settings and bookmark versions for this pairing."));
      preview.append(node("p", "This revokes the local pairing. If you still have the other device, revoke its pairing there too."));
    }
    const actions = node("div");
    actions.className = "ui-toolbar";
    actions.append(cancel, approve);
    preview.append(peer.text, actions);
    nextFocus = peer.input;
  }

  async function showBookmarkCatalog(chooser) {
    const { current } = profileContext();
    await discard();
    if (!current()) return;
    const catalog = await call("bookmarkCatalog");
    if (!current()) return;
    const { revision: expectedRevision, tree } = catalog;
    const total = node("p");
    total.id = "bookmark-transfer-count-" + randomId();
    total.setAttribute("aria-live", "polite");
    total.setAttribute("aria-atomic", "true");
    const label = node("span", "Transfer total including parent folders");
    const limitHint = node("span", "Choose fewer bookmarks for this transfer");
    function updateCount(selected) {
      const count = choose.countWithParents(selected);
      const over = count > bookmarkTransferLimit;
      total.replaceChildren(label, ` · ${count} / ${bookmarkTransferLimit}`);
      if (over) total.append(" · ", limitHint);
      reviewBookmarks.disabled = !count || over;
    }
    const choose = createBookmarkSyncTree(tree, { selectable: true, onSelection: updateCount });
    visibleTree = choose;
    const reviewBookmarks = button("Review bookmarks to send", () => void run(() => reviewOperation("previewBookmarkSend", {
      expectedRevision, bookmarkIds: choose.selection(),
    }, chooser)));
    reviewBookmarks.setAttribute("aria-describedby", total.id);
    updateCount([]);
    preview.append(node("p", "Web addresses are shared without query parameters or fragments."), choose.element, total,
      button("Cancel", () => void run(discard)), reviewBookmarks);
  }

  async function reviewRecovery(retryButton) {
    const { profileId, current } = profileContext();
    await discard();
    if (!current()) return;
    const result = await call("previewRecovery");
    const { reviewId, affectedProfileCount } = result ?? {};
    const hasReview = typeof reviewId === "string" && reviewId.trim().length > 0;
    if (!current() || !hasReview || result?.profileId !== profileId ||
        !Number.isSafeInteger(affectedProfileCount) || affectedProfileCount < 0) {
      if (hasReview) {
        try { await request({ kind: "cancel", reviewId }); } catch { /* The preview is unusable either way. */ }
      }
      if (!current()) return;
      nextFocus = retryButton;
      throw new Error("Browser sync preview is unavailable");
    }
    const pending = { reviewId };
    review = pending;
    const consent = node("label", "I understand that all browser sync pairings on this device must be set up again.");
    const confirm = document.createElement("input");
    confirm.type = "checkbox";
    consent.prepend(confirm);
    const approve = button("Rebuild sync identity", () => {
      if (!current() || review !== pending || !confirm.checked) return;
      void run(async () => {
        const approved = await submitReview("approveRecovery", { confirmed: true }, current, retryButton);
        if (!current()) return;
        if (approved?.kind !== "identityRecovered") {
          clearPreview();
          nextFocus = retryButton;
          throw new Error(uncertainResult);
        }
        await refresh({ confirmation: "Browser sync identity rebuilt. Pair your devices again." });
      });
    }, true);
    approve.disabled = true;
    confirm.onchange = () => { approve.disabled = !confirm.checked; };
    const actions = node("div");
    actions.className = "ui-toolbar";
    actions.append(button("Cancel", () => void run(discard)), approve);
    const affected = node("p", "Browser profiles with saved sync information");
    affected.append(document.createTextNode(` · ${affectedProfileCount}`));
    preview.append(node("h3", "Review browser sync recovery"),
      node("p", "This affects all browser profiles on this device. Older transfer codes cannot be recovered."),
      affected, node("p", "Your bookmarks, settings, tabs and website data are kept."), consent, actions);
    nextFocus = confirm;
  }

  async function refresh({ confirmation, restoreSettings = false } = {}) {
    // Never leave controls for the old profile next to a newly selected profile.
    versionLabels.clear();
    content.replaceChildren();
    const { profileId, current } = profileContext();
    let state;
    try {
      await discard();
      if (!current()) return;
      if (restoreSettings) {
        await onRestore(profileId);
        if (!current()) return;
        restoreSettings = false;
      }
      state = await call("state");
    } catch (cause) {
      if (!current()) return;
      // A successful approval is final. Retry only reads, never the operation.
      const retry = button("Reload sync status", () => {
        if (!current() || !retry.isConnected) return;
        void run(() => {
          nextFocus = target;
          return refresh({ confirmation, restoreSettings });
        });
      });
      content.append(retry);
      if (confirmation) {
        const hint = node("p", "Reloading the sync status will not repeat the operation.");
        hint.id = "browser-sync-reload-hint";
        retry.setAttribute("aria-describedby", hint.id);
        content.append(hint);
      }
      nextFocus = retry;
      throw cause;
    } finally {
      if (current()) nextConfirmation = confirmation;
    }
    if (!current()) return;
    if (state.identityRecovery) {
      const reason = state.identityRecovery === "keyUnreadable"
        ? "Windows could not read this browser sync identity."
        : "Saved browser sync information has no local identity.";
      content.append(node("p", reason));
      if (state.canReviewRecovery) {
        const recover = button("Review sync recovery", () => void run(() => reviewRecovery(recover)));
        content.append(recover);
      } else {
        content.append(node("p", "Select this window's active browser profile to review recovery."));
      }
      return;
    }
    const own = node("p", "This device's fingerprint");
    const fingerprint = node("code");
    fingerprint.textContent = state.deviceFingerprint;
    const ownProfile = node("p", "This browser profile ID");
    const profileCode = node("code");
    profileCode.textContent = profileId;
    content.append(own, fingerprint, ownProfile, profileCode, textField("Public pairing code", state.card, true)[0]);
    if (!state.peerFingerprint) {
      const [wrapper, card] = textField("Other device's public pairing code", "", false, 4096);
      card.oninput = () => discardOnEdit("previewPeer");
      content.append(node("p", "Approve the pairing in both browser profiles."), wrapper,
        reviewButton("Review pairing", "previewPeer", () => ({ card: card.value.trim() })));
      return;
    }
    const peer = node("p", "Paired device");
    const paired = node("code");
    paired.textContent = state.peerFingerprint;
    const scope = node("fieldset");
    scope.append(node("legend", "Settings to transfer"));
    const fields = Object.entries(labels).map(([field, label]) => {
      const wrapper = node("label", label);
      const control = document.createElement("input");
      control.type = "checkbox";
      control.value = field;
      control.onchange = () => discardOnEdit("previewSend");
      wrapper.prepend(control);
      scope.append(wrapper);
      return control;
    });
    const send = reviewButton("Review settings to send", "previewSend", () => ({
      fields: fields.filter(input => input.checked).map(input => input.value),
    }));
    const [wrapper, transfer] = textField("Received encrypted transfer code", "", false, 132 * 1024);
    transfer.oninput = () => discardOnEdit("previewReceive");
    const receive = reviewButton("Review received settings", "previewReceive", () => ({ transfer: transfer.value.trim() }));
    const revoke = reviewButton("Review revocation", "previewRevoke");
    function appendVersions(items, label, action, kind) {
      if (items == null) return;
      const historyItems = Array.isArray(items) ? items : [];
      // The preview request carries only the ID. Neither copy of a duplicate is unambiguous.
      const ids = new Set(), duplicates = new Set();
      for (const item of historyItems) {
        if (ids.has(item?.id)) duplicates.add(item?.id);
        ids.add(item?.id);
      }
      const available = historyItems.filter(item =>
        typeof item?.id === "string" && item.id.trim() && !duplicates.has(item.id) &&
        Number.isSafeInteger(item.count) && item.count >= 0 &&
        (kind !== "previewBookmarkHistory" || (item.count > 0 && item.count <= bookmarkTransferLimit)) &&
        Number.isSafeInteger(item.created) && Number.isFinite(new Date(item.created * 1000).getTime()));
      if (available.length !== items.length || !Array.isArray(items)) {
        content.append(node("p", kind === "previewBookmarkHistory"
          ? "Some local bookmark versions are unavailable."
          : "Some local settings versions are unavailable."));
      }
      if (!available.length) return;
      const history = node("label", label);
      const versions = node("select");
      versions.className = "ui-select";
      for (const [index, { id, created, count }] of available.entries()) {
        // Same-second saves can have the same count. Keep the host's order across locale changes.
        const number = available.length > 1 ? "#" + (index + 1) + " · " : "";
        const prefix = number + new Date(created * 1000).toLocaleString() + " · " + count + " ";
        const versionLabel = () => prefix + t(count === 1 ? "entry" : "entries");
        const option = new Option(versionLabel(), id);
        versionLabels.set(option, versionLabel);
        versions.add(option);
      }
      versions.onchange = () => discardOnEdit(kind);
      history.append(versions);
      const restore = button(action, () => void run(() => {
        const version = available[versions.selectedIndex];
        if (!version || version.id !== versions.value) throw new Error("Browser sync preview is unavailable");
        return reviewOperation(kind, { snapshot: version.id }, restore, version.count);
      }));
      content.append(history, restore);
    }
    content.append(peer, paired, scope, send);
    appendVersions(state.settingHistory, "Local settings versions", "Preview settings version", "previewSettingHistory");
    if (state.bookmarkReady) {
      const chooseBookmarks = button("Choose bookmarks to send", () => void run(() => showBookmarkCatalog(chooseBookmarks)));
      content.append(chooseBookmarks);
      appendVersions(state.bookmarkHistory, "Local bookmark versions", "Preview bookmark version", "previewBookmarkHistory");
    } else if (state.bookmarkScope) {
      content.append(node("p", "Pair this browser profile in the window whose bookmarks you want to transfer"));
    }
    content.append(wrapper, receive, revoke);
  }

  target.onchange = () => { revision++; void run(refresh); };
  dialog.oncancel = event => { if (busy) event.preventDefault(); };
  window.addEventListener("zicode:locale-changed", refreshLanguage);
  dialog.onclose = () => {
    window.removeEventListener("zicode:locale-changed", refreshLanguage);
    revision++;
    void discard().catch(() => {});
    dialog.remove();
    onClose();
  };
  dialog.append(heading, node("p", "Exchange pairing and transfer codes manually."), profileLabel,
    content, preview, status, error, close);
  document.body.append(dialog);
  dialog.showModal();
  void run(refresh);
  return dialog;
}
