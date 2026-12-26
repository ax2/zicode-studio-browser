import { afterEach, expect, it, vi } from "vitest";
import { createHost } from "./host.js";
import { memory } from "./library.js";

function setup(zh = false) {
  const { invoke } = createHost(memory(), vi.fn(), vi.fn(), { zh });
  const control = enabled => invoke("browser_control", { request: { kind: "fullscreen", enabled } });
  const root = document.documentElement;
  document.fullscreenEnabled = true;
  document.fullscreenElement = null;
  root.requestFullscreen = vi.fn(async () => { document.fullscreenElement = root; });
  document.exitFullscreen = vi.fn(async () => { document.fullscreenElement = null; });
  return { control, root };
}

afterEach(() => {
  delete document.fullscreenEnabled;
  delete document.fullscreenElement;
  delete document.documentElement.requestFullscreen;
  delete document.exitFullscreen;
});

it("uses the current document for idempotent reads, entry and exit", async () => {
  const { control, root } = setup();
  expect(await control()).toEqual({ fullscreen: false });
  expect(root.requestFullscreen).not.toHaveBeenCalled();
  expect(await control(true)).toEqual({ fullscreen: true });
  expect(await control(true)).toEqual({ fullscreen: true });
  expect(root.requestFullscreen).toHaveBeenCalledOnce();
  expect(await control(false)).toEqual({ fullscreen: false });
  expect(await control(false)).toEqual({ fullscreen: false });
  expect(document.exitFullscreen).toHaveBeenCalledOnce();
  document.fullscreenElement = root;
  expect(await control()).toEqual({ fullscreen: true });
  document.fullscreenElement = null;
  expect(await control()).toEqual({ fullscreen: false });
});

it("does not take over or close a different fullscreen element", async () => {
  const { control, root } = setup();
  document.fullscreenElement = document.body;
  expect(await control()).toEqual({ fullscreen: false });
  await expect(control(true)).rejects.toThrow(/other fullscreen/i);
  expect(await control(false)).toEqual({ fullscreen: false });
  expect(root.requestFullscreen).not.toHaveBeenCalled();
  expect(document.exitFullscreen).not.toHaveBeenCalled();
});

it("reports unavailable or blocked operations without exposing implementation errors", async () => {
  const { control, root } = setup(true);
  document.fullscreenEnabled = false;
  await expect(control(true)).rejects.toThrow(/不支持|未启用/);
  expect(root.requestFullscreen).not.toHaveBeenCalled();
  document.fullscreenEnabled = true;
  root.requestFullscreen.mockRejectedValueOnce(new TypeError("private error"));
  await expect(control(true)).rejects.toThrow(/未能进入全屏/);
  expect(await control()).toEqual({ fullscreen: false });
  await control(true);
  document.exitFullscreen.mockRejectedValueOnce(new TypeError("private error"));
  await expect(control(false)).rejects.toThrow(/未能退出全屏/);
  expect(await control()).toEqual({ fullscreen: true });
  expect(document.exitFullscreen).toHaveBeenCalledOnce();
});

it("does not infer success from a resolved call or accept a non-boolean setting", async () => {
  const { control, root } = setup();
  await expect(control("on")).rejects.toThrow(/invalid/i);
  expect(root.requestFullscreen).not.toHaveBeenCalled();
  root.requestFullscreen.mockResolvedValueOnce(undefined);
  await expect(control(true)).rejects.toThrow(/could not enter fullscreen/i);
  expect(await control()).toEqual({ fullscreen: false });
  delete root.requestFullscreen;
  await expect(control(true)).rejects.toThrow(/unavailable/i);
});
