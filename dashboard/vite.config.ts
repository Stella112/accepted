import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Read-only dashboard. Reads config/*.json from the repo root (addresses, topic IDs) and live data from the
// Hedera mirror node + JSON-RPC relay in the browser. No keys, no writes.
export default defineConfig({
  root: __dirname,
  plugins: [react()],
  server: { port: 5173, fs: { allow: [".."] }, proxy: { "/api": "http://127.0.0.1:8410", "/verify": "http://127.0.0.1:8411" } },
});
