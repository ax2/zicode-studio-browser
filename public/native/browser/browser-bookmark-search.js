import { readableAddress } from "./browser-readable-address.js";

// Keep the cache local to one library view. Moving, editing or reloading builds
// a new view, and filtering the same list only decodes each distinct URL once.
export function createBookmarkSearch() {
  const addresses = new Map();
  function address(url) {
    if (!url.includes("%")) return url;
    if (!addresses.has(url)) addresses.set(url, readableAddress(url));
    return addresses.get(url);
  }

  function matches({ title, url }, term, folder = "") {
    if (!term) return true;
    const suffix = folder ? ` ${folder}` : "";
    if (`${title} ${url}${suffix}`.toLocaleLowerCase().includes(term)) return true;
    const readable = address(url);
    return readable !== url && `${title} ${readable}${suffix}`.toLocaleLowerCase().includes(term);
  }

  return { address, matches };
}
