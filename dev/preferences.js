import { formatBrowserSearchTemplate, searchProviders } from "../public/native/browser/browser-address.js";

export function setPreference(preferences, kind, args) {
  if (kind === "setStartupMode" && (args.mode === "browser" || args.mode === "workspace")) {
    preferences.startupMode = args.mode;
    return preferences.startupMode;
  }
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
  if (kind === "setVerticalTabs" && typeof args.vertical === "boolean") {
    preferences.verticalTabs = args.vertical;
    return preferences.verticalTabs;
  }
  throw Error("invalid_preference");
}
