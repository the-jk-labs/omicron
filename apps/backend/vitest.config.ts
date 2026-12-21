import { fileURLToPath } from "node:url";
// SPDX-License-Identifier: AGPL-3.0-or-later
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: [{ find: /^@\//, replacement: fileURLToPath(new URL("./src/", import.meta.url)) }],
  },
  test: {
    fsModuleCache: true,
    slowTestThreshold: 2000,
    // Cold imports (Better Auth, Fedify) under a fully parallel run can pass 5s.
    testTimeout: 15_000,
    mockReset: true,
    restoreMocks: true,
    unstubGlobals: true,
    unstubEnvs: true,
    env: {
      DOTENV_PATH: fileURLToPath(new URL("./tests/test.env", import.meta.url)),
    },
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      reporter: ["text-summary", "json-summary", "html"],
    },
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          // Starts faster than the default child processes, which adds up over 150 files.
          pool: "threads",
          include: ["tests/**/*.test.ts"],
          exclude: [...configDefaults.exclude, "tests/integration/**"],
        },
      },
      {
        extends: true,
        test: {
          name: "integration",
          include: ["tests/integration/**/*.test.ts"],
          // Gives each worker its own database, so files can truncate tables side by side.
          setupFiles: ["./tests/integration/setup.ts"],
          maxWorkers: process.env.CI ? undefined : 8,
          // After the unit project: Vitest needs this when worker counts differ.
          sequence: { groupOrder: 1 },
        },
      },
    ],
  },
});
