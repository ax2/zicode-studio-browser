export function downloadSession(blob) {
  const link = document.createElement("a");
  link.download = "browser-session.json";
  const url = URL.createObjectURL(blob);
  try {
    link.href = url;
    link.click();
  } catch {
    URL.revokeObjectURL(url);
    throw Error("Cannot save session file");
  }
  // Downloads outlive the click. Allow the browser to acquire the Blob.
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
