import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { getLocale, setLocale, t } from "../../i18n.js";
import { showBrowserProfileSync } from "./browser-profile-sync.js";

const previous = getLocale();
const fingerprint = "b".repeat(64);
const tree = {
  folders: [
    { id: "folder", parentId: null, title: "Open", position: 0 },
    { id: "empty", parentId: null, title: "Empty", position: 1 },
  ],
  bookmarks: ["second", "first", "excluded"].map((id, index) => ({
    id, title: "Close <img>", folderId: "folder", position: [1, 0, 2][index], url: "https://guide.test/new",
  })),
};
const change = {
  kind: "update", previousTitle: "Previous", title: "Close <img>", titleConflict: true,
  previousUrl: "https://guide.test/old", url: "https://guide.test/new", urlConflict: true,
};
const prototype = HTMLDialogElement.prototype;
const original = Object.getOwnPropertyDescriptors(prototype);
let dialog;
beforeEach(() => {
  setLocale("en");
  Object.defineProperty(prototype, "showModal", { configurable: true, value() { this.open = true; } });
  Object.defineProperty(prototype, "close", { configurable: true, value() {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  } });
});
afterEach(() => {
  if (dialog?.open) dialog.close();
  for (const name of ["showModal", "close"]) {
    if (original[name]) Object.defineProperty(prototype, name, original[name]);
    else delete prototype[name];
  }
  document.body.replaceChildren();
  setLocale(previous);
});

async function open(restoring = false, linkChanges = { first: change }) {
  const requests = [];
  const request = async message => {
    requests.push(message);
    const { kind, profileId } = message;
    if (kind === "state") return {
      deviceFingerprint: "a".repeat(64), peerFingerprint: fingerprint, card: "sample", bookmarkReady: true,
      bookmarkHistory: [{ id: "sample", created: 1700000000, count: 5 }],
    };
    if (kind === "bookmarkCatalog") return { tree, revision: 1 };
    if (kind === "approve") return { kind: "receiveBookmarks" };
    if (kind === "cancel") return {};
    if (kind !== (restoring ? "previewBookmarkHistory" : "previewReceive")) throw Error("Unexpected operation");
    return {
      profileId, reviewId: "review", peerProfileId: "there", peerFingerprint: fingerprint,
      preview: { kind: "receiveBookmarks", restoring, tree, linkChanges,
        selectionExclusions: [{ id: "excluded", reason: "existingBookmark" }] },
    };
  };
  dialog = showBrowserProfileSync({
    request, profiles: { defaultProfileId: "here", currentProfileId: "here", profiles: [] },
    onRestore: vi.fn(), onClose: vi.fn(),
  });
  const view = within(dialog);
  const start = await view.findByRole("button", { name: restoring ? "Preview bookmark version" : "Review received settings" });
  start.click();
  const group = await view.findByRole("group", { name: "Select bookmarks and folders" });
  const checks = within(group).getAllByRole("checkbox");
  const fields = within(group).queryAllByRole("combobox");
  const review = dialog.querySelector(".browser-bookmark-selection-review");
  const summary = review.querySelector("summary");
  const peer = view.getByRole("checkbox", { name: "I verified this complete fingerprint with the other device." });
  const approve = view.getByRole("button", { name: restoring ? "Restore selected bookmarks" :
    Object.keys(linkChanges).length ? "Approve selected bookmark changes" : "Approve and add bookmarks" });
  return { requests, start, view, group, checks, fields, review, summary, peer, approve };
}

