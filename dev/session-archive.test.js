import { expect, it, vi } from "vitest";
import { decodeSession, maxSessionBytes } from "./session-archive.js";
import { readSessionFile } from "./session-files.js";

const entry = { url: "https://docs.example/a?query=text#section", group: "Notes", group_id: crypto.randomUUID() };
const archive = tabs => JSON.stringify({ version: 1, tabs });

it("rebuilds tab and group identities separately on every import", () => {
  const raw = archive([entry, entry, { ...entry, group_id: crypto.randomUUID() }, { url: "https://docs.example/b" }]);
  const { tabs, skipped } = decodeSession(raw);
  expect(skipped).toBe(0);
  expect(new Set(tabs.map(t => t.id)).size).toBe(4);
  expect(tabs[0]).toMatchObject({ url: "https://docs.example/a", title: "", group: { name: "Notes" }, zoom: 1, muted: false });
  expect(tabs[0].group.id).not.toBe(entry.group_id);
  expect(tabs[0].group).toEqual(tabs[1].group);
  expect(tabs[0].group).not.toEqual(tabs[2].group);
  expect(tabs[0].group.id).not.toBe(decodeSession(raw).tabs[0].group.id);
  expect(tabs[3].group).toBeFalsy();
});

it("counts each excluded address once, ignoring grouping for excluded addresses", () => {
  const raw = archive([
    { url: "file:///sample", group: "ignored" }, { url: "about:blank" },
    { url: "https://studio-local-pdf.invalid/blob" }, { url: "https://sample@docs.example/" },
    { url: `http://test.example/${"a".repeat(16384)}` }, { url: `https://docs.example/?${"b".repeat(16384)}` },
  ]);
  expect(decodeSession(raw)).toMatchObject({
    skipped: 5, skipReasons: { unsupported: 3, credentials: 1, tooLong: 1 }, tabs: [{ url: "https://docs.example/" }],
  });
});

it("rejects unknown fields, malformed entries and invalid groups as a whole", () => {
  for (const raw of ["null", "not json", "[]", '{"version":1,"tabs":{},"extra":0}', '{"version":2,"tabs":[]}',
    '{"version":1,"tabs":[],"extra":true}', ...[
      { ...entry, title: "extra" }, null, 4, {}, { url: 5 }, { url: "about:blank", group: 5 },
      { ...entry, group: " " }, { ...entry, group: "a\tb" }, { ...entry, group: "x".repeat(65) },
      { ...entry, group: null }, { ...entry, group_id: null }, { ...entry, group_id: "not-a-uuid" },
    ].map(bad => archive([entry, bad]))]) {
    expect(() => decodeSession(raw)).toThrow("Invalid session file");
  }
  expect(decodeSession(archive(Array(256).fill(entry))).tabs).toHaveLength(256);
  expect(() => decodeSession(archive(Array(257).fill(entry)))).toThrow("Too many tabs");
});

it("checks the file type and byte limit before reading, and rejects corrupt UTF-8", async () => {
  const arrayBuffer = vi.fn(async () => new TextEncoder().encode(archive([entry])).buffer);
  const file = { name: "tabs.JSON", arrayBuffer, size: maxSessionBytes };
  await expect(readSessionFile({ ...file, size: maxSessionBytes + 1 })).rejects.toThrow("too large");
  await expect(readSessionFile({ ...file, name: "tabs.json.txt" })).rejects.toThrow("Invalid session file");
  expect(arrayBuffer).not.toHaveBeenCalled();
  await expect(readSessionFile(file)).resolves.toMatchObject({ tabs: [{ url: "https://docs.example/a" }] });
  arrayBuffer.mockResolvedValueOnce(new Uint8Array([0xff, 0xfe]).buffer);
  await expect(readSessionFile(file)).rejects.toThrow("Invalid session file");
  arrayBuffer.mockRejectedValueOnce(Error("sample private path"));
  await expect(readSessionFile(file)).rejects.toThrow("Cannot read session file");
});
