// Match one UTF-8 scalar at a time so stray continuation bytes stay separate.
const multibyte = /%[cd][\da-f]%[89ab][\da-f]|%e[\da-f](?:%[89ab][\da-f]){2}|%f[0-4](?:%[89ab][\da-f]){3}/gi;

// Only display printable non-ASCII characters from a web path. Keep delimiters,
// the host, query and fragment as written. The original URL is always the target.
export function readableAddress(url) {
  if (!url.includes("%")) return url;
  const webPath = /^(https?:\/\/[^/?#@\\]+)(\/[^?#]*)/i.exec(url);
  if (!webPath) return url;
  const [, origin, path] = webPath;
  const readable = path.replace(multibyte, encoded => {
    try {
      const value = decodeURIComponent(encoded);
      return /[\p{C}\p{Z}]/u.test(value) ? encoded : value;
    } catch {
      return encoded;
    }
  });
  return origin + readable + url.slice(webPath[0].length);
}
