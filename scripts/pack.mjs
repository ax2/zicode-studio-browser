import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";

const read = path => readFileSync(path, "utf8").replaceAll("\r\n", "\n");
const { version } = JSON.parse(read("package.json"));
const sdk = JSON.parse(read("packages/studio-sdk/package.json")).version;
if (process.env.GITHUB_REF_TYPE === "tag" && process.env.GITHUB_REF_NAME !== "v" + version)
  throw Error("Release tag and package version must match");
const ui = "public/native/browser/";
const paths = [
  ...readdirSync(ui).map(file => {
    if (!/^browser-[a-z0-9]+(?:-[a-z0-9]+)*(?:\.test\.js|\.js|\.css)$/.test(file))
      throw Error("Unsupported browser source: " + file);
    return ["src/" + file, ui + file];
  }),
  ...["bookmarks.rs","bookmarks_tests.rs","history.rs","history_tests.rs","capture.js","reader.js","image_identity.js"]
    .map(file => ["native/" + file, "src-tauri/src/browser/" + file]),
  ["zh-CN.js", "public/locales/zh-CN/browser.js"],
].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
const files = Object.fromEntries(paths.map(([path, source]) => [path, read(source)]));
const revision = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const artifact = JSON.stringify({ format: 1, id: "com.zicode.browser", version, sdk, revision, files }) + "\n";
mkdirSync("dist", { recursive: true });
writeFileSync("dist/studio-browser.json", artifact);
console.log(version, revision, paths.length, "files", createHash("sha256").update(artifact).digest("hex"));
