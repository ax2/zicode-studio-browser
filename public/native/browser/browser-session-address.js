// Keep the chooser, local files and the desktop v1 exchange on the same
// address boundary. Measure the canonical URL after removing the query.
export function sessionAddress(input) {
  if (typeof input !== "string") return { reason: "unsupported" };
  let url;
  try { url = new URL(input); }
  catch { return { reason: "unsupported" }; }
  if (!["http:", "https:"].includes(url.protocol) || !url.hostname ||
      url.hostname === "studio-local-pdf.invalid") return { reason: "unsupported" };
  if (url.username || url.password) return { reason: "credentials" };
  url.search = "";
  url.hash = "";
  if (new TextEncoder().encode(url.href).length > 16384) return { reason: "tooLong" };
  return { url: url.href };
}
