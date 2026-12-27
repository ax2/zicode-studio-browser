import { fireEvent, waitFor, within } from "@testing-library/dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getLocale, setLocale } from "../../i18n.js";
import { showSessionTransfer } from "./browser-session-transfer.js";

const initial = getLocale();
const showModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "showModal");
beforeEach(() => {
  setLocale("en");
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
});
afterEach(() => {
  document.body.replaceChildren();
  if (showModal) Object.defineProperty(HTMLDialogElement.prototype, "showModal", showModal);
  else delete HTMLDialogElement.prototype.showModal;
  setLocale(initial);
});

const guide = "https://docs.example/%E8%AE%BE%E8%AE%A1/%E6%8C%87%E5%8D%97";
const page = (id, group, name = "Notes", url = guide) => ({
  id, title: "Reference", url, group: { id: group, name },
});
const fixture = [
  page("first", "a", "Notes", `${guide}?hidden-query#first-part`),
  { id: "local", title: "Local window", url: "about:blank" },
  page("other", "b", "Notes", "https://docs.example/manual"),
  page("last", "c", "Design", `${guide}?redacted#last-part`),
];
function open(tabs = fixture, request = vi.fn(async () => ({ saved: 1 }))) {
  const dialog = showSessionTransfer({
    state: { profileId: "sandbox", session: { revision: 4, tabs } },
    request, restored: vi.fn(), onClose: vi.fn(),
  });
  const screen = within(dialog);
  const search = screen.getByRole("searchbox");
  const filter = value => fireEvent.input(search, { target: { value } });
  const button = name => screen.getByRole("button", { name });
  const rows = () => screen.queryAllByRole("checkbox");
  return { dialog, screen, search, filter, rows, button, request };
}

