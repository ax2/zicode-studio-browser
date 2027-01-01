import { afterEach, beforeEach, expect, it } from "vitest";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { getLocale, setLocale, t } from "../../i18n.js";
import { showBrowserProfileSync } from "./browser-profile-sync.js";

const locale = getLocale();
const prototype = HTMLDialogElement.prototype;
const original = Object.getOwnPropertyDescriptor(prototype, "showModal");
let dialog;
beforeEach(() => {
  setLocale("en");
  Object.defineProperty(prototype, "showModal", { configurable: true, value() { this.open = true; } });
});
afterEach(() => {
  dialog?.dispatchEvent(new Event("close"));
  if (original) Object.defineProperty(prototype, "showModal", original);
  else delete prototype.showModal;
  setLocale(locale);
});

const link = (id, title, folderId, position) => ({ id, title, folderId, position, url: "https://docs.example/%E8%B5%84%E6%96%99" });
const tree = {
  folders: [
    { id: "lib", title: "阅读", position: 0, parentId: null },
    { id: "sub", title: "Archive", position: 0, parentId: "lib" },
    { id: "empty", title: "Empty", position: 1, parentId: null },
  ],
  bookmarks: [link("second", "Beta", "sub", 9), link("first", "Alpha", "sub", 1), link("root", "首页", null, 2)],
};
const searchLabel = "Search titles, addresses or folders";
const setQuery = (field, value) => fireEvent.input(field, { target: { value } });

async function open({ catalog = tree, preview } = {}) {
  const calls = [];
  const request = async message => {
    calls.push(message);
    if (message.kind === "state") return { deviceFingerprint: "A", peerFingerprint: "B", card: "Test", bookmarkReady: true };
    if (message.kind === "bookmarkCatalog") return { revision: 10, tree: catalog };
    if (message.kind === "previewBookmarkSend") return preview?.(message);
  };
  dialog = showBrowserProfileSync({
    profiles: { profiles: [], currentProfileId: "example", defaultProfileId: "example" },
    request, onClose: () => {},
  });
  const ui = within(dialog);
  const choose = await ui.findByRole("button", { name: "Choose bookmarks to send" });
  choose.click();
  const send = await ui.findByRole("button", { name: "Review bookmarks to send" });
  return { ui, choose, send, calls };
}

it("searches raw and readable addresses, ancestor paths and empty folders within the local catalog", async () => {
  const { ui, calls, send } = await open();
  const search = ui.getByRole("searchbox", { name: searchLabel });
  expect(document.activeElement).toBe(search);
  for (const text of ["资料", "%e8%b5%84", "DOCS.example"]) {
    setQuery(search, text);
    expect(ui.getByText("Matching entries · 3")).toBeTruthy();
    expect(ui.getByRole("checkbox", { name: /首页/ })).toBeTruthy();
    expect(ui.queryByRole("checkbox", { name: "Empty" })).toBeNull();
  }
  const decoded = ui.getAllByText("https://docs.example/资料");
  expect(decoded).toHaveLength(3);
  expect(decoded[0].title).toBe(tree.bookmarks[0].url);
  setQuery(search, " 阅读 / archive ");
  expect(ui.getByRole("checkbox", { name: "阅读" })).toBeTruthy();
  const beta = ui.getByRole("checkbox", { name: /Beta/ });
  fireEvent.keyDown(search, { key: "ArrowDown" });
  expect(document.activeElement).toBe(ui.getByRole("checkbox", { name: "Archive" }));
  fireEvent.keyDown(document.activeElement, { key: "End" });
  expect(document.activeElement).toBe(beta);
  fireEvent.keyDown(beta, { key: "Home" });
  expect(document.activeElement).toBe(ui.getByRole("checkbox", { name: "阅读" }));
  expect(ui.queryByRole("checkbox", { name: /首页/ })).toBeNull();
  setQuery(search, "empty");
  ui.getByRole("checkbox", { name: "Empty" }).click();
  setQuery(search, "nothing-here");
  expect(ui.getByText("No bookmarks in this view")).toBeTruthy();
  expect(send.disabled).toBe(false);
  expect(ui.getByRole("button", { name: "Review selected (1)" })).toBeTruthy();
  expect(fireEvent.keyDown(search, { key: "Escape", isComposing: true })).toBe(true);
  expect(search.value).toBe("nothing-here");
  expect(fireEvent.keyDown(search, { key: "Escape" })).toBe(false);
  expect(search.value).toBe("");
  expect(ui.getByRole("checkbox", { name: "Empty" }).checked).toBe(true);
  expect(calls.map(call => call.kind)).toEqual(["state", "bookmarkCatalog"]);
});

it("reviews explicit checks with implicit ancestors and restores the search after removing entries", async () => {
  const { ui, send, calls } = await open();
  const search = ui.getByRole("searchbox");
  const first = ui.getByRole("checkbox", { name: /Alpha/ });
  const second = ui.getByRole("checkbox", { name: /Beta/ });
  setQuery(search, "beta");
  fireEvent.keyDown(search, { key: "Enter" });
  expect(document.activeElement).toBe(second);
  second.click();
  setQuery(search, "alpha");
  first.click();
  const count = () => document.getElementById(send.getAttribute("aria-describedby")).textContent;
  expect(count()).toContain("4 / 128");
  ui.getByRole("button", { name: "Review selected (2)" }).click();
  expect(document.activeElement).toBe(first);
  expect(ui.getAllByText("Included parent folder")).toHaveLength(2);
  expect(ui.queryByRole("checkbox", { name: /首页/ })).toBeNull();
  setLocale("zh-CN");
  expect(document.activeElement).toBe(first);
  expect(ui.getByRole("button", { name: t("Back to results") })).toBeTruthy();
  first.click();
  expect(document.activeElement).toBe(second);
  expect(count()).toContain("3 / 128");
  fireEvent.keyDown(second, { key: "Escape" });
  expect(document.activeElement).toBe(search);
  expect(search.value).toBe("alpha");
  expect(ui.getByRole("searchbox", { name: t(searchLabel) })).toBe(search);
  expect(first.checked).toBe(false);
  setLocale("en");
  ui.getByRole("button", { name: "Review selected (1)" }).click();
  second.click();
  expect(document.activeElement).toBe(search);
  expect(search.value).toBe("alpha");
  expect(send.disabled).toBe(true);
  expect(ui.getByRole("button", { name: "Review selected (0)" }).disabled).toBe(true);
  expect(calls).toHaveLength(2);
});

