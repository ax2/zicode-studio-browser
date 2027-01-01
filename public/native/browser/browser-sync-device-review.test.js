import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { getLocale, setLocale, t } from "../../i18n.js";
import { showBrowserProfileSync } from "./browser-profile-sync.js";

const locale = getLocale();
const fingerprints = ["a12b34cd".repeat(8), "ed56ab78".repeat(8)];
const consent = "I verified this complete fingerprint with the other device.";
const forward = "Review device fingerprint";
const back = "Back to bookmark review";
const profileId = "work";
const entry = { id: "page", title: "Article", position: 0, folderId: null, url: "https://docs.example/current" };
const tree = { folders: [], bookmarks: [entry] };
const change = { kind: "update", previousUrl: "https://docs.example/old", url: entry.url, urlConflict: true };

const proto = HTMLDialogElement.prototype;
const original = Object.getOwnPropertyDescriptors(proto);

beforeEach(() => {
  setLocale("en");
  Object.defineProperties(proto, {
    showModal: { configurable: true, value() { this.open = true; } },
    close: { configurable: true, value() { this.open = false; this.dispatchEvent(new Event("close")); } },
  });
});

afterEach(() => {
  document.querySelector("dialog")?.close();
  document.body.replaceChildren();
  for (const name of ["showModal", "close"]) {
    if (original[name]) Object.defineProperty(proto, name, original[name]);
    else delete proto[name];
  }
  setLocale(locale);
});

