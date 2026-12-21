import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/**/test/*.test.ts", "apps/forge/test/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["packages/engine/src/**/*.ts"],
      exclude: ["**/index.ts", "**/domain.ts"],
      thresholds: { lines: 85, statements: 85, functions: 85 },
    },
  },
});
