import { expect, it } from "vitest";
import { fireEvent, within } from "@testing-library/dom";
import { createBookmarkSyncTree } from "./browser-bookmark-sync-tree.js";
import { getLocale, setLocale, t } from "../../i18n.js";

const folder = (id, parentId = null) => ({ id, title: "Folder " + id, parentId });
const link = (id, folderId = null) => ({ id, title: "Guide " + id, url: "https://docs.example/", folderId });
const tree = { folders: [folder("books")], bookmarks: [link("guide", "books"), link("second")] };

it("keeps the final read-only transfer consistent with the sender's choices", () => {
  const review = createBookmarkSyncTree({
    folders: [{ ...folder("a"), title: "Bookmarks" }],
    bookmarks: [{ ...link("b", "a"), title: "New folder" }],
  });
  const original = getLocale();
  document.body.append(review.element);
  try {
    setLocale("zh-CN");
    const view = within(review.element);
    expect(view.getByText(t("Bookmarks in this transfer"))).toBeTruthy();
    expect(view.getByText("Bookmarks")).toBeTruthy();
    expect(view.getByText("New folder")).toBeTruthy();
    expect(view.queryByRole("checkbox")).toBeNull();
  } finally {
    review.element.remove();
    setLocale(original);
  }
});

it.each(["send", "receive", "restore"])("preserves literal folder and bookmark names during %s review across locales", mode => {
  const review = createBookmarkSyncTree({
    folders: [{ ...folder("first"), title: "Open" }, { ...folder("second"), title: "打开" }],
    bookmarks: [{ ...link("left", "first"), title: "Close" }, { ...link("right", "second"), title: "关闭" }],
  }, {
    selectable: true, restoring: mode === "restore",
    linkChanges: mode === "send" ? {} : {
      left: { kind: "update", destination: { previous: ["打开"], incoming: ["Open"] } },
    },
  });
  const view = within(review.element);
  document.body.append(review.element);
  const check = view.getByRole("checkbox", { name: /Close/ });
  check.click();
  const choice = view.queryByRole("combobox");
  if (choice) expect(check.parentElement.querySelector("span").textContent).toBe(t("Update this bookmark") + " Close");
  if (choice) fireEvent.change(choice, { target: { value: "incoming" } });
  const expected = review.approval();
  const original = getLocale();
  try {
    for (const locale of ["zh-CN", "en", "zh-CN"]) {
      setLocale(locale);
      expect(view.getByRole("checkbox", { name: "Open" })).not.toBe(view.getByRole("checkbox", { name: "打开" }));
      expect(view.getByRole("checkbox", { name: /Close/ })).toBe(check);
      expect(view.getByRole("checkbox", { name: /关闭/ })).not.toBe(check);
      expect(review.approval()).toEqual(expected);
    }
  } finally {
    review.element.remove();
    setLocale(original);
  }
});

it.each([
  ["duplicate IDs across links", { folders: [], bookmarks: [link("same"), link("same")] }],
  ["a shared ID for a link and a folder", { folders: [folder("same")], bookmarks: [link("same")] }],
  ["a missing parent", { folders: [folder("guide", "gone")], bookmarks: [link("second")] }],
  ["a disconnected cycle", { folders: [folder("a", "b"), folder("b", "a")], bookmarks: [link("second")] }],
  ["a link used as a parent", { folders: [], bookmarks: [link("first"), link("child", "first")] }],
  ["a missing folder", { folders: [], bookmarks: [link("child", "gone"), link("second")] }],
  ["a broken sort position", { folders: [], bookmarks: [{ ...link("first"), position: -1 }, link("second")] }],
  ["a position outside the native range", { folders: [{ ...folder("large"), position: 2 ** 32 }], bookmarks: [] }],
  ["a nameless folder", { folders: [{ ...folder("empty"), title: " " }], bookmarks: [] }],
  ["an unidentified bookmark", { folders: [], bookmarks: [link("")] }],
])("rejects %s instead of presenting only part of a bookmark tree", (_, snapshot) => {
  expect(() => createBookmarkSyncTree(snapshot, { selectable: true })).toThrow("Browser sync preview is unavailable");
  expect(() => createBookmarkSyncTree(snapshot)).toThrow("Browser sync preview is unavailable");
});

