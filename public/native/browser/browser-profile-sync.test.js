import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { getLocale, setLocale, t } from "../../i18n.js";
import { setupBrowserApp } from "./browser-app.js";
import { showBrowserProfileSync } from "./browser-profile-sync.js";
import { checkBookmarkRetry } from "../../../scripts/probes/bookmark-approval-retry.mjs";

const prototype = HTMLDialogElement.prototype;
const original = Object.getOwnPropertyDescriptors(prototype);
const locale = getLocale();
const source = "synthetic-a", target = "synthetic-b", peer = "synthetic-c";
const fingerprint = "a".repeat(64);
const profiles = { defaultProfileId: source, currentProfileId: source, profiles: [{ id: target, name: "Studio profile B" }] };
const bookmark = (id, title, position) => ({ id, title, position, url: "https://example.test/", folderId: null });
const senderState = () => ({
  deviceFingerprint: "b".repeat(64), card: "public-code", peerFingerprint: fingerprint, bookmarkReady: true,
});
const senderPreview = (profileId, bookmarks) => ({
  reviewId: "pending-bookmarks", profileId, peerFingerprint: fingerprint, peerProfileId: peer,
  preview: { kind: "sendBookmarks", tree: { folders: [], bookmarks } },
});
let app;

beforeEach(() => {
  setLocale("en");
  vi.stubGlobal("ResizeObserver", class { observe() {} });
  Object.defineProperty(prototype, "showModal", { configurable: true, value() { this.open = true; } });
  Object.defineProperty(prototype, "close", { configurable: true, value() { this.open = false; this.dispatchEvent(new Event("close")); } });
});

afterEach(async () => {
  await app?.canDeactivate();
  app = null;
  document.body.replaceChildren();
  for (const name of ["showModal", "close"]) {
    if (original[name]) Object.defineProperty(prototype, name, original[name]);
    else delete prototype[name];
  }
  vi.unstubAllGlobals();
  setLocale(locale);
});

async function openSync(handler, privateWindow = false) {
  const requests = [];
  const invoke = async (name, args) => {
    if (name === "browser_get_state") return {
      profileId: source, private: privateWindow, searchEngine: "baidu", verticalTabs: true,
      session: { revision: 0, activeTab: null, tabs: [] },
    };
    if (name === "browser_control") {
      if (args.request.kind === "status") return { surfaceRevision: 0, tabs: [] };
      if (args.request.kind === "profileSync") {
        const request = args.request.request;
        requests.push(request);
        return request.kind === "profiles" ? profiles : handler(request);
      }
    }
    return {};
  };
  app = setupBrowserApp({ invoke });
  const root = document.createElement("main");
  document.body.append(root);
  app.renderContent(root);
  await waitFor(() => expect(root.querySelector(".browser-search-engine").disabled).toBe(false));
  const menu = root.querySelector(".browser-options");
  menu.open = true;
  fireEvent.click(root.querySelector('button[data-i18n-text="Browser profile sync"]'));
  if (privateWindow) {
    await app.canDeactivate();
    return { requests };
  }
  const dialog = await within(document.body).findByRole("dialog", { name: t("Browser profile sync") });
  return { screen: within(dialog), requests };
}

it.each(["Choose bookmarks to send", "Preview bookmark version", "Review received settings"])(
  "does not start %s after closing during cancellation of the previous bookmark review", async action => {
    const cancellation = Promise.withResolvers();
    const { screen, requests } = await openSync(({ kind, profileId }) => {
      if (kind === "state") return { ...senderState(), bookmarkHistory: [{ id: "old", created: 1700000000, count: 1 }] };
      if (kind === "cancel") return cancellation.promise;
      if (kind === "previewBookmarkHistory") return {
        reviewId: "pending", profileId, peerProfileId: peer, peerFingerprint: fingerprint,
        preview: { kind: "receiveBookmarks", restoring: true, tree: { folders: [], bookmarks: [bookmark("guide", "Guide", 0)] } },
      };
      throw Error("Unexpected follow-up request");
    });
    const preview = await screen.findByRole("button", { name: "Preview bookmark version" });
    fireEvent.input(screen.getByRole("textbox", { name: "Received encrypted transfer code" }), { target: { value: "sample-code" } });
    preview.click();
    await screen.findByRole("button", { name: "Restore selected bookmarks" });
    screen.getByRole("button", { name: action }).click();
    await waitFor(() => expect(requests.at(-1)).toEqual({ kind: "cancel", reviewId: "pending" }));
    app.deactivate();
    cancellation.resolve();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(requests.map(r => r.kind)).toEqual(["profiles", "state", "previewBookmarkHistory", "cancel"]);
  },
);

it("does not build a late bookmark catalog in a closed sync window", async () => {
  const catalog = Promise.withResolvers();
  const { screen, requests } = await openSync(({ kind }) => kind === "state" ? senderState() : catalog.promise);
  const choose = await screen.findByRole("button", { name: "Choose bookmarks to send" });
  const dialog = choose.closest("dialog");
  choose.click();
  await waitFor(() => expect(requests.at(-1).kind).toBe("bookmarkCatalog"));
  app.deactivate();
  catalog.resolve({ revision: 2, tree: { folders: [], bookmarks: [bookmark("guide", "Late private bookmark", 0)] } });
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(dialog.isConnected).toBe(false);
  expect(dialog.textContent).not.toContain("Late private bookmark");
});

it("cancels an already requested bookmark preview exactly once when it arrives after closing", async () => {
  const reply = Promise.withResolvers();
  const { screen, requests } = await openSync(({ kind }) => {
    if (kind === "state") return { ...senderState(), bookmarkHistory: [{ id: "old", created: 1700000000, count: 1 }] };
    if (kind === "previewBookmarkHistory") return reply.promise;
  });
  const preview = await screen.findByRole("button", { name: "Preview bookmark version" });
  preview.click();
  await waitFor(() => expect(requests.at(-1).kind).toBe("previewBookmarkHistory"));
  await app.canDeactivate();
  app.deactivate();
  reply.resolve({ profileId: source, reviewId: "late-review" });
  await waitFor(() => expect(requests.at(-1)).toEqual({ kind: "cancel", reviewId: "late-review" }));
  expect(requests.map(r => r.kind)).toEqual(["profiles", "state", "previewBookmarkHistory", "cancel"]);
});

it("clears the previous profile even when cancelling its review fails and retries only the new profile", async () => {
  const { screen, requests } = await openSync(({ kind, profileId }) => {
    if (kind === "state") return { ...senderState(), card: profileId };
    if (kind === "previewReceive") return {
      profileId, reviewId: "previous", peerProfileId: peer, peerFingerprint: fingerprint,
      preview: { kind: "receive", changes: [{ field: "searchEngine", current: null, value: "bing" }] },
    };
    if (kind === "cancel") throw Error("Browser sync worker stopped");
  });
  const input = await screen.findByRole("textbox", { name: "Received encrypted transfer code" });
  fireEvent.input(input, { target: { value: "profile-A-only" } });
  screen.getByRole("button", { name: "Review received settings" }).click();
  const approve = await screen.findByRole("button", { name: "Approve and apply settings" });
  const profiles = screen.getByRole("combobox", { name: "Browser profile" });
  await waitFor(() => expect(profiles.disabled).toBe(false));
  fireEvent.change(profiles, { target: { value: target } });
  await screen.findByText("Browser sync worker stopped");
  expect(approve.isConnected).toBe(false);
  expect(input.isConnected).toBe(false);
  expect(screen.queryByRole("textbox", { name: "Public pairing code" })).toBeNull();
  const retry = screen.getByRole("button", { name: "Reload sync status" });
  expect(document.activeElement).toBe(retry);
  retry.click();
  expect((await screen.findByRole("textbox", { name: "Public pairing code" })).value).toBe(target);
  await waitFor(() => expect(document.activeElement).toBe(profiles));
  retry.click();
  expect(screen.getByRole("textbox", { name: "Received encrypted transfer code" }).value).toBe("");
  expect(requests.slice(-2)).toEqual([{ kind: "cancel", reviewId: "previous" }, { kind: "state", profileId: target }]);
});

it("preserves a confirmed restore when reading the updated history fails and retries without writing", async () => {
  let reads = 0;
  const { screen, requests } = await openSync(({ kind, profileId }) => {
    if (kind === "state") {
      if (++reads === 2) throw Error("Browser sync worker stopped");
      return { ...senderState(), bookmarkHistory: [{ id: "saved", created: 1700000000, count: 1 }] };
    }
    if (kind === "previewBookmarkHistory") return {
      profileId, reviewId: "saved-review", peerProfileId: peer, peerFingerprint: fingerprint,
      preview: { kind: "receiveBookmarks", restoring: true, tree: { folders: [], bookmarks: [bookmark("link", "Guide", 0)] } },
    };
    if (kind === "approve") return { kind: "receiveBookmarks" };
  });
  (await screen.findByRole("button", { name: "Preview bookmark version" })).click();
  const restore = await screen.findByRole("button", { name: "Restore selected bookmarks" });
  screen.getByRole("checkbox", { name: /Guide/ }).click();
  screen.getByRole("checkbox", { name: /I verified/ }).click();
  restore.click();
  await screen.findByText("Browser sync worker stopped");
  expect(screen.getByRole("status").textContent).toBe("Bookmark version restored");
  expect(restore.isConnected).toBe(false);
  screen.getByRole("button", { name: "Reload sync status" }).click();
  await screen.findByRole("button", { name: "Preview bookmark version" });
  expect(screen.getByRole("alert").textContent).toBe("");
  expect(requests.map(r => r.kind)).toEqual(["profiles", "state", "previewBookmarkHistory", "approve", "state", "state"]);
});