it("keeps checked IDs and the query after a recoverable failure, then sends only explicit choices in tree order", async () => {
  let retries = 0;
  const { ui, calls, send } = await open({ preview() {
    if (!retries++) throw Error("Local preview unavailable");
    return {
      profileId: "example", reviewId: "demo", peerFingerprint: "B", peerProfileId: "other",
      preview: { kind: "sendBookmarks", tree: { folders: tree.folders.slice(0, 2), bookmarks: tree.bookmarks.slice(0, 2) } },
    };
  } });
  const search = ui.getByRole("searchbox");
  setQuery(search, "beta");
  ui.getByRole("checkbox", { name: /Beta/ }).click();
  setQuery(search, "alpha");
  ui.getByRole("checkbox", { name: /Alpha/ }).click();
  send.click();
  await ui.findByText("Local preview unavailable");
  expect(search.value).toBe("alpha");
  expect(document.activeElement).toBe(send);
  expect(ui.getByRole("button", { name: "Review selected (2)" })).toBeTruthy();
  send.click();
  expect((await ui.findByRole("button", { name: "Approve bookmark transfer" })).disabled).toBe(true);
  expect(ui.queryByRole("searchbox")).toBeNull();
  const expected = { kind: "previewBookmarkSend", profileId: "example", expectedRevision: 10, bookmarkIds: ["first", "second"] };
  expect(calls.slice(2)).toEqual([expected, expected]);
});

it("counts every selected record across filters and still rejects more than 128 entries including shared folders", async () => {
  const bookmarks = Array.from({ length: 127 }, (_, index) => link(String(index), "Guide", "sub", index));
  const { ui, send, calls } = await open({ catalog: { folders: tree.folders, bookmarks } });
  const search = ui.getByRole("searchbox");
  const entries = ui.getAllByRole("checkbox", { name: /Guide/ });
  for (const input of entries) input.click();
  setQuery(search, "Empty");
  expect(send.disabled).toBe(true);
  expect(ui.getByText("Choose fewer bookmarks for this transfer")).toBeTruthy();
  send.click();
  expect(calls).toHaveLength(2);
  ui.getByRole("button", { name: "Review selected (127)" }).click();
  entries.at(-1).click();
  expect(document.getElementById(send.getAttribute("aria-describedby")).textContent).toContain("128 / 128");
  expect(send.disabled).toBe(false);
});

it("does not resurface filtered selections after a stale catalog rejection", async () => {
  const { ui, send, choose } = await open({ preview() { throw Error("Browser sync changed; review the operation again"); } });
  setQuery(ui.getByRole("searchbox"), "beta");
  ui.getByRole("checkbox", { name: /Beta/ }).click();
  send.click();
  await ui.findByText("Bookmarks changed. Open the bookmark chooser again.");
  expect(document.activeElement).toBe(choose);
  expect(ui.queryByRole("searchbox")).toBeNull();
  choose.click();
  expect((await ui.findByRole("searchbox")).value).toBe("");
  await waitFor(() => expect(ui.getByRole("button", { name: "Review selected (0)" }).disabled).toBe(true));
});

it("preserves a selected child when its explicitly checked parent becomes implicit", async () => {
  const { ui, send, choose, calls } = await open();
  const parent = ui.getByRole("checkbox", { name: "Archive" });
  const child = ui.getByRole("checkbox", { name: /Beta/ });
  parent.click();
  child.click();
  ui.getByRole("button", { name: "Review selected (2)" }).click();
  expect(document.activeElement).toBe(parent);
  parent.click();
  expect(document.activeElement).toBe(child);
  expect(parent.disabled).toBe(true);
  expect(ui.getByText("Checked entries · 1")).toBeTruthy();
  expect(ui.getAllByText("Included parent folder")).toHaveLength(2);
  expect(document.getElementById(send.getAttribute("aria-describedby")).textContent).toContain("3 / 128");
  ui.getByRole("button", { name: "Back to results" }).click();
  expect(parent.disabled).toBe(false);
  expect(parent.checked).toBe(false);
  expect(child.checked).toBe(true);
  ui.getByRole("button", { name: "Cancel" }).click();
  await waitFor(() => expect(document.activeElement).toBe(choose));
  expect(ui.queryByRole("searchbox")).toBeNull();
  expect(calls.map(call => call.kind)).toEqual(["state", "bookmarkCatalog"]);
});

it("leaves an empty sender catalog cancellable without offering a misleading search", async () => {
  const { ui, send, choose } = await open({ catalog: { bookmarks: [], folders: [] } });
  expect(ui.queryByRole("searchbox")).toBeNull();
  expect(send.disabled).toBe(true);
  const cancel = ui.getByRole("button", { name: "Cancel" });
  expect(document.activeElement).toBe(cancel);
  cancel.click();
  await waitFor(() => expect(document.activeElement).toBe(choose));
});