async function openReview(preview) {
  const requests = [];
  let index = 0;
  const dialog = showBrowserProfileSync({
    profiles: { profiles: [], defaultProfileId: profileId, currentProfileId: profileId },
    request: async request => {
      requests.push(request);
      if (request.kind === "state") return {
        deviceFingerprint: "0".repeat(64), card: "demo", bookmarkReady: true,
        peerFingerprint: preview.kind === "pair" ? null : "b".repeat(64),
        bookmarkHistory: [{ id: "saved", created: 1700000000, count: 1 }],
        settingHistory: [{ id: "stored", created: 1700000000, count: 1 }],
      };
      if (request.kind === "cancel") return {};
      if (request.kind === "bookmarkCatalog") return { revision: 2, tree };
      if (request.kind === "approve") return { kind: preview.kind };
      return { profileId, reviewId: `review-${index}`, peerFingerprint: fingerprints[index++], peerProfileId: "Open", preview };
    },
    onClose: vi.fn(),
    onRestore: vi.fn(),
  });
  const view = within(dialog);
  const action = name => view.getByRole("button", { name: t(name) });
  await view.findByRole("button", { name: /Review pairing|Review revocation/ });
  const field = view.getByRole("textbox", { name: /Other device's public pairing code|Received encrypted transfer code/ });
  fireEvent.input(field, { target: { value: "sample" } });
  return { view, requests, action };
}

function expectFingerprint(input, index = 0) {
  const id = input.getAttribute("aria-describedby");
  expect(id).toBeTruthy();
  const code = document.getElementById(id);
  expect(code.textContent).toBe(fingerprints[index]);
  expect(code.getAttribute("translate")).toBe("no");
  expect(input.closest("label").previousElementSibling.contains(code)).toBe(true);
  return code;
}

it.each([false, true])("starts a bookmark review at its heading and keeps consent separate from conflicts (restore=%s)", async restoring => {
  const { view, action, requests } = await openReview({ kind: "receiveBookmarks", restoring, tree, linkChanges: { page: change } });
  const trigger = restoring ? "Preview bookmark version" : "Review received settings";
  const title = restoring ? "Restore selected bookmarks" : "Approve selected bookmark changes";
  action(trigger).click();
  const heading = await view.findByRole("heading", { name: title });
  expect(document.activeElement).toBe(heading);
  const peer = view.getByRole("checkbox", { name: consent });
  expectFingerprint(peer);
  const approval = action(title);
  action(forward).click();
  expect(document.activeElement).toBe(peer);
  expect(peer.checked).toBe(false);
  expect(approval.disabled).toBe(true);
  action(back).click();
  expect(document.activeElement).toBe(heading);
  const link = view.getByRole("checkbox", { name: /Article/ });
  link.click();
  action(forward).click();
  peer.click();
  expect(approval.disabled).toBe(true);
  action("Review unresolved fields (1)").click();
  const choice = view.getByRole("combobox", { name: /Article/ });
  expect(document.activeElement).toBe(choice);
  fireEvent.change(choice, { target: { value: "local" } });
  expect(approval.disabled).toBe(false);
  action(back).click();
  setLocale("zh-CN");
  expect(document.activeElement).toBe(heading);
  action(forward).click();
  expect(document.activeElement).toBe(peer);
  expectFingerprint(peer);
  expect(view.getByText("Open").textContent).toBe("Open");
  expect(link.checked && peer.checked).toBe(true);
  expect(choice.value).toBe("local");
  expect(requests.map(item => item.kind)).toEqual(["state", restoring ? "previewBookmarkHistory" : "previewReceive"]);
  approval.click();
  await waitFor(() => expect(requests.filter(item => item.kind === "approve")).toEqual([{
    kind: "approve", profileId, reviewId: "review-0", fingerprint: fingerprints[0], confirmed: true,
    bookmarkIds: ["page"], reviewedChanges: ["page"], conflictChoices: { page: { url: "local" } },
  }]));
});

it("starts the read-only sender review above the tree and drops its device description on cancel", async () => {
  const { view, action, requests } = await openReview({ kind: "sendBookmarks", tree });
  action("Choose bookmarks to send").click();
  (await view.findByRole("checkbox", { name: /Article/ })).click();
  action("Review bookmarks to send").click();
  const heading = await view.findByRole("heading", { name: "Approve bookmark transfer" });
  expect(document.activeElement).toBe(heading);
  expect(view.queryByRole("checkbox", { name: /Article/ })).toBeNull();
  action(forward).click();
  const peer = view.getByRole("checkbox", { name: consent });
  const code = expectFingerprint(peer);
  peer.click();
  action(back).click();
  expect(document.activeElement).toBe(heading);
  expect(peer.checked).toBe(true);
  action("Cancel").click();
  await waitFor(() => expect(document.activeElement).toBe(action("Choose bookmarks to send")));
  expect(document.getElementById(code.id)).toBeNull();
  expect(requests.map(item => item.kind)).toEqual(["state", "bookmarkCatalog", "previewBookmarkSend", "cancel"]);
});

it.each([
  ["Review pairing", "pair", false],
  ["Review revocation", "revoke", false],
  ["Review settings to send", "send", false],
  ["Review received settings", "receive", false],
  ["Preview settings version", "receive", true],
])("associates %s only with the current review fingerprint", async (trigger, kind, restoring) => {
  const changes = [{ field: "searchEngine", value: "bing", ...(kind === "receive" ? { current: null } : {}) }];
  const { view, requests, action } = await openReview({ kind, restoring, ...(["receive", "send"].includes(kind) ? { changes } : {}) });
  if (kind === "send") view.getByRole("checkbox", { name: "Search engine" }).click();
  for (const index of [0, 1]) {
    action(trigger).click();
    const peer = await view.findByRole("checkbox", { name: /fingerprint/ });
    expect(peer.checked).toBe(false);
    expect(document.activeElement).toBe(peer);
    expect(view.queryByRole("button", { name: forward })).toBeNull();
    const code = expectFingerprint(peer, index);
    peer.click();
    action("Cancel").click();
    await waitFor(() => expect(document.activeElement).toBe(action(trigger)));
    expect(document.getElementById(code.id)).toBeNull();
  }
  expect(requests.some(item => item.kind === "approve")).toBe(false);
});