it.each([
  ["unknown change", { kind: "reorder" }],
  ["restore hiding a move", { kind: "restore", destination: { previous: ["A"], incoming: [] } }],
  ["restore hiding a URL change", { kind: "restore", previousUrl: "https://old.example/", url: "https://docs.example/" }],
  ["restore hiding a title conflict", { kind: "restore", titleConflict: true }],
  ["partial title alongside a move", { kind: "update", previousTitle: "Earlier", destination: { previous: [], incoming: ["B"] } }],
  ["partial URL alongside a rename", { kind: "update", previousUrl: "https://old.example/", previousTitle: "Old", title: "Guide guide" }],
  ["invalid conflict flag", { kind: "update", titleConflict: 0, previousTitle: "Old", title: "Guide guide" }],
  ["missing conflict value", { kind: "update", titleConflict: true, previousTitle: "Earlier" }],
  ["missing previous URL", { kind: "update", urlConflict: true, url: "https://docs.example/" }],
  ["incomplete location", { kind: "update", destination: { previous: [] } }],
  ["incomplete path segment", { kind: "update", destination: { previous: [], incoming: [null] } }],
  ["link marked as a folder rename", { kind: "folderTitle", title: "Guide guide", previousTitle: "Old" }],
])("does not present an unreviewable change (%s)", (_, change) => {
  expect(() => createBookmarkSyncTree(tree, {
    selectable: true, linkChanges: { guide: change },
  })).toThrow("Browser sync preview is unavailable");
});

it.each([false, true])("checks each incoming field against the matching ID, including equal URLs (restoring=%s)", restoring => {
  const choice = { kind: "update", previousTitle: "Earlier", title: "Guide guide", titleConflict: true };
  const rename = { kind: "folderTitle", previousTitle: "Old folder", title: "Folder books" };
  const unavailable = restoring ? "This bookmark version is unavailable. Review another version." : "Browser sync preview is unavailable";
  const review = (linkChanges, selectionExclusions = []) => createBookmarkSyncTree(tree, {
    selectable: true, restoring, linkChanges, selectionExclusions,
  });
  expect(() => review({ second: choice })).toThrow(unavailable);
  expect(() => review({ books: { ...rename, title: "Other folder" } })).toThrow(unavailable);
  expect(() => review({ guide: choice }, [{ id: "guide", reason: "existingBookmark" }])).toThrow(unavailable);
  expect(() => review({ books: rename }, [{ id: "books", reason: "existingParent" }])).toThrow(unavailable);

  // The destination names are the recipient's, while the changed values come from the incoming tree.
  const update = { ...choice, previousUrl: "https://old.example/", url: "https://docs.example/",
    urlConflict: false, destination: { previous: [], incoming: ["Local folder"] } };
  const result = review({ guide: update }, [{ id: "books", reason: "existingParent" }]);
  const view = within(result.element);
  view.getByRole("checkbox", { name: /Guide guide/ }).click();
  expect(result.approval()).toBeNull();
  const [title, location] = view.getAllByRole("combobox");
  fireEvent.change(title, { target: { value: "incoming" } });
  fireEvent.change(location, { target: { value: "local" } });
  expect(result.approval()).toEqual({
    bookmarkIds: ["guide"], reviewedChanges: ["guide"],
    conflictChoices: { guide: { title: "incoming", destination: "local" } },
  });
});

it.each([false, true])("rejects an inconsistent incoming URL or title even without a conflict (conflict=%s)", conflict => {
  for (const change of [
    { previousUrl: "https://old.example/", url: "https://docs.example/other", urlConflict: conflict },
    { previousTitle: "Draft", title: "Guide second", titleConflict: conflict },
  ]) {
    expect(() => createBookmarkSyncTree(tree, { selectable: true, linkChanges: { guide: { kind: "update", ...change } } }))
      .toThrow("Browser sync preview is unavailable");
  }
});

it("requires a visible item for every reviewed change, including folder renames", () => {
  for (const linkChanges of [
    false, [],
    { absent: { kind: "restore" } },
    { books: { kind: "folderTitle", title: "Folder books" } },
    { books: { kind: "folderTitle", previousTitle: "Original", title: "Folder books", urlConflict: true } },
    { books: { kind: "folderTitle", title: "Folder books", previousTitle: "Original", destination: { previous: [], incoming: ["other"] } } },
    { books: { kind: "update", destination: { previous: [], incoming: ["other"] } } },
  ]) {
    expect(() => createBookmarkSyncTree(tree, { selectable: true, restoring: true, linkChanges }))
      .toThrow("This bookmark version is unavailable. Review another version.");
  }
});

