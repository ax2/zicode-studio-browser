import { formatBrowserSearchTemplate, searchProviders } from "../public/native/browser/browser-address.js";

export function setPreference(preferences, kind, args) {
  if (kind === "setSearchEngine" && searchProviders.some(([id]) => args.engine === id)) {
    preferences.searchEngine = args.engine;
    return preferences.searchEngine;
  }
  if (kind === "setCustomSearchTemplate" && formatBrowserSearchTemplate(args.template, "preview")) {
    preferences.customSearchTemplate = args.template;
    return preferences.customSearchTemplate;
  }
  if (kind === "removeCustomSearchTemplate") {
    preferences.customSearchTemplate = null;
    return null;
  }
  throw Error("invalid_preference");
}
