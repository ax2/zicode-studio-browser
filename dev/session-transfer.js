import { encodeSession } from "./session-archive.js";
import { downloadSession } from "./session-files.js";

export function createSessionTransfer(library) {
  return async request => {
    if (request.kind === "export") {
      const state = await library({ kind: "state" });
      const { blob, saved, skipped } = encodeSession(state, request);
      downloadSession(blob);
      return { downloadStarted: true, saved, skipped };
    }
    throw Error("Invalid session file");
  };
}
