import { fireEvent, waitFor, within } from "@testing-library/dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale, translateDocument } from "../../i18n.js";
import { showSessionTransfer } from "./browser-session-transfer.js";

beforeEach(() => {
  setLocale("en");
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
});
afterEach(() => document.body.replaceChildren());
const state = {
  profileId: "profile-a",
  session: {
    revision: 3,
    tabs: [
      { id: "1", url: "https://example.test/a", group: { id: "g", name: "Selected group" } },
      { id: "2", url: "https://example.test/b", group: { id: "g", name: "Selected group" } },
      { id: "3", url: "https://example.test/c" },
    ],
  },
};

it("distinguishes equal titles without revealing parameters or unsupported pages", async () => {
  const tabs = [
    { id: "a", title: "Docs", url: "https://docs.example/guide?term=alpha#one" },
    { id: "b", title: "Docs", url: "https://docs.example/manual?term=beta#two" },
    { id: "c", url: "https://sample@docs.example/private" },
    { id: "d", url: "about:blank" },
    { id: "e", url: "https://studio-local-pdf.invalid/local" },
    { id: "f", url: "https://docs.example/search?q=word", title: "https://docs.example/search?q=word" },
  ];
  const request = vi.fn(async () => ({ saved: 1 }));
  const dialog = showSessionTransfer({
    state: { ...state, session: { revision: 3, tabs } }, request, restored: vi.fn(), onClose: vi.fn(),
  });
  const screen = within(dialog);
  expect(screen.getAllByRole("checkbox")).toHaveLength(3);
  expect(dialog.outerHTML).not.toMatch(/term=|#one|#two|q=word|sample@|private|studio-local-pdf|about:blank/);
  const choice = screen.getByRole("checkbox", { name: /Docs.*docs.example\/manual/ });
  const save = screen.getByText("Save selected tabs");
  expect(save.disabled).toBe(true);
  expect(screen.getByText(/Selected tabs.*0 \/ 3/)).toBeTruthy();
  fireEvent.click(screen.getByText("Select this window"));
  expect(screen.getByText(/Selected tabs.*3 \/ 3/)).toBeTruthy();
  fireEvent.click(screen.getByText("Clear selection"));
  expect(save.disabled).toBe(true);
  expect(request).not.toHaveBeenCalled();
  fireEvent.click(choice);
  expect(screen.getByText(/Selected tabs.*1 \/ 3/)).toBeTruthy();
  fireEvent.click(save);
  await waitFor(() => expect(request).toHaveBeenCalledWith({
    kind: "export", profile: "profile-a", revision: 3, ids: ["b"],
  }));
});

it("shows readable session paths without changing the selected ID, preview address or saved URL", async () => {
  const path = "https://docs.example/%E8%AE%BE%E8%AE%A1/%E6%8C%87%E5%8D%97%2F%3F%23%FF%E2%80%AE";
  const readable = "https://docs.example/设计/指南%2F%3F%23%FF%E2%80%AE";
  const imported = [{ id: "new", url: path }];
  const request = vi.fn(async command => {
    if (command.kind === "export") return { saved: 1 };
    if (command.kind === "preview") return { profile: "Sandbox", reviewId: "path", tabs: imported };
    return { revision: 4 };
  });
  const restored = vi.fn();
  const tabs = [{ id: "first", title: "<example>", url: `${path}?omitted#discard` }];
  const dialog = showSessionTransfer({
    state: { ...state, session: { revision: 3, tabs } }, request, restored, onClose: vi.fn(),
  });
  const screen = within(dialog);
  expect(dialog.querySelector("example")).toBeNull();
  expect(dialog.outerHTML).not.toMatch(/omitted|discard/);
  const address = screen.getByText(readable);
  expect(address.dir).toBe("ltr");
  expect(address.title).toBe(path);
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByText("Save selected tabs"));
  await screen.findByText(/Tabs saved/);
  expect(request).toHaveBeenCalledWith({ kind: "export", profile: "profile-a", revision: 3, ids: ["first"] });
  fireEvent.click(screen.getByText("Review session file"));
  await screen.findByText("Tabs to add · 1");
  expect(within(dialog.querySelector("ol")).getByText(readable).title).toBe(path);
  fireEvent.click(screen.getByText("Add tabs to this profile"));
  await waitFor(() => expect(restored).toHaveBeenCalledWith({ revision: 4 }, [{ id: "new", url: path }]));
});

it("keeps file preview available in a window with no exportable web pages", () => {
  const request = vi.fn();
  const dialog = showSessionTransfer({
    state: { ...state, session: { revision: 0, tabs: [{ url: "about:blank" }] } },
    request, restored: vi.fn(), onClose: vi.fn(),
  });
  const screen = within(dialog);
  expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
  expect(screen.getByText("Save selected tabs").disabled).toBe(true);
  expect(screen.getByText("Select this window").disabled).toBe(true);
  expect(screen.getByText("Review session file").disabled).toBe(false);
  expect(request).not.toHaveBeenCalled();
});

it("reviews the same group names on import and export without translating file contents", async () => {
  setLocale("zh-CN");
  const tabs = ["Open", "打开"].map((name, index) => ({
    id: String(index), url: "https://docs.example/guide", group: { id: String(index), name },
  }));
  const request = vi.fn(async () => ({ profile: "Sandbox", tabs, reviewId: "review" }));
  const dialog = showSessionTransfer({
    state: { ...state, session: { revision: 3, tabs } }, request, restored: vi.fn(), onClose: vi.fn(),
  });
  const screen = within(dialog);
  translateDocument(dialog);
  expect(screen.getByRole("button", { name: "Open" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "打开" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "选择并预览会话文件" }));
  await waitFor(() => expect(dialog.querySelectorAll("ol li")).toHaveLength(2));
  translateDocument(dialog);
  expect(Array.from(dialog.querySelectorAll("ol li bdi:first-child"), el => el.textContent)).toEqual(["Open", "打开"]);
  expect(request).toHaveBeenCalledTimes(1);
});

