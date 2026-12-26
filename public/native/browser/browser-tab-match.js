// Only display printable non-ASCII characters from a web path. Keep delimiters,
// the host, query and fragment as written. The original URL is always the target.
export function readableTabAddress(url) {
  if (!url.includes("%")) return url;
  const webPath = /^(https?:\/\/[^/?#@\\]+)(\/[^?#]*)/i.exec(url);
  if (!webPath) return url;
  const [, origin, path] = webPath;
  const readable = path.replace(/%[c-f][\da-f](?:%[89ab][\da-f]){1,3}/gi, encoded => {
    try {
      const value = decodeURIComponent(encoded);
      return /[\p{C}\p{Z}]/u.test(value) ? encoded : value;
    } catch {
      return encoded;
    }
  });
  return origin + readable + url.slice(webPath[0].length);
}

const normalize = text => text.normalize("NFC").toLocaleLowerCase();

export function createTabMatcher() {
  // Cache only for this open dialog. A title, group or URL can change between inputs.
  const addresses = new Map();
  return (tabs, query) => {
    const words = normalize(query).trim().split(/\s+/).filter(Boolean);
    const matches = [];
    for (const [index, tab] of tabs.entries()) {
      const url = tab.url ?? "";
      if (!addresses.has(url)) addresses.set(url, readableTabAddress(url));
      const address = addresses.get(url);
      if (words.length) {
        const text = normalize([tab.group?.name, tab.title, url, address === url ? "" : address].join(" "));
        if (!words.every(word => text.includes(word))) continue;
      }
      matches.push({ tab, position: index + 1, address });
    }
    return matches;
  };
}
