import shared from "./shared.js";
import browser from "./browser.js";
// The standalone workbench does not load Desktop's Notes dictionary.
// Keep this fallback out of the shared SDK and the exported browser messages.
export const zhCN = { "Note title": "笔记标题", ...shared, ...browser };