it("matches only exportable details across groups, titles, encoded paths and partial searches", () => {
  const fallback = page("web", "d", "Site", "https://docs.example/page?omitted#tail");
  fallback.title = fallback.url;
  const { filter, rows, button, dialog } = open([...fixture, fallback]);
  expect(rows()).toHaveLength(4);
  expect(dialog.outerHTML).not.toMatch(/hidden-query|first-part|redacted|local window|omitted|#tail/i);
  for (const term of ["hidden-query", "first-part", "redacted", "local window", "omitted", "#tail"]) {
    filter(term);
    expect(rows()).toHaveLength(0);
    expect(button("Select all results").disabled).toBe(true);
    expect(dialog.textContent).toContain("No matching tabs");
  }
  filter("REFerence 设计 NOTES");
  expect(rows()).toHaveLength(1);
  expect(rows()[0].parentElement.textContent).toContain("1 · Notes (1/2)");
  filter("%e6%8c%87");
  expect(rows()).toHaveLength(2);
  filter("Manual");
  expect(rows()[0].parentElement.textContent).toContain("3 · Notes (2/2)");
  filter("  ");
  expect(rows()).toHaveLength(4);
  expect(button("Save selected tabs").disabled).toBe(true);
});

it("keeps hidden checks, reviews duplicates separately and exports only the selected IDs in window order", async () => {
  const { filter, rows, button, request, search } = open();
  filter("design");
  fireEvent.click(button("Select all results"));
  filter("notes");
  fireEvent.click(button("Select all results"));
  fireEvent.click(button("Deselect results"));
  filter("指南");
  expect(rows().map(input => input.checked)).toEqual([false, true]);
  fireEvent.click(rows()[0]);
  filter("not found");
  fireEvent.click(button("Show selected tabs"));
  expect(rows()).toHaveLength(2);
  expect(rows()[1].parentElement.textContent).toContain("4 · Design");
  rows()[0].focus();
  fireEvent.click(rows()[0]);
  expect(rows()).toHaveLength(1);
  expect(document.activeElement).toBe(rows()[0]);
  fireEvent.click(button("Return to search"));
  expect(search.value).toBe("not found");
  expect(rows()).toHaveLength(0);
  expect(request).not.toHaveBeenCalled();
  filter("manual");
  fireEvent.click(rows()[0]);
  fireEvent.click(button("Save selected tabs"));
  await waitFor(() => expect(request).toHaveBeenCalledWith({
    kind: "export", profile: "sandbox", revision: 4, ids: ["other", "last"],
  }));
});

it("keeps window ordinals without offering an ineligible group or exporting its tab", async () => {
  const { dialog, button, filter, rows, request } = open([page("blank", "a", "Notes", "about:blank"), page("web", "b")]);
  expect(dialog.textContent).not.toContain("Notes (1/2)");
  expect(dialog.outerHTML).not.toContain("about:blank");
  filter("Notes (2/2)");
  expect(rows()).toHaveLength(1);
  filter("");
  fireEvent.click(button("Notes (2/2)"));
  fireEvent.click(button("Save selected tabs"));
  await waitFor(() => expect(request).toHaveBeenCalledExactlyOnceWith({
    kind: "export", profile: "sandbox", revision: 4, ids: ["web"],
  }));
});

it("keeps group selection bounded for 256 tabs and 64 groups, including name collisions", () => {
  const tabs = Array.from({ length: 256 }, (_, i) => page(String(i), String(i >> 2)));
  const { dialog, screen, button, filter } = open(tabs);
  const groups = screen.getByRole("combobox", { name: "Select only this group" });
  expect(groups.options).toHaveLength(65);
  expect(groups.options[64].textContent).toBe("(64/64) Notes");
  expect(dialog.querySelectorAll("button").length).toBeLessThan(10);
  for (const index of [1, 2, 64]) {
    fireEvent.change(groups, { target: { value: groups.options[index].value } });
    expect(groups.selectedIndex).toBe(index);
    expect(dialog.querySelectorAll("input:checked")).toHaveLength(4);
  }
  expect([...dialog.querySelectorAll("input:checked")].map(input => input.parentElement.textContent.split(" · ")[0]))
    .toEqual(["253", "254", "255", "256"]);
  filter("Notes (64/64)");
  expect(dialog.querySelectorAll("label:not([hidden]) input")).toHaveLength(4);
  filter("");
  expect(groups.selectedIndex).toBe(64);
  fireEvent.click(dialog.querySelector("input:checked"));
  expect(groups.selectedIndex).toBe(0);
  fireEvent.change(groups, { target: { value: groups.options[3].value } });
  fireEvent.click(button("Select this window"));
  expect(groups.selectedIndex).toBe(0);
  expect(dialog.querySelectorAll("input:checked")).toHaveLength(256);
  fireEvent.click(button("Clear selection"));
  expect(dialog.querySelectorAll("input:checked")).toHaveLength(0);
  expect(button("Save selected tabs").disabled).toBe(true);
});

it("handles keyboard review and an empty selection without starting a save", () => {
  const { search, filter, rows, button, request } = open();
  filter("design");
  search.focus();
  fireEvent.keyDown(search, { key: "Enter", isComposing: true });
  expect(document.activeElement).toBe(search);
  fireEvent.keyDown(search, { key: "ArrowDown" });
  expect(document.activeElement).toBe(rows()[0]);
  fireEvent.click(rows()[0]);
  fireEvent.click(button("Show selected tabs"));
  rows()[0].focus();
  fireEvent.click(rows()[0]);
  expect(document.activeElement).toBe(search);
  expect(search.value).toBe("design");
  expect(button("Save selected tabs").disabled).toBe(true);
  fireEvent.keyDown(search, { key: "Escape" });
  expect(rows()).toHaveLength(3);
  expect(request).not.toHaveBeenCalled();
});

it("restores the search and selected IDs after discarding a file preview", async () => {
  setLocale("zh-CN");
  const request = vi.fn().mockResolvedValueOnce({ reviewId: "temp", tabs: [], skipped: 1 })
    .mockResolvedValueOnce(null).mockResolvedValueOnce(null);
  const { filter, rows, button, search, screen } = open(fixture, request);
  filter("Notes 指南");
  fireEvent.click(rows()[0]);
  const review = button("选择并预览会话文件");
  fireEvent.click(review);
  await screen.findByText("可添加 · 0");
  expect(screen.queryByRole("searchbox")).toBeNull();
  fireEvent.click(review);
  await waitFor(() => expect(request).toHaveBeenCalledTimes(3));
  await waitFor(() => expect(screen.getByRole("searchbox")).toBe(search));
  expect(document.activeElement).toBe(review);
  expect(search.value).toBe("Notes 指南");
  expect(rows()).toHaveLength(1);
  expect(rows()[0].checked).toBe(true);
  expect(request.mock.calls.map(([change]) => change.kind)).toEqual(["preview", "cancel", "preview"]);
});