it.each([
  ["previewPeer", "Review pairing", "Approve pairing", "pair"],
  ["previewRevoke", "Review revocation", "Revoke pairing", "revoke"],
  ["previewSend", "Review settings to send", "Approve and create transfer", "send"],
  ["previewReceive", "Review received settings", "Approve and apply settings", "receive"],
  ["previewSettingHistory", "Preview settings version", "Restore reviewed settings", "receive"],
])("requires a fresh %s confirmation after an interrupted approval", async (kind, action, approval, operation) => {
  let attempt = 0;
  const { screen, requests } = await openSync(request => {
    if (request.kind === "state") return {
      ...senderState(), peerFingerprint: operation === "pair" ? null : fingerprint,
      settingHistory: [{ id: "saved", created: 1700000000, count: 1 }],
    };
    if (request.kind === kind) return {
      profileId: source, peerFingerprint: fingerprint, peerProfileId: peer, reviewId: "attempt-" + ++attempt,
      preview: {
        kind: operation, restoring: Boolean(request.snapshot),
        ...(operation === "send" && { changes: [{ field: "searchEngine", value: "bing" }] }),
        ...(operation === "receive" && { changes: [{ field: "searchEngine", current: null, value: "bing" }] }),
      },
    };
    if (request.kind === "approve") {
      if (request.reviewId === "attempt-1") throw Error("Browser sync worker stopped");
      return { kind: operation, transfer: "synthetic-transfer" };
    }
  });
  const start = await screen.findByRole("button", { name: action });
  if (operation === "send") screen.getByRole("checkbox", { name: "Search engine" }).click();
  if (kind === "previewPeer" || kind === "previewReceive") {
    const input = screen.getByRole("textbox", { name: /Other device's public pairing code|Received encrypted transfer code/ });
    fireEvent.input(input, { target: { value: "synthetic-code" } });
  }
  start.click();
  const stale = await screen.findByRole("button", { name: approval });
  screen.getByRole("checkbox", { name: /fingerprint/ }).click();
  stale.click();
  await screen.findByText("Browser sync worker stopped");
  expect(stale.isConnected).toBe(false);
  expect(document.activeElement).toBe(start);
  start.click();
  const fresh = await screen.findByRole("button", { name: approval });
  expect(fresh.disabled).toBe(true);
  const consent = screen.getByRole("checkbox", { name: /fingerprint/ });
  expect(consent.checked).toBe(false);
  stale.click();
  expect(requests.filter(r => r.kind === "approve")).toHaveLength(1);
  consent.click();
  fresh.click();
  await waitFor(() => expect(screen.getByRole("combobox", { name: "Browser profile" }).disabled).toBe(false));
  expect(requests.filter(r => r.kind === "approve").map(r => r.reviewId)).toEqual(["attempt-1", "attempt-2"]);
  expect(requests.some(r => r.kind === "cancel")).toBe(false);
});

it("consumes identity recovery once, even when the reply is lost or the dialog closes mid-request", async () => {
  let attempt = 0;
  const reply = Promise.withResolvers();
  const { screen, requests } = await openSync(({ kind, profileId }) => {
    if (kind === "state") return { identityRecovery: "keyUnreadable", canReviewRecovery: true };
    if (kind === "previewRecovery") return { profileId, reviewId: "rebuild-" + ++attempt, affectedProfileCount: 2 };
    if (kind === "approveRecovery") {
      if (attempt === 1) throw Error("Browser sync worker stopped");
      return reply.promise;
    }
  });
  const start = await screen.findByRole("button", { name: "Review sync recovery" });
  start.click();
  const stale = await screen.findByRole("button", { name: "Rebuild sync identity" });
  screen.getByRole("checkbox").click();
  stale.click();
  await screen.findByText("Browser sync worker stopped");
  expect(stale.isConnected).toBe(false);
  expect(document.activeElement).toBe(start);
  start.click();
  const fresh = await screen.findByRole("button", { name: "Rebuild sync identity" });
  expect(fresh.disabled).toBe(true);
  stale.click();
  screen.getByRole("checkbox").click();
  fresh.click();
  const dialog = fresh.closest("dialog");
  dialog.close();
  reply.resolve({ kind: "identityRecovered" });
  await reply.promise;
  await waitFor(() => expect(start.closest("section").inert).toBe(false));
  expect(requests.filter(r => r.kind === "approveRecovery").map(r => r.reviewId)).toEqual(["rebuild-1", "rebuild-2"]);
  expect(requests.some(r => r.kind === "cancel")).toBe(false);
  expect(requests.filter(r => r.kind === "state")).toHaveLength(1);
});

it("retries the active profile read after applying settings without replaying an approval", async () => {
  setLocale("zh-CN");
  const onRestore = vi.fn().mockRejectedValueOnce(Error("Browser sync worker stopped")).mockResolvedValue(undefined);
  const request = vi.fn(async ({ kind, profileId }) => {
    if (kind === "state") return senderState();
    if (kind === "previewReceive") return {
      profileId, peerProfileId: peer, peerFingerprint: fingerprint, reviewId: "updated-settings",
      preview: { kind: "receive", changes: [{ field: "verticalTabs", current: false, value: true }] },
    };
    if (kind === "approve") return { kind: "receive" };
  });
  const dialog = showBrowserProfileSync({ profiles, request, onRestore, onClose: vi.fn() });
  const screen = within(dialog);
  (await screen.findByRole("button", { name: t("Review received settings") })).click();
  const approve = await screen.findByRole("button", { name: t("Approve and apply settings") });
  screen.getByRole("checkbox", { name: t("I verified this complete fingerprint with the other device.") }).click();
  approve.click();
  const retry = await screen.findByRole("button", { name: "重新读取同步状态" });
  await waitFor(() => expect(document.activeElement).toBe(retry));
  expect(document.getElementById(retry.getAttribute("aria-describedby")).textContent).toBe("重新读取同步状态不会重复执行刚才的操作。");
  expect(screen.getByRole("alert").textContent).toBe("浏览器同步已停止");
  expect(screen.getByRole("status").textContent).toBe("已应用浏览器配置");
  retry.click();
  await waitFor(() => expect(screen.getByRole("combobox", { name: t("Browser profile") }).disabled).toBe(false));
  expect(onRestore.mock.calls).toEqual([[source], [source]]);
  expect(request.mock.calls.map(([request]) => request.kind)).toEqual(["state", "previewReceive", "approve", "state"]);
  dialog.close();
});

it.each([true, false])("localizes all location choices in the Chinese review (restoring=%s)", async restoring => {
  setLocale("zh-CN");
  const { screen } = await openSync(({ kind, profileId }) => {
    if (kind === "state") return { ...senderState(), bookmarkHistory: [{ id: "snapshot", created: 1700000000, count: 1 }] };
    return {
      profileId, reviewId: "location", peerProfileId: peer, peerFingerprint: fingerprint,
      preview: {
        kind: "receiveBookmarks", restoring,
        tree: { folders: [], bookmarks: [bookmark("guide", "手册", 0)] },
        linkChanges: { guide: { kind: "update", destination: { previous: ["文档"], incoming: [] } } },
      },
    };
  });
  (await screen.findByRole("button", { name: restoring ? "预览书签版本" : "预览收到的设置" })).click();
  const choice = await screen.findByRole("combobox", { name: "手册 · 书签位置" });
  expect(Array.from(choice.options, item => [item.value, item.textContent])).toEqual([
    ["", "请选择"], ["local", "保留本机"], ["incoming", restoring ? "采用已保存版本" : "采用对方"],
  ]);
});

it.each([false, true])("relabels an open bookmark review without changing its decisions or literal paths (restoring=%s)", async restoring => {
  setLocale("zh-CN");
  const literal = "Bookmarks root";
  const { screen, requests } = await openSync(({ kind, profileId }) => {
    if (kind === "state") return { ...senderState(), bookmarkHistory: [{ id: "version", created: 1700000000, count: 3 }] };
    if (kind === "cancel") return;
    return {
      profileId, reviewId: "languages", peerProfileId: peer, peerFingerprint: fingerprint,
      preview: {
        kind: "receiveBookmarks", restoring,
        tree: {
          folders: [literal, "书签根目录"].map((title, position) => ({ id: "folder-" + position, title, parentId: null, position })),
          bookmarks: [bookmark("guide", "Open", 2)],
        },
        linkChanges: {
          guide: { kind: "update", titleConflict: true, previousTitle: "Close", title: "Open",
            destination: { previous: [literal], incoming: [] } },
        },
      },
    };
  });
  (await screen.findByRole("button", { name: restoring ? "预览书签版本" : "预览收到的设置" })).click();
  const location = await screen.findByRole("combobox", { name: "Open · 书签位置" });
  const title = screen.getByRole("combobox", { name: "Open · 标题" });
  const link = screen.getByRole("checkbox", { name: /Open https:/ });
  link.click();
  fireEvent.change(title, { target: { value: "local" } });
  location.focus();
  const described = () => location.getAttribute("aria-describedby").split(" ").map(id => document.getElementById(id).textContent);
  const before = requests.length;
  setLocale("en");
  expect(described()).toEqual(['Local value · "Bookmarks root"', (restoring ? "Saved version" : "Other device") + " · Bookmarks root"]);
  expect(screen.getByRole("combobox", { name: "Open · Bookmark location" })).toBe(location);
  expect(screen.getByRole("checkbox", { name: '"Bookmarks root"' })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Review unresolved fields (1)" })).toBeTruthy();
  expect(screen.getByRole("button", { name: restoring ? "Restore selected bookmarks" : "Approve selected bookmark changes" }).disabled).toBe(true);
  expect(screen.getByText("Selected profile · Default browser profile")).toBeTruthy();
  expect(screen.getByRole("combobox", { name: "Local bookmark versions" }).value).toBe("version");
  expect(screen.getByRole("option", { name: /3 entries$/ })).toBeTruthy();
  expect(title.selectedOptions[0].textContent).toBe("Keep local value");
  expect(document.activeElement).toBe(location);
  setLocale("zh-CN");
  expect(described()).toEqual(["本机 · Bookmarks root", t(restoring ? "Saved version" : "Other device") + " · 书签根目录"]);
  expect(screen.getByRole("combobox", { name: "Open · 书签位置" })).toBe(location);
  expect(screen.getByRole("checkbox", { name: '"书签根目录"' })).toBeTruthy();
  expect(title.value).toBe("local");
  expect(link.checked).toBe(true);
  expect(location.value).toBe("");
  expect(requests).toHaveLength(before);
});

it.each([
  [true, "missing parent"], [false, "missing parent"],
  [true, "hidden conflict"], [false, "hidden conflict"],
  [true, "empty version"], [true, "missing bookmark"], [true, "extra folder"],
])("discards a damaged bookmark preview and accepts a fresh review (restoring=%s, %s)", async (restoring, damage) => {
  let count = 0;
  const { screen, requests } = await openSync(({ kind, profileId }) => {
    if (kind === "state") return { ...senderState(), bookmarkHistory: [
      { id: "saved", created: 1700000000, count: 2 }, { id: "other-version", created: 1700000000, count: 1 },
    ] };
    if (kind === "cancel") throw Error("Browser sync worker stopped");
    if (kind === "approve") return { kind: "receiveBookmarks" };
    const tree = { folders: [], bookmarks: [bookmark("visible", "Visible bookmark", 0), bookmark("other", "Second bookmark", 1)] };
    const linkChanges = {};
    if (++count === 1) {
      if (damage === "hidden conflict") linkChanges.other = { kind: "restore", destination: { previous: ["Library"], incoming: [] } };
      if (damage === "missing parent") tree.bookmarks[1].folderId = "missing";
      if (damage === "empty version") tree.bookmarks = [];
      if (damage === "missing bookmark") tree.bookmarks.pop();
      if (damage === "extra folder") tree.folders.push({ id: "extra", title: "Empty", parentId: null, position: 2 });
    }
    return {
      profileId, reviewId: "incoming-" + count, peerProfileId: peer, peerFingerprint: fingerprint,
      preview: { kind: "receiveBookmarks", restoring, tree, linkChanges },
    };
  });
  const start = await screen.findByRole("button", { name: restoring ? "Preview bookmark version" : "Review received settings" });
  const input = screen.getByRole("textbox", { name: "Received encrypted transfer code" });
  if (!restoring) fireEvent.input(input, { target: { value: "synthetic-transfer" } });
  start.click();
  const failure = restoring ? "This bookmark version is unavailable. Review another version." : "Browser sync preview is unavailable";
  await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(failure));
  expect(document.activeElement).toBe(start);
  expect(screen.queryByRole("group", { name: "Select bookmarks and folders" })).toBeNull();
  expect(screen.queryByRole("checkbox", { name: /I verified/ })).toBeNull();
  expect(screen.queryByText("Visible bookmark")).toBeNull();
  expect(requests.filter(r => r.kind === "cancel")).toEqual([{ kind: "cancel", reviewId: "incoming-1" }]);
  if (restoring) {
    const versions = screen.getByRole("combobox", { name: "Local bookmark versions" });
    expect(versions.value).toBe("saved");
    expect(start.nextElementSibling).toBe(screen.getByRole("alert"));
    setLocale("zh-CN");
    expect(screen.getByRole("alert").textContent).toBe(t(failure));
    fireEvent.change(versions, { target: { value: "other-version" } });
    expect(screen.getByRole("alert").textContent).toBe("");
    setLocale("en");
    expect(versions.selectedOptions[0].textContent).toMatch(/1 entry$/);
    fireEvent.change(versions, { target: { value: "saved" } });
  }
  expect(requests.some(r => r.kind === "approve")).toBe(false);
  if (!restoring) expect(input.value).toBe("synthetic-transfer");
  start.click();
  const approve = await screen.findByRole("button", { name: restoring ? "Restore selected bookmarks" : "Approve and add bookmarks" });
  expect(approve.disabled).toBe(true);
  screen.getByRole("checkbox", { name: /Second bookmark/ }).click();
  screen.getByRole("checkbox", { name: /I verified/ }).click();
  approve.click();
  await screen.findByText(restoring ? "Bookmark version restored" : "Browser bookmarks added");
  expect(requests.filter(r => r.kind === "approve")).toEqual([expect.objectContaining({
    reviewId: "incoming-2", bookmarkIds: ["other"],
  })]);
});

it("counts shared ancestors once and blocks oversized bookmark transfers before requesting a preview", async () => {
  const folders = [
    { id: "root", parentId: null, title: "Root" },
    { id: "docs", parentId: "root", title: "Docs" },
    { id: "empty", parentId: "root", title: "Empty" },
  ];
  const bookmarks = Array.from({ length: 126 }, (_, i) => ({
    ...bookmark("link-" + i, "Same address", i), folderId: "docs",
  }));
  const { screen, requests } = await openSync(({ kind, profileId }) => {
    if (kind === "state") return senderState();
    if (kind === "bookmarkCatalog") return { revision: 6, tree: { folders, bookmarks } };
    if (kind === "previewBookmarkSend") return {
      ...senderPreview(profileId, bookmarks),
      preview: { kind: "sendBookmarks", tree: { folders: folders.slice(0, 2), bookmarks } },
    };
  });
  (await screen.findByRole("button", { name: "Choose bookmarks to send" })).click();
  const review = await screen.findByRole("button", { name: "Review bookmarks to send" });
  const group = screen.getByRole("group", { name: "Select bookmarks and folders" });
  const [root, docs, ...rest] = group.querySelectorAll("input");
  const empty = rest.pop();
  const count = () => document.getElementById(review.getAttribute("aria-describedby")).textContent;
  expect(review.disabled).toBe(true);
  for (const input of rest) input.click();
  expect(review.disabled).toBe(false);
  empty.click();
  expect(review.disabled).toBe(true);
  review.click();
  expect(requests.some(r => r.kind === "previewBookmarkSend")).toBe(false);
  expect(count()).toContain("129 / 128");
  expect(count()).toContain("Choose fewer bookmarks for this transfer");
  setLocale("zh-CN");
  expect(count()).toContain("含上级文件夹");
  expect(count()).toContain("129 / 128");
  empty.click();
  root.click();
  docs.click();
  expect(count()).toContain("128 / 128");
  expect(review.disabled).toBe(false);
  expect(rest.every(input => input.checked)).toBe(true);
  root.click();
  docs.click();
  setLocale("en");
  expect(count()).toContain("128 / 128");
  review.click();
  await screen.findByRole("button", { name: "Approve bookmark transfer" });
  expect(requests.filter(r => r.kind === "previewBookmarkSend")).toEqual([{
    kind: "previewBookmarkSend", profileId: source, expectedRevision: 6, bookmarkIds: bookmarks.map(item => item.id),
  }]);
  expect(requests.some(r => r.kind === "approve")).toBe(false);
});

it.each([
  "extra bookmark", "omitted bookmark", "same-address substitution", "changed title", "changed URL",
  "leaked query", "moved bookmark", "reordered siblings", "extra folder", "missing empty folder",
])("rejects a well-formed sender preview with %s and keeps the checked subset", async mismatch => {
  const folder = { id: "parent", title: "Library", parentId: null, position: 4 };
  const empty = { id: "empty", title: "空目录", parentId: folder.id, position: 5 };
  const first = { ...bookmark("first", "First", 2), folderId: folder.id };
  const last = { ...bookmark("last", "Last", 8), folderId: folder.id };
  const other = { ...last, id: "other", position: 9 };
  const valid = { folders: [folder, empty], bookmarks: [last, first] };
  const catalog = {
    folders: valid.folders,
    bookmarks: [{ ...first, url: first.url + "?local=1#section" }, { ...last, position: 10 }, { ...other, position: 12 }],
  };
  const damaged = structuredClone(valid);
  const [tail] = damaged.bookmarks;
  switch (mismatch) {
    case "extra bookmark": damaged.bookmarks.push(other); break;
    case "omitted bookmark": damaged.bookmarks.shift(); break;
    case "same-address substitution": tail.id = other.id; break;
    case "changed title": tail.title = "Changed"; break;
    case "changed URL": tail.url = "https://other.example/"; break;
    case "leaked query": tail.url += "?private"; break;
    case "moved bookmark": tail.folderId = empty.id; break;
    case "reordered siblings": tail.position = 1; break;
    case "extra folder": damaged.folders.push({ ...folder, id: "extra" }); break;
    case "missing empty folder": damaged.folders.pop(); break;
  }
  let attempt = 0;
  const { screen, requests } = await openSync(({ kind, profileId }) => {
    if (kind === "state") return senderState();
    if (kind === "bookmarkCatalog") return { revision: 7, tree: catalog };
    if (kind === "previewBookmarkSend") return {
      ...senderPreview(profileId, []), reviewId: "subset-" + ++attempt,
      preview: { kind: "sendBookmarks", tree: attempt === 1 ? damaged : valid },
    };
  });
  (await screen.findByRole("button", { name: "Choose bookmarks to send" })).click();
  const firstChoice = await screen.findByRole("checkbox", { name: /First/ });
  const emptyChoice = screen.getByRole("checkbox", { name: /空目录/ });
  const [lastChoice, omitted] = screen.getAllByRole("checkbox", { name: /Last/ });
  lastChoice.click();
  emptyChoice.click();
  firstChoice.click();
  const review = screen.getByRole("button", { name: "Review bookmarks to send" });
  review.click();
  await waitFor(() => expect(screen.getByRole("combobox", { name: "Browser profile" }).disabled).toBe(false));
  expect(screen.queryByRole("button", { name: "Approve bookmark transfer" })).toBeNull();
  expect(screen.getByRole("alert").textContent).toBe("Browser sync preview is unavailable");
  expect(requests.at(-1)).toEqual({ kind: "cancel", reviewId: "subset-1" });
  expect([firstChoice, emptyChoice, lastChoice, omitted].map(item => item.checked)).toEqual([true, true, true, false]);
  review.click();
  const approve = await screen.findByRole("button", { name: "Approve bookmark transfer" });
  expect(approve.disabled).toBe(true);
  expect(screen.getByText("Library")).toBeTruthy();
  expect(requests.filter(r => r.kind === "previewBookmarkSend")).toEqual(Array(2).fill({
    kind: "previewBookmarkSend", profileId: source, expectedRevision: 7, bookmarkIds: ["first", "empty", "last"],
  }));
  expect(requests.some(r => r.kind === "approve")).toBe(false);
});

it("only validates selected catalog addresses and lets the sender correct a bad choice", async () => {
  const good = bookmark("good", "Good", 0);
  const bad = { ...bookmark("bad", "Bad", 1), url: "https://user@example.org/" };
  const { screen, requests } = await openSync(({ kind, profileId }) => {
    if (kind === "state") return senderState();
    if (kind === "bookmarkCatalog") return { revision: 7, tree: { folders: [], bookmarks: [good, bad] } };
    if (kind === "previewBookmarkSend") return senderPreview(profileId, [good]);
  });
  (await screen.findByRole("button", { name: "Choose bookmarks to send" })).click();
  const badChoice = await screen.findByRole("checkbox", { name: /Bad/ });
  badChoice.click();
  const review = screen.getByRole("button", { name: "Review bookmarks to send" });
  review.click();
  await screen.findByText("Browser sync preview is unavailable");
  expect(requests.some(r => r.kind === "previewBookmarkSend")).toBe(false);
  expect(badChoice.checked).toBe(true);
  badChoice.click();
  screen.getByRole("checkbox", { name: /Good/ }).click();
  review.click();
  expect((await screen.findByRole("button", { name: "Approve bookmark transfer" })).disabled).toBe(true);
});

it("keeps the sender's selection when a damaged preview omits the parent and cannot be approved", async () => {
  const folder = { id: "folder", title: "Parent", parentId: null };
  const child = { ...bookmark("child", "Chosen guide", 1), folderId: folder.id };
  const tree = { folders: [folder], bookmarks: [child] };
  let attempt = 0;
  const { screen, requests } = await openSync(({ kind, profileId }) => {
    if (kind === "state") return senderState();
    if (kind === "bookmarkCatalog") return { revision: 2, tree };
    if (kind === "previewBookmarkSend") return {
      ...senderPreview(profileId, [child]), reviewId: "sender-" + ++attempt,
      preview: { kind: "sendBookmarks", tree: attempt === 1 ? { folders: [], bookmarks: [child] } : tree },
    };
    if (kind === "approve") return { kind: "send", transfer: "synthetic-code" };
  });
  (await screen.findByRole("button", { name: "Choose bookmarks to send" })).click();
  const choice = await screen.findByRole("checkbox", { name: /Chosen guide/ });
  choice.click();
  const review = screen.getByRole("button", { name: "Review bookmarks to send" });
  review.click();
  await screen.findByText("Browser sync preview is unavailable");
  expect(screen.queryByRole("button", { name: "Approve bookmark transfer" })).toBeNull();
  expect(screen.getByRole("checkbox", { name: /Chosen guide/ })).toBe(choice);
  expect(choice.checked).toBe(true);
  expect(requests.at(-1)).toEqual({ kind: "cancel", reviewId: "sender-1" });
  review.click();
  const approve = await screen.findByRole("button", { name: "Approve bookmark transfer" });
  expect(screen.getByText("Parent")).toBeTruthy();
  expect(approve.disabled).toBe(true);
  screen.getByRole("checkbox", { name: /I verified/ }).click();
  approve.click();
  await screen.findByRole("textbox", { name: "Encrypted transfer code" });
  expect(requests.filter(r => r.kind === "approve").map(r => r.reviewId)).toEqual(["sender-2"]);
});

it.each([
  ["a live transfer for a saved version", "Preview bookmark version", "receiveBookmarks", false],
  ["settings for a bookmark version", "Preview bookmark version", "receive", true],
  ["a saved version for a transfer code", "Review received settings", "receiveBookmarks", true],
  ["a revocation for a transfer code", "Review received settings", "revoke", false],
])("does not mix up review types when the reply contains %s", async (_, action, kind, restoring) => {
  const { screen, requests } = await openSync(request => {
    if (request.kind === "state") return { ...senderState(), bookmarkHistory: [{ id: "saved", created: 1700000000, count: 1 }] };
    if (request.kind === "cancel") return;
    return {
      profileId: source, reviewId: "wrong-kind", peerProfileId: peer, peerFingerprint: fingerprint,
      preview: { kind, restoring, tree: { folders: [], bookmarks: [bookmark("a", "Item", 0)] } },
    };
  });
  const start = await screen.findByRole("button", { name: action });
  start.click();
  await screen.findByText("Browser sync preview is unavailable");
  expect(requests.at(-1)).toEqual({ kind: "cancel", reviewId: "wrong-kind" });
  expect(screen.queryByRole("checkbox", { name: /fingerprint/ })).toBeNull();
  expect(document.activeElement).toBe(start);
});

it.each([["missing device fingerprint", ""], ["blank device fingerprint", "   "]])("rejects a review with a %s", async (_, peerFingerprint) => {
  const { screen, requests } = await openSync(({ kind, profileId }) => {
    if (kind === "state") return senderState();
    if (kind === "previewRevoke") return {
      profileId, reviewId: "unverified", peerProfileId: peer, peerFingerprint, preview: { kind: "revoke" },
    };
  });
  (await screen.findByRole("button", { name: "Review revocation" })).click();
  await screen.findByText("Browser sync preview is unavailable");
  expect(requests.at(-1)).toEqual({ kind: "cancel", reviewId: "unverified" });
  expect(screen.queryByRole("button", { name: "Revoke pairing" })).toBeNull();
});

it.each([{ kind: "revoke" }, { kind: "send", transfer: "other-code" }, null])("ignores a missing or mismatched bookmark receipt (%j)", async receipt => {
  const { screen, requests } = await openSync(({ kind, profileId }) => {
    if (kind === "state") return senderState();
    if (kind === "previewReceive") return {
      profileId, reviewId: "expected", peerProfileId: peer, peerFingerprint: fingerprint,
      preview: { kind: "receiveBookmarks", tree: { folders: [], bookmarks: [bookmark("one", "Chosen", 0)] } },
    };
    if (kind === "approve") return receipt;
  });
  const start = await screen.findByRole("button", { name: "Review received settings" });
  start.click();
  const approve = await screen.findByRole("button", { name: "Approve and add bookmarks" });
  screen.getByRole("checkbox", { name: /Chosen/ }).click();
  screen.getByRole("checkbox", { name: /I verified/ }).click();
  approve.click();
  await screen.findByText("Could not confirm the sync result. Check the current profile before trying again.");
  expect(screen.getByRole("status").textContent).toBe("");
  expect(screen.queryByRole("textbox", { name: "Encrypted transfer code" })).toBeNull();
  expect(approve.isConnected).toBe(false);
  expect(document.activeElement).toBe(start);
  expect(requests.filter(r => r.kind === "approve")).toHaveLength(1);
});

it("binds the normal settings entry to B, previews only selected values, and requires the fingerprint confirmation", async () => {
  const { screen, requests } = await openSync(({ kind, profileId }) => {
    if (kind === "state") return { deviceFingerprint: "b".repeat(64), card: "public-code", peerFingerprint: fingerprint };
    if (kind === "previewSend") return {
      reviewId: "pending-transfer", profileId, peerFingerprint: fingerprint, peerProfileId: peer,
      preview: { kind: "send", changes: [{ field: "searchEngine", value: "google" }] },
    };
    if (kind === "approve") return { kind: "send", transfer: "encrypted-code" };
    return null;
  });
  const pick = screen.getByRole("combobox", { name: "Browser profile" });
  await screen.findByText("Paired device");
  await waitFor(() => expect(pick.disabled).toBe(false));
  fireEvent.change(pick, { target: { value: target } });
  await waitFor(() => expect(pick.disabled).toBe(false));
  const scope = screen.getByRole("group", { name: "Settings to transfer" });
  const engine = within(scope).getByRole("checkbox", { name: "Search engine" });
  engine.click();
  expect(engine.checked).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Review settings to send" }));
  const approve = await screen.findByRole("button", { name: "Approve and create transfer" });
  expect(approve.disabled).toBe(true);
  expect(screen.getByText("Google").textContent).toBe("Google");
  expect(screen.getByText(peer).textContent).toBe(peer);
  expect(requests).toContainEqual({ kind: "previewSend", profileId: target, fields: ["searchEngine"] });
  expect(requests.some(request => request.kind === "approve")).toBe(false);
  const verified = screen.getByRole("checkbox", { name: "I verified this complete fingerprint with the other device." });
  verified.click();
  expect(verified.checked).toBe(true);
  fireEvent.click(approve);
  expect((await screen.findByRole("textbox", { name: "Encrypted transfer code" })).value).toBe("encrypted-code");
  expect(requests).toContainEqual({
    kind: "approve", profileId: target, reviewId: "pending-transfer", fingerprint, confirmed: true,
  });
});

it("explains unavailable bookmarks and approves only selectable entries in the normal receive review", async () => {
  const { screen, requests } = await openSync(({ kind, profileId }) => {
    if (kind === "state") return { deviceFingerprint: "b".repeat(64), card: "public-code", peerFingerprint: fingerprint };
    if (kind === "previewReceive") return {
      reviewId: "pending-bookmarks", profileId, peerFingerprint: fingerprint, peerProfileId: peer,
      preview: {
        kind: "receiveBookmarks",
        tree: {
          folders: [
            { id: "shared", title: "Shared folder", parentId: null, position: 0 },
            { id: "renamed", title: "Renamed folder", parentId: null, position: 1 },
          ],
          bookmarks: [
            { id: "new", title: "New child", url: "https://example.test/new", folderId: "shared", position: 0 },
            { id: "existing", title: "Existing child", url: "https://example.test/existing", folderId: "shared", position: 1 },
            { id: "blocked", title: "Blocked child", url: "https://example.test/blocked", folderId: "renamed", position: 0 },
          ],
        },
        selectionExclusions: [
          { id: "shared", reason: "existingParent" },
          { id: "renamed", reason: "incompatibleFolder" },
          { id: "existing", reason: "existingBookmark" },
          { id: "blocked", reason: "incompatibleFolder" },
        ],
      },
    };
    if (kind === "approve") return { kind: "receiveBookmarks" };
    return null;
  });
  const transfer = await screen.findByRole("textbox", { name: "Received encrypted transfer code" });
  fireEvent.input(transfer, { target: { value: "encrypted-bookmarks" } });
  fireEvent.click(screen.getByRole("button", { name: "Review received settings" }));
  const tree = within(await screen.findByRole("group", { name: "Select bookmarks and folders" }));
  expect(tree.getByRole("checkbox", { name: /Shared folder/ }).disabled).toBe(true);
  expect(tree.getByRole("checkbox", { name: /Renamed folder/ }).disabled).toBe(true);
  expect(tree.getByRole("checkbox", { name: /Existing child/ }).disabled).toBe(true);
  expect(tree.getByRole("checkbox", { name: /Blocked child/ }).disabled).toBe(true);
  expect(tree.getAllByText("A folder conflict with an existing entry prevents adding this item.")).toHaveLength(2);
  const fresh = tree.getByRole("checkbox", { name: /New child/ });
  expect(fresh.disabled).toBe(false);
  const verified = screen.getByRole("checkbox", { name: "I verified this complete fingerprint with the other device." });
  const approve = screen.getByRole("button", { name: "Approve and add bookmarks" });
  expect(approve.disabled).toBe(true);
  verified.click();
  expect(approve.disabled).toBe(true);
  fresh.click();
  expect(approve.disabled).toBe(false);
  fireEvent.click(approve);
  expect(await screen.findByText("Browser bookmarks added")).toBeTruthy();
  expect(requests).toContainEqual({
    kind: "approve", profileId: source, reviewId: "pending-bookmarks", fingerprint, confirmed: true, bookmarkIds: ["new"],
  });
});

it.each([
  "Choose at least one bookmark or folder and at most 128 items including parent folders",
  "Choose fewer bookmarks for this transfer",
  "Temporary request failure",
])("keeps the sender's choices and allows a smaller retry after %s", async failure => {
  const keep = bookmark("keep", "Keep this bookmark", 0);
  const omit = bookmark("omit", "Leave this bookmark out", 1);
  const { screen, requests } = await openSync(({ kind, profileId, bookmarkIds }) => {
    if (kind === "state") return senderState();
    if (kind === "bookmarkCatalog") return { revision: 7, tree: { folders: [], bookmarks: [keep, omit] } };
    if (kind === "previewBookmarkSend") {
      if (bookmarkIds.includes(omit.id)) throw Error(failure);
      return senderPreview(profileId, [keep]);
    }
    if (kind === "approve") return { kind: "send", transfer: "encrypted-subset" };
    return null;
  });
  (await screen.findByRole("button", { name: "Choose bookmarks to send" })).click();
  const first = await screen.findByRole("checkbox", { name: /Keep this bookmark/ });
  const second = screen.getByRole("checkbox", { name: /Leave this bookmark out/ });
  first.click();
  second.click();
  const review = screen.getByRole("button", { name: "Review bookmarks to send" });
  review.click();
  await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(failure));
  expect(screen.getByRole("checkbox", { name: /Keep this bookmark/ })).toBe(first);
  expect(first.checked).toBe(true);
  expect(second.checked).toBe(true);
  expect(requests.some(request => request.kind === "approve")).toBe(false);

  second.click();
  review.click();
  const approve = await screen.findByRole("button", { name: "Approve bookmark transfer" });
  expect(approve.disabled).toBe(true);
  expect(screen.queryByText(omit.title)).toBeNull();
  expect(screen.queryByRole("checkbox", { name: /Keep this bookmark/ })).toBeNull();
  expect(screen.getByText(keep.title).textContent).toBe(keep.title);
  expect(requests.filter(request => request.kind === "previewBookmarkSend")).toEqual([
    { kind: "previewBookmarkSend", profileId: source, expectedRevision: 7, bookmarkIds: ["keep", "omit"] },
    { kind: "previewBookmarkSend", profileId: source, expectedRevision: 7, bookmarkIds: ["keep"] },
  ]);
  screen.getByRole("checkbox", { name: "I verified this complete fingerprint with the other device." }).click();
  approve.click();
  expect((await screen.findByRole("textbox", { name: "Encrypted transfer code" })).value).toBe("encrypted-subset");
  expect(requests).toContainEqual({ kind: "approve", profileId: source, reviewId: "pending-bookmarks", fingerprint, confirmed: true });
});

it("requires a fresh catalog after a stale selection and clears preview on profile change or cancel", async () => {
  const outdated = bookmark("outdated", "Outdated bookmark", 0);
  const updated = bookmark("updated", "Updated bookmark", 0);
  let reads = 0;
  const { screen, requests } = await openSync(({ kind, profileId, expectedRevision }) => {
    if (kind === "state") return senderState();
    if (kind === "bookmarkCatalog") {
      reads++;
      return { revision: reads === 1 ? 7 : 8, tree: { folders: [], bookmarks: [reads === 1 ? outdated : updated] } };
    }
    if (kind === "previewBookmarkSend") {
      if (expectedRevision === 7) return Promise.reject("Browser sync changed; review the operation again");
      return senderPreview(profileId, [updated]);
    }
    return null;
  });
  const choose = await screen.findByRole("button", { name: "Choose bookmarks to send" });
  choose.click();
  (await screen.findByRole("checkbox", { name: /Outdated bookmark/ })).click();
  screen.getByRole("button", { name: "Review bookmarks to send" }).click();
  await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Bookmarks changed. Open the bookmark chooser again."));
  expect(screen.queryByRole("checkbox", { name: /Outdated bookmark/ })).toBeNull();

  choose.click();
  const fresh = await screen.findByRole("checkbox", { name: /Updated bookmark/ });
  expect(fresh.checked).toBe(false);
  fresh.click();
  screen.getByRole("button", { name: "Review bookmarks to send" }).click();
  const approve = await screen.findByRole("button", { name: "Approve bookmark transfer" });
  expect(approve.disabled).toBe(true);
  const pick = screen.getByRole("combobox", { name: "Browser profile" });
  fireEvent.change(pick, { target: { value: target } });
  await waitFor(() => expect(pick.disabled).toBe(false));
  expect(screen.queryByRole("button", { name: "Approve bookmark transfer" })).toBeNull();
  expect(requests).toContainEqual({ kind: "cancel", reviewId: "pending-bookmarks" });
  expect(requests).toContainEqual({
    kind: "previewBookmarkSend", profileId: source, expectedRevision: 8, bookmarkIds: ["updated"],
  });
  expect(requests).toContainEqual({ kind: "state", profileId: target });
  (await screen.findByRole("button", { name: "Choose bookmarks to send" })).click();
  (await screen.findByRole("checkbox", { name: /Updated bookmark/ })).click();
  screen.getByRole("button", { name: "Cancel" }).click();
  await waitFor(() => expect(screen.queryByRole("checkbox", { name: /Updated bookmark/ })).toBeNull());
  expect(requests.some(request => request.kind === "approve")).toBe(false);
});


it.each([
  ["Browser sync changed; review the operation again", "Bookmarks changed. Open the bookmark chooser again."],
  ["Browser sync worker stopped", "Browser sync worker stopped"],
])("requires a fresh selection and device confirmation after a bookmark approval fails with %s", async (failure, reopen) => {
  const outdated = bookmark("outdated", "Previously selected bookmark", 0);
  const updated = bookmark("updated", "Newly selected bookmark", 0);
  const confirmed = "I verified this complete fingerprint with the other device.";
  let catalogVersion = 7;
  const { screen, requests } = await openSync(({ kind, profileId, expectedRevision, reviewId }) => {
    if (kind === "state") return senderState();
    if (kind === "bookmarkCatalog") {
      return { revision: catalogVersion, tree: { folders: [], bookmarks: [catalogVersion === 7 ? outdated : updated] } };
    }
    if (kind === "previewBookmarkSend") {
      return { ...senderPreview(profileId, [expectedRevision === 7 ? outdated : updated]), reviewId: `review-${expectedRevision}` };
    }
    if (kind === "approve" && reviewId === "review-7") {
      catalogVersion = 8;
      return Promise.reject(failure);
    }
    if (kind === "approve" && reviewId === "review-8") return { kind: "send", transfer: "fresh-encrypted-code" };
    return null;
  });
  const choose = await screen.findByRole("button", { name: "Choose bookmarks to send" });
  choose.click();
  (await screen.findByRole("checkbox", { name: /Previously selected bookmark/ })).click();
  screen.getByRole("button", { name: "Review bookmarks to send" }).click();

  const outdatedApproval = await screen.findByRole("button", { name: "Approve bookmark transfer" });
  expect(outdatedApproval.disabled).toBe(true);
  expect(screen.getAllByText(fingerprint).length).toBeGreaterThan(0);
  screen.getByRole("checkbox", { name: confirmed }).click();
  outdatedApproval.click();
  outdatedApproval.click();

  await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(reopen));
  expect(document.activeElement).toBe(choose);
  expect(screen.queryByRole("button", { name: "Approve bookmark transfer" })).toBeNull();
  expect(screen.queryByRole("checkbox", { name: confirmed })).toBeNull();
  expect(screen.queryByText(outdated.title)).toBeNull();
  expect(screen.queryByRole("textbox", { name: "Encrypted transfer code" })).toBeNull();
  fireEvent.click(outdatedApproval);
  expect(screen.getByRole("alert").textContent).toBe(reopen);
  expect(requests.filter(request => request.kind === "approve").map(({ reviewId }) => reviewId)).toEqual(["review-7"]);

  choose.click();
  const freshBookmark = await screen.findByRole("checkbox", { name: /Newly selected bookmark/ });
  expect(freshBookmark.checked).toBe(false);
  freshBookmark.click();
  screen.getByRole("button", { name: "Review bookmarks to send" }).click();
  const freshApproval = await screen.findByRole("button", { name: "Approve bookmark transfer" });
  const freshConfirmation = screen.getByRole("checkbox", { name: confirmed });
  expect(freshConfirmation.checked).toBe(false);
  expect(freshApproval.disabled).toBe(true);
  fireEvent.click(outdatedApproval);
  expect(requests.filter(request => request.kind === "approve")).toHaveLength(1);
  freshConfirmation.click();
  freshApproval.click();
  expect((await screen.findByRole("textbox", { name: "Encrypted transfer code" })).value).toBe("fresh-encrypted-code");
  expect(requests.filter(request => request.kind === "approve")).toEqual(["review-7", "review-8"].map(reviewId => ({
    kind: "approve", profileId: source, reviewId, fingerprint, confirmed: true,
  })));
  expect(requests.filter(request => request.kind === "previewBookmarkSend")).toEqual([
    { kind: "previewBookmarkSend", profileId: source, expectedRevision: 7, bookmarkIds: ["outdated"] },
    { kind: "previewBookmarkSend", profileId: source, expectedRevision: 8, bookmarkIds: ["updated"] },
  ]);
  expect(requests.filter(request => request.kind === "cancel")).toHaveLength(0);
});

