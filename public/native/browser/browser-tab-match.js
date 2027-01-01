import { readableAddress } from "./browser-readable-address.js";

const normalize = text => text.normalize("NFC").toLocaleLowerCase();

export function createTabMatcher() {
  // Cache only for this open dialog. A title, group or URL can change between inputs.
  const addresses = new Map();
  return (tabs, query, groupLabel = group => group?.name) => {
    const words = normalize(query).trim().split(/\s+/).filter(Boolean);
    const matches = [];
    for (const [index, tab] of tabs.entries()) {
      const url = tab.url ?? "";
      if (!addresses.has(url)) addresses.set(url, readableAddress(url));
      const address = tab.localFileLabel ?? addresses.get(url);
      if (words.length) {
        const text = normalize([groupLabel(tab.group), tab.title, url, address === url ? "" : address].join(" "));
        if (!words.every(word => text.includes(word))) continue;
      }
      matches.push({ tab, position: index + 1, address });
    }
    return matches;
  };
}
