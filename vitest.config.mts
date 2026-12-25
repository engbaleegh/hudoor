import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve("src"), "@shared": path.resolve("shared") } },
  test: { include: ["agent/test/**/*.test.ts", "tests/**/*.test.ts"], testTimeout: 20000 },
});