it("rehearses changing the same bookmark after preview without changing the sender on failure", async () => {
  const sourceItem = { ...bookmark("stable", "QA-1256-before", 0), url: "https://bookmark.invalid/1256" };
  let library = { revision: 3, folders: [], bookmarks: [sourceItem] };
  const { requests } = await openSync(({ kind, profileId, expectedRevision, reviewId }) => {
    if (kind === "state") return senderState();
    if (kind === "bookmarkCatalog") return { revision: library.revision, tree: library };
    if (kind === "previewBookmarkSend") {
      expect(expectedRevision).toBe(library.revision);
      return { ...senderPreview(profileId, library.bookmarks), reviewId: String(expectedRevision) };
    }
    if (kind === "approve") {
      if (reviewId !== String(library.revision)) throw Error("Browser sync changed; review the operation again");
      return { kind: "send", transfer: "synthetic-transfer" };
    }
    throw Error("Unexpected request");
  });
  const receive = vi.fn();
  const result = await checkBookmarkRetry({
    t: text => text, peerFingerprint: fingerprint, read: () => structuredClone(library),
    replace(revision, entry) {
      expect(revision).toBe(library.revision);
      library = { ...library, revision: revision + 1, bookmarks: [entry] };
      return structuredClone(library);
    },
    receive,
  });
  expect(result).toEqual({ staleRejected: true, sourceIntact: true, freshApproved: true });
  expect(receive).toHaveBeenCalledTimes(1);
  expect(receive).toHaveBeenCalledWith("synthetic-transfer", "stable", "QA-1256-after");
  expect(requests.filter(r => r.kind === "approve").map(r => r.reviewId)).toEqual(["3", "4"]);
});

