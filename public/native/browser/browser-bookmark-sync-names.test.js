import { afterEach, beforeEach, expect, it } from "vitest";
import { fireEvent, within } from "@testing-library/dom";
import { getLocale, setLocale, t } from "../../i18n.js";
import { showBrowserProfileSync } from "./browser-profile-sync.js";
import { createBookmarkSyncTree } from "./browser-bookmark-sync-tree.js";

const locale = getLocale();
beforeEach(() => setLocale("en"));
afterEach(() => {
  document.body.replaceChildren();
  setLocale(locale);
});

const address = "https://docs.example/guide";
const link = (id, folderId, position, title = "Reading guide") => ({ id, folderId, position, title, url: address });
const tree = {
  folders: [
    { id: "right", parentId: null, title: "Archive", position: 3 },
    { id: "left", parentId: null, title: "Archive", position: 1 },
    { id: "nested", parentId: "right", title: "计划 / Open [1]", position: 0 },
  ],
  bookmarks: [
    link("later", "left", 90), link("first", "left", 3), link("literal", "left", 4, "Reading guide [1]"),
    link("other", "nested", 1), link("root", null, 0),
  ],
};

it.each([false, true])("keeps conflicts attached to the right repeated title after a language change (restore %s)", restoring => {
  const original = structuredClone(tree);
  const change = { kind: "update", url: address, previousUrl: "https://docs.example/old", urlConflict: true };
  const review = createBookmarkSyncTree(tree, {
    selectable: true, restoring, linkChanges: { first: change, later: change, other: change, root: change },
  });
  const view = within(review.element);
  document.body.append(review.element);
  const labels = ["Bookmarks root", "Archive [1] · 1/2", "Archive [1] · 2/2", 'Archive [2] / "计划 / Open [1]"'];
  const choices = view.getAllByRole("combobox");
  expect(choices.map(choice => choice.getAttribute("aria-label"))).toEqual(
    labels.map(name => `Reading guide · ${name} · URL`),
  );
  for (const [index, name] of labels.entries()) {
    const check = view.getByRole("checkbox", { name: `Update this bookmark Reading guide ${name}` });
    expect(check.closest("li").contains(choices[index])).toBe(true);
  }
  const later = view.getByRole("checkbox", { name: /Archive \[1\] · 2\/2/ });
  later.click();
  view.getByRole("checkbox", { name: /Bookmarks root/ }).click();
  expect(review.approval()).toBeNull();
  view.getByRole("button", { name: /Review unresolved fields/ }).click();
  expect(document.activeElement).toBe(choices[0]);
  fireEvent.change(choices[0], { target: { value: "local" } });
  view.getByRole("button", { name: /Review unresolved fields/ }).click();
  expect(document.activeElement).toBe(choices[2]);
  for (const next of ["zh-CN", "en", "zh-CN"]) {
    setLocale(next);
    review.refreshLanguage();
    expect(choices[0].getAttribute("aria-label")).toBe(`Reading guide · ${t("Bookmarks root")} · ${t("URL")}`);
    expect(choices[0].value).toBe("local");
    expect(document.activeElement).toBe(choices[2]);
    expect(later.checked).toBe(true);
    expect(view.getByText("Reading guide [1]").textContent).toBe("Reading guide [1]");
  }
  fireEvent.change(choices[2], { target: { value: "incoming" } });
  expect(review.approval()).toEqual({
    bookmarkIds: ["root", "later"], reviewedChanges: ["root", "later"],
    conflictChoices: { root: { url: "local" }, later: { url: "incoming" } },
  });
  later.click();
  expect(choices[2].value).toBe("");
  expect(review.approval().conflictChoices).toEqual({ root: { url: "local" } });
  expect(tree).toEqual(original);
});