it("distinguishes repeated group names in previews, rows and group selection", async () => {
  const tabs = ["first", "second", "second"].map((id, n) => ({
    id: String(n), url: `https://docs.example/${n}`, group: { id, name: "Notes" },
  }));
  const request = vi.fn(async input => input.kind === "preview" ? { profile: "Sandbox", tabs, reviewId: "id" } : null);
  const dialog = showSessionTransfer({
    state: { ...state, session: { revision: 3, tabs } }, request, restored: vi.fn(), onClose: vi.fn(),
  });
  const screen = within(dialog);
  fireEvent.click(screen.getByRole("button", { name: "Notes (2/2)" }));
  expect(screen.getAllByRole("checkbox", { checked: true }).map(el => el.parentNode.textContent))
    .toEqual([expect.stringContaining("Notes (2/2)"), expect.stringContaining("Notes (2/2)")]);
  fireEvent.click(screen.getByText("Review session file"));
  await screen.findByText("Tabs to add · 3");
  expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
  expect(screen.getAllByText("Notes (1/2)")).toHaveLength(1);
  expect(screen.getAllByText("Notes (2/2)")).toHaveLength(2);
  expect(document.activeElement).toBe(dialog.querySelector("section"));
  request.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
  fireEvent.click(screen.getByText("Review session file"));
  await waitFor(() => expect(screen.getAllByRole("checkbox", { checked: true })).toHaveLength(2));
  expect(screen.queryByText("Add tabs to this profile")).toBeNull();
});
it("exports only the explicitly selected group in window order", async () => {
  const request = vi.fn(async () => ({ saved: 2 }));
  const screen = within(
    showSessionTransfer({ state, request, restored: vi.fn(), onClose: vi.fn() }),
  );
  fireEvent.click(screen.getByText("Selected group"));
  fireEvent.click(screen.getByText("Save selected tabs"));
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith({
      kind: "export",
      ids: ["1", "2"],
      revision: 3,
      profile: "profile-a",
    }),
  );
});
it("requires a separate confirmation in the destination and discards a cancelled review", async () => {
  const request = vi.fn(async (input) =>
    input.kind === "preview"
      ? {
          reviewId: "review",
          profile: "Profile B",
          tabs: [{ id: "new", url: "https://example.test/new" }],
          skipped: 1,
        }
      : { revision: 4 },
  );
  const restored = vi.fn();
  for (const apply of [false, true]) {
    const screen = within(showSessionTransfer({ state, request, restored, onClose: vi.fn() }));
    fireEvent.click(screen.getByText("Review session file"));
    await screen.findByText("https://example.test/new");
    expect(screen.getByText(/Profile B/)).toBeTruthy();
    expect(restored).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText(apply ? "Add tabs to this profile" : "Close"));
    if (apply) {
      await waitFor(() => expect(restored).toHaveBeenCalledOnce());
    } else {
      await waitFor(() =>
        expect(request).toHaveBeenCalledWith({ kind: "cancel", reviewId: "review" }),
      );
    }
  }
});
it("explains skipped tabs in Chinese and disables an empty restore", async () => {
  setLocale("zh-CN");
  const request = vi.fn(async () => ({
    reviewId: "mixed",
    profile: "B",
    tabs: [],
    skipped: 6,
    skipReasons: { unsupported: 2, credentials: 1, tooLong: 3 },
  }));
  const screen = within(showSessionTransfer({ state, request, restored: vi.fn(), onClose: vi.fn() }));
  fireEvent.click(screen.getByText("选择并预览会话文件"));
  await screen.findByText("可添加 · 0");
  for (const label of ["已跳过 · 6", "不支持的网址 2", "含登录信息 1", "网址过长 3"]) {
    expect(screen.getByText(label)).toBeTruthy();
  }
  expect(screen.getByText("确认追加到此配置").disabled).toBe(true);
});

it("discards a failed preview, returns focus and accepts a freshly selected file", async () => {
  const tabs = [{ id: "id", url: "https://docs.example/new" }];
  const restored = vi.fn();
  const request = vi.fn()
    .mockResolvedValueOnce({ reviewId: "old", profile: "Sandbox", tabs })
    .mockRejectedValueOnce(Error("The preview expired. Review the session file again."))
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce({ reviewId: "new", profile: "Sandbox", tabs })
    .mockResolvedValueOnce({ revision: 4 });
  const screen = within(showSessionTransfer({ state, request, restored, onClose: vi.fn() }));
  const choose = screen.getByText("Review session file");
  fireEvent.click(choose);
  fireEvent.click(await screen.findByText("Add tabs to this profile"));
  await screen.findByText(/preview expired/);
  expect(restored).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(choose);
  expect(screen.queryByText("Add tabs to this profile")).toBeNull();
  expect(request).toHaveBeenNthCalledWith(3, { kind: "cancel", reviewId: "old" });
  fireEvent.click(choose);
  fireEvent.click(await screen.findByText("Add tabs to this profile"));
  await waitFor(() => expect(restored).toHaveBeenCalledWith({ revision: 4 }, tabs));
  expect(request).toHaveBeenLastCalledWith({ kind: "apply", reviewId: "new", confirmed: true });
});