it("blocks the normal sync route in private browser windows", async () => {
  const { requests } = await openSync(() => null, true);
  expect(requests).toEqual([]);
});

it.each([
  ["missing preview", null, false],
  ["missing token", { affectedProfileCount: 2 }, false],
  ["blank token", { reviewId: " ", affectedProfileCount: 2 }, false],
  ["numeric token", { reviewId: 9, affectedProfileCount: 2 }, false],
  ["missing count", { reviewId: "bad" }, true],
  ["negative count", { reviewId: "bad", affectedProfileCount: -1 }, true],
  ["fractional count", { reviewId: "bad", affectedProfileCount: 1.5 }, true],
  ["unsafe count", { reviewId: "bad", affectedProfileCount: 2 ** 53 }, true],
  ["wrong profile", { profileId: target, reviewId: "bad", affectedProfileCount: 2 }, true],
])("rejects recovery with %s and allows a fresh review", async (_, invalid, cancellable) => {
  let attempts = 0;
  const { screen, requests } = await openSync(({ kind, profileId }) => {
    if (kind === "state") return { identityRecovery: "keyUnreadable", canReviewRecovery: true };
    if (kind === "previewRecovery") {
      if (++attempts === 1) return invalid && { profileId, ...invalid };
      return { profileId, reviewId: "fresh", affectedProfileCount: 0 };
    }
    if (kind === "cancel") throw Error("Cancellation failed");
  });
  const start = await screen.findByRole("button", { name: "Review sync recovery" });
  start.click();
  await waitFor(() => expect(start.closest("section").inert).toBe(false));
  expect(screen.queryByRole("button", { name: "Rebuild sync identity" })).toBeNull();
  expect(screen.getByRole("alert").textContent).toBe("Browser sync preview is unavailable");
  expect(document.activeElement).toBe(start);
  expect(requests.filter(r => r.kind === "cancel")).toEqual(cancellable ? [{ kind: "cancel", reviewId: "bad" }] : []);
  start.click();
  expect((await screen.findByRole("button", { name: "Rebuild sync identity" })).disabled).toBe(true);
  expect(screen.getByText("Browser profiles with saved sync information · 0")).toBeTruthy();
  expect(requests.some(r => r.kind === "approveRecovery")).toBe(false);
});