it("carries the original folder and sibling numbers into the sender's subset without changing transfer data", () => {
  const catalog = createBookmarkSyncTree(tree, { selectable: true });
  const selected = within(catalog.element).getByRole("checkbox", { name: /Archive \[1\] · 2\/2/ });
  selected.click();
  expect(catalog.selection()).toEqual(["later"]);
  const subset = { folders: [tree.folders[1]], bookmarks: [tree.bookmarks[0]] };
  const preview = createBookmarkSyncTree(subset, { catalogLabels: catalog.labels });
  const view = within(preview.element);
  expect(view.queryByRole("checkbox")).toBeNull();
  expect(view.getByText("Archive [1]")).toBeTruthy();
  expect(view.getByText("Archive [1] · 2/2")).toBeTruthy();
  expect(view.getByText("Reading guide")).toBeTruthy();
  expect(preview.transferRows()).toEqual(catalog.transferRows(catalog.selection()));
  expect(preview.transferRows()).toEqual([["left", null, true, "Archive", null], ["later", "left", false, "Reading guide", address]]);
});

it("counts all same-title siblings in displayed order, including excluded rows, without labeling unrelated entries", () => {
  const review = createBookmarkSyncTree({
    folders: [],
    bookmarks: [link("skip", null, 2, "Open"), link("pick", null, 2, "Open"), link("one", null, 4, "Open [1]")],
  }, { selectable: true, selectionExclusions: [{ id: "skip", reason: "existingBookmark" }] });
  const view = within(review.element);
  expect(view.getByRole("checkbox", { name: /Open Bookmarks root · 1\/2/ }).disabled).toBe(true);
  view.getByRole("checkbox", { name: /Open Bookmarks root · 2\/2/ }).click();
  expect(view.getByRole("checkbox", { name: `Open [1] ${address}` })).toBeTruthy();
  expect(review.approval()).toEqual({ bookmarkIds: ["pick"] });
});

it("disambiguates equally rendered titles without normalizing saved data", () => {
  const titles = ["Cafe\u0301  menu", "Café menu", "Café menu [1]"];
  const bookmarks = titles.map((title, index) => link(String(index), null, index, title));
  const review = createBookmarkSyncTree({ folders: [], bookmarks });
  const locations = review.element.querySelectorAll("small");
  expect([...locations].map(el => el.textContent)).toEqual(["Bookmarks root · 1/2", "Bookmarks root · 2/2"]);
  expect(review.transferRows().map(row => row[3])).toEqual(titles);
});

it("uses the original catalog numbering when the host returns only the selected sibling", async () => {
  const requests = [];
  const request = async message => {
    requests.push(message);
    if (message.kind === "state") return { deviceFingerprint: "Here", peerFingerprint: "There", bookmarkReady: true, card: "Test" };
    if (message.kind === "bookmarkCatalog") return { revision: 9, tree };
    if (message.kind === "previewBookmarkSend") return {
      profileId: "test", reviewId: "preview", peerFingerprint: "There", peerProfileId: "other",
      preview: { kind: "sendBookmarks", tree: { folders: [tree.folders[1]], bookmarks: [tree.bookmarks[0]] } },
    };
  };
  const prototype = HTMLDialogElement.prototype;
  const original = Object.getOwnPropertyDescriptor(prototype, "showModal");
  Object.defineProperty(prototype, "showModal", { configurable: true, value() { this.open = true; } });
  let dialog;
  try {
    dialog = showBrowserProfileSync({
      request, profiles: { profiles: [], defaultProfileId: "test", currentProfileId: "test" }, onClose: () => {},
    });
    const ui = within(dialog);
    (await ui.findByRole("button", { name: "Choose bookmarks to send" })).click();
    (await ui.findByRole("checkbox", { name: /Archive \[1\] · 2\/2/ })).click();
    ui.getByRole("button", { name: "Review bookmarks to send" }).click();
    const preview = within(await ui.findByRole("group", { name: "Bookmarks in this transfer" }));
    expect(requests.at(-1)).toEqual({ kind: "previewBookmarkSend", profileId: "test", expectedRevision: 9, bookmarkIds: ["later"] });
    setLocale("zh-CN");
    expect(preview.getByText("Archive [1] · 2/2")).toBeTruthy();
    expect(preview.queryByText("Archive [2]")).toBeNull();
    expect(preview.queryByRole("checkbox")).toBeNull();
  } finally {
    if (original) Object.defineProperty(prototype, "showModal", original);
    else delete prototype.showModal;
    dialog?.dispatchEvent(new Event("close"));
  }
});
