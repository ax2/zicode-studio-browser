import { studioSettingsPlugin } from "./sdk/standalone-settings-server.js";
import { defineConfig } from "vitest/config";
import { nativeBridge } from "./dev/bridge.mjs";

export default defineConfig(({ mode }) => ({
  publicDir: false,
  plugins: [studioSettingsPlugin("browser"), ...(mode === "native" ? [nativeBridge()] : [])],
  server: {
    host: "127.0.0.1",
    port: mode === "native" ? 5185 : 5195, strictPort: true,
    cors: false,
    fs: { deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/.cache/**", "**/*.sqlite3*"] },
  },
  build: { target: "es2022", sourcemap: true },
  test: {
    environment: "jsdom", maxWorkers: 3, minWorkers: 1, retry: 1,
    poolOptions: { forks: { execArgv: Number(process.versions.node.split(".")[0]) >= 25 ? ["--no-experimental-webstorage"] : [] } },
  },
}));