it.each([false, true])("rechecks the exact explicit choices in tree order before approval (restore=%s)", async restoring => {
  const { requests, group, checks, fields, review, summary, peer, approve } = await open(restoring);
  expect(review.hidden).toBe(true);
  expect(checks[3].disabled).toBe(true);
  for (const index of [4, 2, 1]) checks[index].click();
  peer.click();
  expect(approve.disabled).toBe(true);
  expect(approve.getAttribute("aria-describedby")).toBe(summary.id);
  expect(summary.textContent).toContain("Review checked entries (3)");
  expect(summary.textContent).toContain("Additional parent folders (1)");
  expect(summary.textContent).toContain("Pending choices (2)");
  fireEvent.change(fields[0], { target: { value: "local" } });
  summary.click();
  await waitFor(() => expect(review.querySelectorAll("li").length).toBe(3));
  const titles = () => [...review.querySelectorAll("bdi")].map(el => el.textContent);
  expect(titles()[0]).toMatch(/^#2 · .*Close <img>/);
  expect(titles()[1]).toMatch(/^#3 · .*Close <img>/);
  expect(titles()[2]).toContain("Empty");
  expect(review.querySelector("input, select, img, a")).toBeNull();
  expect(summary.textContent).toContain("Keep local value (1)");
  expect(summary.textContent).toContain("Pending choices (1)");
  const first = review.querySelector("li");
  const fieldButton = first.querySelectorAll("button")[2];
  fieldButton.click();
  expect(document.activeElement).toBe(fields[1]);
  expect(fields[1].value).toBe("");
  fireEvent.change(fields[1], { target: { value: "incoming" } });
  expect(approve.disabled).toBe(false);
  expect(review.textContent).toContain("https://guide.test/new");
  expect(review.textContent).toContain("Previous");
  expect(summary.textContent).toContain(restoring ? "Use the saved version (1)" : "Use incoming value (1)");
  const back = within(group).getByRole("button", { name: "Back to checked entries" });
  back.click();
  const returned = review.querySelector("li").querySelectorAll("button")[2];
  expect(document.activeElement).toBe(returned);
  setLocale("zh-CN");
  expect(document.activeElement).toBe(returned);
  expect(review.open).toBe(true);
  expect(review.textContent).toContain("Close <img>");
  expect(summary.textContent).toContain(t("Keep local value"));
  expect(summary.textContent).toContain(t(restoring ? "Use the saved version" : "Use incoming value"));
  expect(returned.textContent).toContain(t(restoring ? "Saved version" : "Other device"));
  expect(peer.checked).toBe(true);
  expect(requests.map(r => r.kind)).toEqual(["state", restoring ? "previewBookmarkHistory" : "previewReceive"]);
  approve.click();
  await waitFor(() => expect(requests.some(r => r.kind === "approve")).toBe(true));
  expect(requests.filter(r => r.kind === "approve")).toEqual([{
    kind: "approve", profileId: "here", reviewId: "review", confirmed: true, fingerprint,
    bookmarkIds: ["first", "second", "empty"], reviewedChanges: ["first"],
    conflictChoices: { first: { title: "local", url: "incoming" } },
  }]);
});

it("retains the full preview and drops stale fields, links and counts on deselection and cancellation", async () => {
  const { requests, group, checks, fields, review, summary, view, peer, approve, start } = await open();
  checks[1].click();
  checks[2].click();
  peer.click();
  summary.click();
  await waitFor(() => expect(review.querySelectorAll("li").length).toBe(2));
  fireEvent.change(fields[0], { target: { value: "incoming" } });
  const first = review.querySelector("button");
  first.click();
  expect(document.activeElement).toBe(checks[1]);
  expect(checks[1].checked).toBe(true);
  checks[1].click();
  expect(fields[0].value).toBe("");
  expect(summary.textContent).not.toContain("Conflict choices");
  expect(approve.disabled).toBe(false);
  within(group).getByRole("button", { name: "Back to checked entries" }).click();
  expect(document.activeElement).toBe(summary);
  expect(review.querySelectorAll("li")).toHaveLength(1);
  expect(within(group).getAllByRole("checkbox")).toHaveLength(5);
  checks[2].click();
  expect(approve.disabled).toBe(true);
  expect(approve.hasAttribute("aria-describedby")).toBe(false);
  expect(review.hidden).toBe(true);
  expect(review.open).toBe(false);
  checks[1].click();
  expect(summary.textContent).toContain("Pending choices (2)");
  view.getByRole("button", { name: "Cancel" }).click();
  await waitFor(() => expect(review.isConnected).toBe(false));
  expect(requests.at(-1)).toMatchObject({ kind: "cancel", reviewId: "review" });
  await waitFor(() => expect(view.getByRole("button", { name: "Close" }).disabled).toBe(false));
  start.click();
  await waitFor(() => expect(dialog.querySelector(".browser-bookmark-selection-review")?.hidden).toBe(true));
  expect(requests.some(r => r.kind === "approve")).toBe(false);
});

it("counts a selected parent once and never attributes a child's decision to it", async () => {
  const { checks, fields, review, summary } = await open(true, {
    folder: { kind: "folderTitle", previousTitle: "Other", title: "Open" },
    first: { kind: "update", destination: { previous: [], incoming: ["Open"] } },
  });
  checks[0].click();
  checks[1].click();
  expect(summary.textContent).not.toContain("Additional parent folders");
  expect(summary.textContent).toContain("Pending choices (2)");
  fireEvent.change(fields[0], { target: { value: "incoming" } });
  fireEvent.change(fields[1], { target: { value: "local" } });
  summary.click();
  await waitFor(() => expect(review.querySelectorAll("li").length).toBe(2));
  const [parent, child] = review.querySelectorAll("li");
  expect(parent.querySelectorAll("button")).toHaveLength(2);
  expect(parent.textContent).toContain("Saved version · Open");
  expect(child.textContent).toContain("Local value · Bookmarks root");
});

it("leaves the sender's catalog outside the receive and restore checklist", async () => {
  const { view } = await open(false, {});
  view.getByRole("button", { name: "Cancel" }).click();
  await waitFor(() => expect(dialog.querySelector(".browser-bookmark-sync-tree")).toBeNull());
  await waitFor(() => expect(view.getByRole("button", { name: "Close" }).disabled).toBe(false));
  view.getByRole("button", { name: "Choose bookmarks to send" }).click();
  await waitFor(() => expect(dialog.querySelector(".browser-bookmark-sync-tree")).not.toBeNull());
  dialog.querySelector('.browser-bookmark-sync-tree input[type="checkbox"]').click();
  expect(dialog.querySelector(".browser-bookmark-selection-review")).toBeNull();
});