it.each([null, {}, { kind: "receiveBookmarks" }])("does not report recovery success for receipt %j", async receipt => {
  let attempts = 0;
  const { screen, requests } = await openSync(({ kind, profileId }) => {
    if (kind === "state") return { identityRecovery: "keyUnreadable", canReviewRecovery: true };
    if (kind === "previewRecovery") return { profileId, reviewId: "review-" + ++attempts, affectedProfileCount: 1 };
    if (kind === "approveRecovery") return receipt;
  });
  const start = await screen.findByRole("button", { name: "Review sync recovery" });
  start.click();
  const old = await screen.findByRole("button", { name: "Rebuild sync identity" });
  screen.getByRole("checkbox").click();
  old.click();
  await waitFor(() => expect(screen.getByRole("combobox").disabled).toBe(false));
  expect(screen.getByRole("status").textContent).toBe("");
  expect(screen.getByRole("alert").textContent).toBe("Could not confirm the sync result. Check the current profile before trying again.");
  expect(old.isConnected).toBe(false);
  old.click();
  screen.getByRole("button", { name: "Review sync recovery" }).click();
  expect((await screen.findByRole("button", { name: "Rebuild sync identity" })).disabled).toBe(true);
  expect(requests.filter(r => r.kind === "approveRecovery").map(r => r.reviewId)).toEqual(["review-1"]);
  expect(requests.some(r => r.kind === "cancel")).toBe(false);
});

