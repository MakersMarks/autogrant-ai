import { defineConfig } from "vitest/config";
import path from "node:path";

// Runs the practice harness against the real application modules. Kept separate
// from vitest.config.ts so the normal suite never touches the network.
export default defineConfig({
  test: {
    environment: "node",
    include: ["practice/**/*.practice.ts"],
    testTimeout: 240_000,
    hookTimeout: 240_000,
  },
  resolve: {
    alias: { "@": path.resolve(__dirname, "../src") },
  },
});