it.each([
  [null], [{ reason: "existingParent" }], [{ id: "missing", reason: "incompatibleFolder" }],
])("does not ignore an unidentifiable exclusion (%j)", exclusion => {
  expect(() => createBookmarkSyncTree(tree, { selectable: true, selectionExclusions: [exclusion] }))
    .toThrow("Browser sync preview is unavailable");
});

it.each([
  [["资料 › 指南"], ["资料", "指南"], '"资料 › 指南"', "资料 › 指南"],
  [[t("Bookmarks root")], [], JSON.stringify(t("Bookmarks root")), t("Bookmarks root")],
  [['"目录"'], ["目录"], JSON.stringify('"目录"'), "目录"],
])("makes the locations %j and %j distinguishable to sighted and screen reader users", (previous, incoming, local, next) => {
  const review = createBookmarkSyncTree(tree, {
    selectable: true, restoring: true,
    linkChanges: { guide: { kind: "update", destination: { previous, incoming } } },
  });
  const view = within(review.element);
  const choice = view.getByRole("combobox");
  const lines = [...review.element.querySelectorAll(".browser-bookmark-conflict small")];
  expect(lines.map(line => line.textContent)).toEqual([
    t("Local value") + " · " + local, t("Saved version") + " · " + next,
  ]);
  expect(choice.getAttribute("aria-describedby")).toBe(lines.map(line => line.id).join(" "));
  expect(new Set(lines.map(line => line.id)).size).toBe(2);
  view.getByRole("checkbox", { name: /Guide guide/ }).click();
  expect(review.approval()).toBeNull();
  fireEvent.change(choice, { target: { value: "incoming" } });
  expect(review.approval().conflictChoices).toEqual({ guide: { destination: "incoming" } });
});

it("identifies same-name destination folders by saved order and warns if the host only supplies identical paths", () => {
  const snapshot = {
    folders: [{ ...folder("next"), title: "同名", position: 2 }, { ...folder("first"), title: "同名", position: 0 }],
    bookmarks: [link("guide", "next")],
  };
  const review = createBookmarkSyncTree(snapshot, {
    selectable: true,
    linkChanges: { guide: { kind: "update", destination: { previous: ["同名"], incoming: ["同名"] } } },
  });
  const view = within(review.element);
  const warning = view.getByText(t("The paths have identical folder names. Check the destination in the tree before choosing."));
  const choice = view.getByRole("combobox");
  expect(choice.getAttribute("aria-describedby").split(" ")).toContain(warning.id);
  expect(view.getByRole("checkbox", { name: "同名 [1]" }).closest("li").contains(choice)).toBe(false);
  expect(view.getByRole("checkbox", { name: "同名 [2]" }).closest("li").contains(choice)).toBe(true);
  view.getByRole("checkbox", { name: /Guide guide/ }).click();
  expect(review.approval()).toBeNull();
  fireEvent.change(choice, { target: { value: "local" } });
  expect(review.approval().conflictChoices).toEqual({ guide: { destination: "local" } });
});

it("keeps equal URLs distinct and sorts each folder independently without renumbering the reviewed data", () => {
  const snapshot = {
    folders: [
      { ...folder("empty", "library"), position: 1 },
      folder("library"),
    ],
    bookmarks: [
      { ...link("last", "library"), position: 200 },
      { ...link("root"), position: 2 },
      { ...link("first", "library"), position: 0 },
    ],
  };
  const before = structuredClone(snapshot);
  const review = createBookmarkSyncTree(snapshot, {
    selectable: true,
    selectionExclusions: [{ id: "library", reason: "existingParent" }],
    linkChanges: { first: { kind: "update", destination: { previous: [], incoming: ["Folder library"] } } },
  });
  const screen = within(review.element);
  const rows = screen.getAllByRole("checkbox");
  expect(rows.map(row => row.parentNode.querySelector("span").lastChild.textContent)).toEqual([
    "Folder library", "Guide first", "Folder empty", "Guide last", "Guide root",
  ]);
  expect(rows[0].disabled).toBe(true);
  rows[3].click();
  rows[1].click();
  expect(review.approval()).toBeNull();
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "incoming" } });
  expect(review.approval()).toEqual({
    bookmarkIds: ["first", "last"], reviewedChanges: ["first"],
    conflictChoices: { first: { destination: "incoming" } },
  });
  expect(snapshot).toEqual(before);
});
