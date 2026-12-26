import { decodeSession, maxSessionBytes } from "./session-archive.js";

export function chooseSessionFile() {
  return new Promise((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json";
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    try { input.click(); }
    catch { reject(Error("Cannot read session file")); }
  });
}

export async function readSessionFile(file) {
  if (!/\.json$/i.test(file.name)) throw Error("Invalid session file");
  if (file.size > maxSessionBytes) throw Error("Session file is too large");
  let bytes;
  try { bytes = await file.arrayBuffer(); }
  catch { throw Error("Cannot read session file"); }
  if (bytes.byteLength > maxSessionBytes) throw Error("Session file is too large");
  let raw;
  try { raw = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { throw Error("Invalid session file"); }
  return decodeSession(raw);
}

export function downloadSession(blob) {
  const link = document.createElement("a");
  link.download = "browser-session.json";
  const url = URL.createObjectURL(blob);
  try {
    link.href = url;
    link.click();
  } catch {
    URL.revokeObjectURL(url);
    throw Error("Cannot save session file");
  }
  // Downloads outlive the click. Allow the browser to acquire the Blob.
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
