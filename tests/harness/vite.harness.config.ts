import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
const m = (f: string) => path.resolve(__dirname, "mocks", f);
export default defineConfig({
  root: path.resolve(__dirname, "../.."),
  plugins: [react()],
  define: { "import.meta.env.VITE_CONVEX_URL": JSON.stringify("https://harness.invalid") },
  resolve: { alias: [
    { find: /^convex\/react$/, replacement: m("convex-react.tsx") },
    { find: /^@convex-dev\/auth\/react$/, replacement: m("auth-react.tsx") },
    { find: /^@convex-dev\/auth\/methods\/username-password\/react$/, replacement: m("up-react.ts") },
  ] },
  server: { port: 5199, proxy: { "/rpc": "http://127.0.0.1:3211", "/totp": "http://127.0.0.1:3211", "/codes": "http://127.0.0.1:3211" } },
});
