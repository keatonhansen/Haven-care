import { defineConfig } from "vitest/config";
export default defineConfig({
  test: { environment: "node", server: { deps: { inline: ["convex-test"] } }, include: ["tests/harness/*.harness.ts"], testTimeout: 3_600_000 },
});
