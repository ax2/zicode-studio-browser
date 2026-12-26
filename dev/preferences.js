import { searchProviders } from "../public/native/browser/browser-address.js";

export function setPreference(preferences, kind, args) {
  if (kind === "setSearchEngine" && searchProviders.some(([id]) => args.engine === id)) {
    preferences.searchEngine = args.engine;
    return preferences.searchEngine;
  }
  throw Error("invalid_preference");
}