it("cancels a late recovery preview once after leaving Browser without offering confirmation", async () => {
  const reply = Promise.withResolvers();
  const { screen, requests } = await openSync(({ kind }) => {
    if (kind === "state") return { identityRecovery: "keyUnreadable", canReviewRecovery: true };
    if (kind === "previewRecovery") return reply.promise;
  });
  (await screen.findByRole("button", { name: "Review sync recovery" })).click();
  await waitFor(() => expect(requests.at(-1).kind).toBe("previewRecovery"));
  app.deactivate();
  reply.resolve({ profileId: source, reviewId: "late", affectedProfileCount: 2 });
  await waitFor(() => expect(requests.at(-1)).toEqual({ kind: "cancel", reviewId: "late" }));
  expect(requests.map(r => r.kind)).toEqual(["profiles", "state", "previewRecovery", "cancel"]);
  expect(screen.queryByRole("button", { name: "Rebuild sync identity" })).toBeNull();
});

it("reviews device-wide identity recovery, permits cancellation and only rebuilds after confirmation", async () => {
  let sequence = 0;
  let recovered = false;
  const { screen, requests } = await openSync(({ kind, profileId }) => {
    if (kind === "state") {
      return recovered
        ? { card: "new-public-code", deviceFingerprint: fingerprint }
        : { identityRecovery: "keyUnreadable", canReviewRecovery: profileId === source };
    }
    if (kind === "previewRecovery") return { profileId, reviewId: `recovery-${++sequence}`, affectedProfileCount: 2 };
    if (kind === "approveRecovery") {
      recovered = true;
      return { kind: "identityRecovered" };
    }
    return null;
  });
  await screen.findByText("Windows could not read this browser sync identity.");
  expect(screen.queryByRole("textbox", { name: "Public pairing code" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Review sync recovery" }));
  const approve = await screen.findByRole("button", { name: "Rebuild sync identity" });
  expect(approve.disabled).toBe(true);
  expect(screen.getByText("This affects all browser profiles on this device. Older transfer codes cannot be recovered.")).toBeTruthy();
  expect(screen.getByText("Browser profiles with saved sync information · 2")).toBeTruthy();
  expect(screen.getByText("Your bookmarks, settings, tabs and website data are kept.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(requests).toContainEqual({ kind: "cancel", reviewId: "recovery-1" }));
  expect(requests.some(request => request.kind === "approveRecovery")).toBe(false);

  const pick = screen.getByRole("combobox", { name: "Browser profile" });
  await waitFor(() => expect(pick.disabled).toBe(false));
  fireEvent.change(pick, { target: { value: target } });
  await screen.findByText("Select this window's active browser profile to review recovery.");
  expect(screen.queryByRole("button", { name: "Review sync recovery" })).toBeNull();
  await waitFor(() => expect(pick.disabled).toBe(false));
  fireEvent.change(pick, { target: { value: source } });
  const review = await screen.findByRole("button", { name: "Review sync recovery" });
  await waitFor(() => expect(pick.disabled).toBe(false));
  fireEvent.click(review);
  const confirmed = await screen.findByRole("checkbox", {
    name: "I understand that all browser sync pairings on this device must be set up again.",
  });
  confirmed.click();
  fireEvent.click(screen.getByRole("button", { name: "Rebuild sync identity" }));
  expect((await screen.findByRole("textbox", { name: "Public pairing code" })).value).toBe("new-public-code");
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Browser sync identity rebuilt. Pair your devices again."));
  expect(requests.filter(request => request.kind === "approveRecovery")).toEqual([
    { kind: "approveRecovery", profileId: source, reviewId: "recovery-2", confirmed: true },
  ]);
  expect(requests.filter(request => request.kind === "cancel")).toEqual([{ kind: "cancel", reviewId: "recovery-1" }]);
});

it("revokes a local pairing when the peer is unavailable, after explicit local fingerprint review", async () => {
  const { screen, requests } = await openSync(({ kind, profileId }) => {
    if (kind === "state")
      return {
        deviceFingerprint: "b".repeat(64),
        card: "public-code",
        peerFingerprint: fingerprint,
      };
    if (kind === "previewRevoke")
      return {
        reviewId: "revoke-local",
        profileId,
        peerFingerprint: fingerprint,
        peerProfileId: peer,
        preview: { kind: "revoke" },
      };
    if (kind === "approve") return { kind: "revoke" };
    return null;
  });
  const review = await screen.findByRole("button", { name: "Review revocation" });
  fireEvent.click(review);
  const approve = await screen.findByRole("button", { name: "Revoke pairing" });
  expect(approve.disabled).toBe(true);
  expect(
    screen.queryByText("I verified this complete fingerprint with the other device."),
  ).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() =>
    expect(requests).toContainEqual({ kind: "cancel", reviewId: "revoke-local" }),
  );
  expect(requests.some((request) => request.kind === "approve")).toBe(false);
  await waitFor(() => expect(screen.queryByRole("button", { name: "Revoke pairing" })).toBeNull());
  fireEvent.click(review);
  const confirm = await screen.findByRole("checkbox", {
    name: "I reviewed the displayed fingerprint and want to revoke this pairing on this device.",
  });
  confirm.click();
  fireEvent.click(screen.getByRole("button", { name: "Revoke pairing" }));
  await waitFor(() =>
    expect(requests).toContainEqual({
      kind: "approve",
      profileId: source,
      reviewId: "revoke-local",
      fingerprint,
      confirmed: true,
    }),
  );
});

it("reviews only checked updates and restorations, leaving conflicting links disabled", async () => {
  const { screen, requests } = await openSync(({ kind }) => {
    if (kind === "state") return senderState();
    if (kind === "previewReceive") return {
      reviewId: "changes", profileId: source, peerFingerprint: fingerprint, peerProfileId: peer,
      preview: {
        kind: "receiveBookmarks",
        tree: { folders: [], bookmarks: [
          bookmark("edited", "Updated", 0), bookmark("deleted", "Deleted", 1),
          bookmark("conflict", "Diverged", 2), bookmark("fresh", "New entry", 3),
        ] },
        selectionExclusions: [{ id: "conflict", reason: "changedOnBothDevices" }],
        linkChanges: {
          edited: { kind: "update", previousTitle: "Earlier", title: "Updated" },
          deleted: { kind: "restore" },
        },
      },
    };
    if (kind === "approve") return { kind: "receiveBookmarks" };
    return null;
  });
  const transfer = await screen.findByRole("textbox", { name: "Received encrypted transfer code" });
  fireEvent.input(transfer, { target: { value: "encrypted-bookmarks" } });
  fireEvent.click(screen.getByRole("button", { name: "Review received settings" }));
  const tree = within(await screen.findByRole("group", { name: "Select bookmarks and folders" }));
  expect(tree.getByText(/Earlier → Updated/)).toBeTruthy();
  expect(tree.getByRole("checkbox", { name: /Diverged/ }).disabled).toBe(true);
  expect(tree.getByRole("checkbox", { name: /Restore a locally deleted bookmark/ }).checked).toBe(false);
  const approve = screen.getByRole("button", { name: "Approve selected bookmark changes" });
  tree.getByRole("checkbox", { name: /Updated/ }).click();
  tree.getByRole("checkbox", { name: /New entry/ }).click();
  expect(approve.disabled).toBe(true);
  screen.getByRole("checkbox", { name: "I verified this complete fingerprint with the other device." }).click();
  approve.click();
  expect(await screen.findByText("Selected bookmark changes applied")).toBeTruthy();
  expect(requests).toContainEqual({
    kind: "approve", profileId: source, reviewId: "changes", fingerprint, confirmed: true,
    bookmarkIds: ["edited", "fresh"], reviewedChanges: ["edited"],
  });
});

it.each([false, true])("locates missing choices in tree order without selecting or approving them (restoring=%s)", async restoring => {
  const { screen, requests } = await openSync(({ kind, profileId }) => {
    if (kind === "state") return { ...senderState(), bookmarkHistory: [{ id: "saved", created: 1700000000, count: 3 }] };
    if (kind === "cancel") return;
    return {
      reviewId: "missing-fields", profileId, peerFingerprint: fingerprint, peerProfileId: peer,
      preview: {
        kind: "receiveBookmarks", restoring,
        tree: {
          folders: [{ id: "folder", parentId: null, title: "Manual", position: 0 }],
          bookmarks: [bookmark("blocked", "Excluded", 1), bookmark("item", "Open", 2)],
        },
        selectionExclusions: [{ id: "blocked", reason: "existingBookmark" }],
        linkChanges: {
          item: { kind: "update", titleConflict: true, previousTitle: "Earlier", title: "Open",
            destination: { previous: ["Guides"], incoming: [] } },
          folder: { kind: "folderTitle", previousTitle: "Draft", title: "Manual" },
        },
      },
    };
  });
  (await screen.findByRole("button", { name: restoring ? "Preview bookmark version" : "Review received settings" })).click();
  const tree = within(await screen.findByRole("group", { name: "Select bookmarks and folders" }));
  const folder = tree.getByRole("checkbox", { name: /Manual/ });
  const link = tree.getByRole("checkbox", { name: /Open/ });
  const [rename, title, destination] = tree.getAllByRole("combobox");
  const approve = screen.getByRole("button", { name: restoring ? "Restore selected bookmarks" : "Approve selected bookmark changes" });
  const locate = count => tree.getByRole("button", { name: t("Review unresolved fields") + " (" + count + ")" });
  expect(tree.queryByRole("button")).toBeNull();
  link.click();
  folder.click();
  locate(3).click();
  expect(document.activeElement).toBe(rename);
  expect(rename.value).toBe("");
  fireEvent.change(rename, { target: { value: "local" } });
  locate(2).click();
  expect(document.activeElement).toBe(title);
  fireEvent.change(title, { target: { value: "incoming" } });
  setLocale("zh-CN");
  locate(1).click();
  expect(document.activeElement).toBe(destination);
  expect(title.value).toBe("incoming");
  expect(destination.value).toBe("");
  expect(approve.disabled).toBe(true);
  link.click();
  expect(tree.queryByRole("button")).toBeNull();
  expect(title.value).toBe("");
  link.click();
  locate(2).click();
  expect(document.activeElement).toBe(title);
  fireEvent.change(title, { target: { value: "local" } });
  fireEvent.change(destination, { target: { value: "incoming" } });
  expect(tree.queryByRole("button")).toBeNull();
  expect(approve.disabled).toBe(true);
  setLocale("en");
  screen.getByRole("checkbox", { name: /I verified/ }).click();
  expect(approve.disabled).toBe(false);
  screen.getByRole("button", { name: "Cancel" }).click();
  await waitFor(() => expect(approve.isConnected).toBe(false));
  expect(requests.some(request => request.kind === "approve")).toBe(false);
});

it("requires every selected conflict to be resolved and clears choices on deselection", async () => {
  const { screen, requests } = await openSync(({ kind }) => {
    if (kind === "state") return senderState();
    if (kind === "previewReceive") return {
      reviewId: "conflicts", profileId: source, peerFingerprint: fingerprint, peerProfileId: peer,
      preview: {
        kind: "receiveBookmarks",
        tree: { folders: [], bookmarks: [bookmark("item", "Incoming title", 0)] },
        linkChanges: { item: {
          kind: "update", titleConflict: true, urlConflict: true,
          destination: { previous: ["Personal", "Guides"], incoming: [] },
          previousTitle: "Earlier title", title: "Incoming title",
          previousUrl: "https://local.test/", url: "https://example.test/",
        } },
      },
    };
    if (kind === "approve") return { kind: "receiveBookmarks" };
    return null;
  });
  fireEvent.input(await screen.findByRole("textbox", { name: "Received encrypted transfer code" }), { target: { value: "conflict" } });
  fireEvent.click(screen.getByRole("button", { name: "Review received settings" }));
  const tree = within(await screen.findByRole("group", { name: "Select bookmarks and folders" }));
  const place = tree.getByRole("combobox", { name: /Incoming title · Bookmark location/ });
  expect(tree.getByText(/Personal › Guides/)).toBeTruthy();
  expect(tree.getByText(/Bookmarks root/)).toBeTruthy();
  const title = tree.getByRole("combobox", { name: /Incoming title · Title/ });
  const url = tree.getByRole("combobox", { name: /Incoming title · URL/ });
  const check = tree.getByRole("checkbox", { name: /Incoming title/ });
  const approve = screen.getByRole("button", { name: "Approve selected bookmark changes" });
  screen.getByRole("checkbox", { name: "I verified this complete fingerprint with the other device." }).click();
  expect(title.disabled).toBe(true);
  check.click();
  expect(title.disabled).toBe(false);
  fireEvent.change(title, { target: { value: "incoming" } });
  expect(approve.disabled).toBe(true);
  check.click();
  check.click();
  expect(title.value).toBe("");
  fireEvent.change(url, { target: { value: "incoming" } });
  expect(approve.disabled).toBe(true);
  fireEvent.change(title, { target: { value: "local" } });
  expect(approve.disabled).toBe(true);
  fireEvent.change(place, { target: { value: "incoming" } });
  expect(approve.disabled).toBe(false);
  approve.click();
  expect(await screen.findByText("Selected bookmark changes applied")).toBeTruthy();
  expect(requests).toContainEqual({
    kind: "approve", profileId: source, reviewId: "conflicts", fingerprint, confirmed: true,
    bookmarkIds: ["item"], reviewedChanges: ["item"], conflictChoices: { item: { title: "local", url: "incoming", destination: "incoming" } },
  });
});

it.each([
  ["previewBookmarkHistory", "Preview bookmark version", "Restore selected bookmarks", "Browser sync changed; review the operation again"],
  ["previewReceive", "Review received settings", "Approve selected bookmark changes", "Browser sync worker stopped"],
])("requires a fresh location decision after a failed %s approval", async (kind, action, approval, failure) => {
  const restoring = kind === "previewBookmarkHistory";
  const title = "跨文件夹的中文书签".repeat(12);
  let attempt = 0;
  const { screen, requests } = await openSync(request => {
    if (request.kind === "state") return { ...senderState(), bookmarkHistory: [{ id: "saved", created: 1700000000, count: 4 }] };
    if (request.kind === kind) return {
      reviewId: `review-${++attempt}`, profileId: source, peerFingerprint: fingerprint, peerProfileId: peer,
      preview: {
        kind: "receiveBookmarks", restoring,
        tree: {
          folders: [
            { id: "empty", title: "空目录", parentId: "dest", position: 1 },
            { id: "dest", title: "目标", parentId: null, position: 0 },
          ],
          bookmarks: [
            { ...bookmark("same-url", "同网址", 2), folderId: "dest" },
            { ...bookmark("moved", title, 0), folderId: "dest" },
          ],
        },
        selectionExclusions: [{ id: "dest", reason: "existingParent" }],
        linkChanges: { moved: { kind: "update", destination: {
          previous: attempt === 1 ? ["原目录"] : ["新目录"], incoming: ["目标"],
        } } },
      },
    };
    if (request.kind === "approve") {
      if (request.reviewId === "review-1") throw restoring ? new Error(failure) : failure;
      return { kind: "receiveBookmarks" };
    }
  });
  const preview = await screen.findByRole("button", { name: action });
  const transfer = screen.getByRole("textbox", { name: "Received encrypted transfer code" });
  if (!restoring) fireEvent.input(transfer, { target: { value: "synthetic-transfer" } });
  preview.click();
  const stale = await screen.findByRole("button", { name: approval });
  const tree = within(screen.getByRole("group", { name: "Select bookmarks and folders" }));
  const boxes = tree.getAllByRole("checkbox");
  expect(boxes[0].disabled).toBe(true);
  expect(boxes[1]).toBe(tree.getByRole("checkbox", { name: /跨文件夹/ }));
  expect(boxes[2]).toBe(tree.getByRole("checkbox", { name: /空目录/ }));
  expect(boxes[3]).toBe(tree.getByRole("checkbox", { name: /同网址/ }));
  expect(tree.getByText("Local value · 原目录")).toBeTruthy();
  boxes[1].click();
  fireEvent.change(tree.getByRole("combobox"), { target: { value: "incoming" } });
  screen.getByRole("checkbox", { name: /I verified/ }).click();
  stale.click();
  await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(failure));
  fireEvent.click(stale);
  expect(requests.filter(r => r.kind === "approve")).toHaveLength(1);
  expect(stale.isConnected).toBe(false);
  expect(document.activeElement).toBe(preview);
  if (!restoring) expect(transfer.value).toBe("synthetic-transfer");

  preview.click();
  const fresh = await screen.findByRole("button", { name: approval });
  expect(screen.getByText("Local value · 新目录")).toBeTruthy();
  const check = screen.getByRole("checkbox", { name: /跨文件夹/ });
  const confirmed = screen.getByRole("checkbox", { name: /I verified/ });
  const location = screen.getByRole("combobox", { name: /Bookmark location/ });
  expect(check.checked).toBe(false);
  expect(confirmed.checked).toBe(false);
  expect(location.value).toBe("");
  check.click();
  confirmed.click();
  expect(fresh.disabled).toBe(true);
  fireEvent.change(location, { target: { value: "local" } });
  fresh.click();
  await screen.findByText(restoring ? "Bookmark version restored" : "Selected bookmark changes applied");
  expect(requests.filter(r => r.kind === "approve")).toEqual(["incoming", "local"].map((destination, index) => ({
    kind: "approve", profileId: source, reviewId: `review-${index + 1}`, fingerprint, confirmed: true,
    bookmarkIds: ["moved"], reviewedChanges: ["moved"], conflictChoices: { moved: { destination } },
  })));
  expect(requests.some(r => r.kind === "cancel")).toBe(false);
});

it.each(["pair", "send"])("invalidates the %s approval when its source changes", async kind => {
  const pairing = kind === "pair";
  const { screen, requests } = await openSync(request => {
    if (request.kind === "state") return pairing
      ? { deviceFingerprint: "b".repeat(64), card: "own-card" }
      : senderState();
    if (request.kind === (pairing ? "previewPeer" : "previewSend")) return {
      reviewId: request.card ?? request.fields.join(","), profileId: source,
      peerFingerprint: fingerprint, peerProfileId: peer,
      preview: pairing ? { kind } : { kind, changes: request.fields.map(field => ({ field, value: null })) },
    };
    if (request.kind === "approve") return { kind, transfer: "synthetic" };
  });
  const start = await screen.findByRole("button", { name: pairing ? "Review pairing" : "Review settings to send" });
  const card = screen.queryByRole("textbox", { name: "Other device's public pairing code" });
  const edit = value => fireEvent.input(card, { target: { value } });
  if (pairing) edit("card-A");
  else screen.getByRole("checkbox", { name: "Search engine" }).click();
  start.click();
  const name = pairing ? "Approve pairing" : "Approve and create transfer";
  const old = await screen.findByRole("button", { name });
  screen.getByRole("checkbox", { name: /I verified/ }).click();
  expect(old.disabled).toBe(false);
  if (pairing) edit("card-B");
  else {
    screen.getByRole("checkbox", { name: "Search engine" }).click();
    screen.getByRole("checkbox", { name: "Tab layout" }).click();
  }
  old.click();
  expect(requests.some(r => r.kind === "approve")).toBe(false);
  expect(old.isConnected).toBe(false);
  expect(requests.filter(r => r.kind === "cancel")).toEqual([
    { kind: "cancel", reviewId: pairing ? "card-A" : "searchEngine" },
  ]);
  start.click();
  const fresh = await screen.findByRole("button", { name });
  expect(fresh.disabled).toBe(true);
  screen.getByRole("checkbox", { name: /I verified/ }).click();
  fresh.click();
  await waitFor(() => expect(requests.filter(r => r.kind === "approve").map(r => r.reviewId))
    .toEqual([pairing ? "card-B" : "verticalTabs"]));
});

it.each(["receiveBookmarks", "receive"])("invalidates a %s review when its transfer code is edited", async kind => {
  const bookmarks = kind === "receiveBookmarks";
  const { screen, requests } = await openSync(request => {
    if (request.kind === "state") return senderState();
    if (request.kind === "previewReceive") return {
      reviewId: request.transfer, profileId: source, peerFingerprint: fingerprint, peerProfileId: peer,
      preview: bookmarks
        ? { kind, tree: { folders: [], bookmarks: [bookmark("entry", request.transfer, 0)] } }
        : { kind, changes: [{ field: "userAgent", current: null, value: request.transfer }] },
    };
    if (request.kind === "cancel" && bookmarks) throw Error("Browser sync worker stopped");
    if (request.kind === "approve") return { kind };
  });
  const code = await screen.findByRole("textbox", { name: "Received encrypted transfer code" });
  const preview = screen.getByRole("button", { name: "Review received settings" });
  const name = bookmarks ? "Approve and add bookmarks" : "Approve and apply settings";
  const edit = value => fireEvent.input(code, { target: { value } });
  edit("transfer-A");
  preview.click();
  const stale = await screen.findByRole("button", { name });
  if (bookmarks) screen.getByRole("checkbox", { name: /transfer-A/ }).click();
  screen.getByRole("checkbox", { name: /I verified/ }).click();
  expect(stale.disabled).toBe(false);
  edit("transfer-B");
  fireEvent.click(stale);
  expect(requests.some(r => r.kind === "approve")).toBe(false);
  expect(stale.isConnected).toBe(false);
  expect(requests.filter(r => r.kind === "cancel")).toEqual([{ kind: "cancel", reviewId: "transfer-A" }]);
  expect(code.value).toBe("transfer-B");
  preview.click();
  const fresh = await screen.findByRole("button", { name });
  expect(fresh.disabled).toBe(true);
  const verify = screen.getByRole("checkbox", { name: /I verified/ });
  expect(verify.checked).toBe(false);
  verify.click();
  if (bookmarks) {
    expect(fresh.disabled).toBe(true);
    screen.getByRole("checkbox", { name: /transfer-B/ }).click();
  }
  fresh.click();
  await screen.findByText(bookmarks ? "Browser bookmarks added" : "Browser sync settings applied");
  expect(requests.filter(r => r.kind === "approve").map(r => r.reviewId)).toEqual(["transfer-B"]);
});

it("only saves versions by choice and requires reviewed entries to restore a local version", async () => {
  const { screen, requests } = await openSync(({ kind }) => {
    if (kind === "state") return { ...senderState(), bookmarkHistory: [{ id: "saved", created: 1700000000, count: 1 }] };
    if (kind === "previewBookmarkHistory" || kind === "previewReceive") return {
      reviewId: kind, profileId: source, peerFingerprint: fingerprint, peerProfileId: peer,
      preview: { kind: "receiveBookmarks", restoring: kind === "previewBookmarkHistory",
        linkChanges: kind === "previewBookmarkHistory"
          ? { item: { kind: "update", titleConflict: true, previousTitle: "New guide", title: "Guide" } } : {},
        tree: { folders: [], bookmarks: [bookmark("item", "Guide", 0)] } },
    };
    if (kind === "approve") return { kind: "receiveBookmarks" };
    return null;
  });
  fireEvent.input(await screen.findByRole("textbox", { name: "Received encrypted transfer code" }), { target: { value: "code" } });
  screen.getByRole("button", { name: "Review received settings" }).click();
  const keep = await screen.findByRole("checkbox", { name: /Save a local version/ });
  expect(keep.checked).toBe(false);
  keep.click();
  screen.getByRole("checkbox", { name: /Guide/ }).click();
  screen.getByRole("checkbox", { name: /I verified/ }).click();
  screen.getByRole("button", { name: "Approve and add bookmarks" }).click();
  await screen.findByText("Browser bookmarks added");
  expect(requests).toContainEqual(expect.objectContaining({ kind: "approve", keepVersion: true }));
  screen.getByRole("button", { name: "Preview bookmark version" }).click();
  const restore = await screen.findByRole("button", { name: "Restore selected bookmarks" });
  fireEvent.input(screen.getByRole("textbox", { name: "Received encrypted transfer code" }), { target: { value: "unrelated" } });
  expect(restore.isConnected).toBe(true);
  expect(requests).toContainEqual({ kind: "previewBookmarkHistory", profileId: source, snapshot: "saved" });
  expect(screen.queryByRole("checkbox", { name: /Save a local version/ })).toBeNull();
  screen.getByRole("checkbox", { name: /I verified/ }).click();
  expect(restore.disabled).toBe(true);
  screen.getByRole("checkbox", { name: /Guide/ }).click();
  expect(restore.disabled).toBe(true);
  expect(screen.getByText("Saved version · Guide")).toBeTruthy();
  fireEvent.change(screen.getByRole("combobox", { name: "Guide · Title" }), { target: { value: "incoming" } });
  restore.click();
  await screen.findByText("Bookmark version restored");
  expect(requests).toContainEqual(expect.objectContaining({ kind: "approve", reviewId: "previewBookmarkHistory", bookmarkIds: ["item"] }));
});

it.each(["bookmark", "settings"])("distinguishes same-second %s versions and discards the exact old preview", async type => {
  const bookmarks = type === "bookmark";
  const list = bookmarks ? "bookmarkHistory" : "settingHistory";
  const operation = bookmarks ? "previewBookmarkHistory" : "previewSettingHistory";
  const count = bookmarks ? 1 : 2;
  const history = ["first", "second"].map(id => ({ id, created: 1700000000, count }));
  const { screen, requests } = await openSync(({ kind, snapshot, profileId }) => {
    if (kind === "state") return { ...senderState(), [list]: history };
    if (kind === "cancel") return;
    return {
      profileId, reviewId: snapshot, peerFingerprint: fingerprint, peerProfileId: peer,
      preview: bookmarks
        ? { kind: "receiveBookmarks", restoring: true, tree: { folders: [], bookmarks: [bookmark("guide", snapshot, 0)] } }
        : { kind: "receive", restoring: true, changes: [
          { field: "userAgent", current: null, value: snapshot },
          { field: "verticalTabs", current: false, value: null },
        ] },
    };
  });
  const versions = await screen.findByRole("combobox", { name: "Local " + type + " versions" });
  const labels = () => Array.from(versions.options, option => option.textContent);
  const suffix = bookmarks ? "1 entry" : "2 entries";
  expect(labels()).toEqual(history.map((_, index) => expect.stringMatching(new RegExp(`^#${index + 1} · .* · ${suffix}$`))));
  const preview = screen.getByRole("button", { name: "Preview " + type + " version" });
  fireEvent.change(versions, { target: { value: "second" } });
  setLocale("zh-CN");
  expect(versions.value).toBe("second");
  expect(labels()[1]).toMatch(new RegExp(`^#2 · .* · ${count} 项$`));
  preview.click();
  const review = await screen.findByRole("button", { name: t(bookmarks ? "Restore selected bookmarks" : "Restore reviewed settings") });
  expect(review.disabled).toBe(true);
  fireEvent.change(versions, { target: { value: "first" } });
  expect(review.isConnected).toBe(false);
  expect(requests.filter(item => item.kind === operation).map(item => item.snapshot)).toEqual(["second"]);
  expect(requests.at(-1)).toEqual({ kind: "cancel", reviewId: "second" });
});

it("keeps a valid bookmark version available without offering damaged or ambiguous snapshots", async () => {
  const valid = { id: "good", created: 1700000000, count: 2 };
  const duplicate = { ...valid, id: "duplicate" };
  const { screen, requests } = await openSync(({ kind }) => {
    if (kind === "state") return { ...senderState(), bookmarkHistory: [
      duplicate, { ...duplicate, created: 1690000000 }, null, { ...valid, id: " " },
      { ...valid, id: "invalid-time", created: 1e15 }, { ...valid, id: "bad-count", count: -1 },
      { ...valid, id: "empty-version", count: 0 }, { ...valid, id: "too-many", count: 129 }, valid,
    ] };
    throw new Error("This bookmark version is unavailable. Review another version.");
  });
  const versions = await screen.findByRole("combobox", { name: "Local bookmark versions" });
  expect(Array.from(versions.options, option => option.value)).toEqual(["good"]);
  expect(screen.getByText("Some local bookmark versions are unavailable.")).toBeTruthy();
  screen.getByRole("button", { name: "Preview bookmark version" }).click();
  await waitFor(() => expect(requests.at(-1)).toEqual({ kind: "previewBookmarkHistory", snapshot: "good", profileId: source }));
});

it("keeps the other sync controls usable when no bookmark version can be identified", async () => {
  const { screen, requests } = await openSync(() => ({ ...senderState(), bookmarkHistory: [{ created: 1700000000, count: 1 }] }));
  await screen.findByRole("button", { name: "Review received settings" });
  expect(screen.queryByRole("button", { name: "Preview bookmark version" })).toBeNull();
  expect(screen.getByText("Some local bookmark versions are unavailable.")).toBeTruthy();
  expect(requests.map(request => request.kind)).toEqual(["profiles", "state"]);
});

it("shows local settings versions and discards the previous review when switching versions", async () => {
  const { screen, requests } = await openSync(({ kind, snapshot }) => {
    if (kind === "state") return { ...senderState(), settingHistory: [
      { id: "first", created: 1700000000, count: 1 }, { id: "second", created: 1690000000, count: 1 },
    ] };
    if (kind === "previewSettingHistory" || kind === "previewReceive") return {
      profileId: source, reviewId: snapshot ?? "inbound", peerFingerprint: fingerprint, peerProfileId: peer,
      preview: { kind: "receive", restoring: Boolean(snapshot), changes: [{ field: "userAgent", current: "Before", value: "After" }] },
    };
    if (kind === "approve") return { kind: "receive", changed: true };
    return null;
  });
  const versions = await screen.findByRole("combobox", { name: "Local settings versions" });
  screen.getByRole("button", { name: "Review received settings" }).click();
  const keep = await screen.findByRole("checkbox", { name: "Save the received settings as a local version" });
  fireEvent.change(versions, { target: { value: "second" } });
  expect(keep.isConnected).toBe(true);
  fireEvent.change(versions, { target: { value: "first" } });
  expect(keep.checked).toBe(false);
  const preview = screen.getByRole("button", { name: "Preview settings version" });
  preview.click();
  const approve = await screen.findByRole("button", { name: "Restore reviewed settings" });
  expect(approve.disabled).toBe(true);
  expect(screen.queryByRole("checkbox", { name: /Save the received/ })).toBeNull();
  fireEvent.change(versions, { target: { value: "second" } });
  await waitFor(() => {
    expect(approve.isConnected).toBe(false);
    expect(screen.getByRole("combobox", { name: "Browser profile" }).disabled).toBe(false);
  });
  expect(requests).toContainEqual({ kind: "cancel", reviewId: "first" });
  preview.click();
  const next = await screen.findByRole("button", { name: "Restore reviewed settings" });
  screen.getByRole("checkbox", { name: /I verified/ }).click();
  next.click();
  await waitFor(() => expect(requests).toContainEqual(expect.objectContaining({ kind: "approve", reviewId: "second" })));
});

it("keeps the selected profile name distinct from translated UI labels during review", async () => {
  const dialog = showBrowserProfileSync({
    profiles: { ...profiles, currentProfileId: target, profiles: [{ id: target, name: "Open" }, { id: peer, name: "打开" }] },
    request: async ({ kind, profileId }) => kind === "state" ? senderState() : {
      reviewId: "review", profileId, peerFingerprint: fingerprint, peerProfileId: peer,
      preview: { kind: "receive", changes: [{ field: "searchEngine", current: null, value: "bing" }] },
    },
    onClose: vi.fn(),
  });
  const view = within(dialog);
  const review = await view.findByRole("button", { name: "Review received settings" });
  const picker = view.getByRole("combobox", { name: "Browser profile" });
  setLocale("zh-CN");
  review.click();
  await view.findByRole("button", { name: t("Approve and apply settings") });
  expect(Array.from(picker.options, option => option.text)).toEqual([t("Default browser profile"), "Open", "打开"]);
  expect(picker.value).toBe(target);
  expect(view.getByText(t("Selected profile") + " · Open")).toBeTruthy();
  dialog.close();
});

it("requires a separate folder name decision while keeping blocked descendants out", async () => {
  const { screen, requests } = await openSync(({ kind, profileId }) => {
    if (kind === "state") return { deviceFingerprint: "b".repeat(64), card: "public-code", peerFingerprint: fingerprint };
    if (kind === "previewReceive") return {
      reviewId: "names", profileId, peerFingerprint: fingerprint, peerProfileId: peer,
      preview: {
        kind: "receiveBookmarks",
        tree: { folders: [{ id: "a", title: "Remote", parentId: null }, { id: "b", title: "Blocked", parentId: "a" }], bookmarks: [] },
        selectionExclusions: [{ id: "b", reason: "incompatibleFolder" }],
        linkChanges: { a: { kind: "folderTitle", previousTitle: "Original", title: "Remote" } },
      },
    };
    if (kind === "approve") return { kind: "receiveBookmarks" };
    return null;
  });
  fireEvent.input(await screen.findByRole("textbox", { name: "Received encrypted transfer code" }), { target: { value: "synthetic" } });
  screen.getByRole("button", { name: "Review received settings" }).click();
  const tree = within(await screen.findByRole("group", { name: "Select bookmarks and folders" }));
  expect(tree.getByRole("checkbox", { name: /Blocked/ }).disabled).toBe(true);
  tree.getByRole("checkbox", { name: /Remote/ }).click();
  screen.getByRole("checkbox", { name: "I verified this complete fingerprint with the other device." }).click();
  const approve = screen.getByRole("button", { name: "Approve selected bookmark changes" });
  expect(approve.disabled).toBe(true);
  fireEvent.change(tree.getByRole("combobox"), { target: { value: "incoming" } });
  approve.click();
  await screen.findByText("Selected bookmark changes applied");
  expect(requests).toContainEqual(expect.objectContaining({
    bookmarkIds: ["a"], reviewedChanges: ["a"], conflictChoices: { a: { title: "incoming" } },
  }));
});
