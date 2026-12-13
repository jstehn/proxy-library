import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    projects: [
      {
        // Pure and in-memory tests: no database, milliseconds each.
        extends: true,
        test: {
          name: "unit",
          include: ["src/**/*.test.ts", "worker/**/*.test.ts", "scripts/**/*.test.ts"],
          exclude: ["**/*.int.test.ts", "**/*.remote.test.ts"],
          setupFiles: ["tests/setup/no-network.ts", "tests/setup/quiet-logs.ts"],
          // The property tests (a draft played by bots, cast-on-curve simulations) take 1 to 2
          // seconds alone, but over 5 when typecheck and lint share a 2-core CI runner. The limit
          // is there to catch a hung test, not to time a slow one.
          testTimeout: 20_000,
        },
      },
      {
        // Real Postgres (the tcg_test database). See docs/architecture/testing.md.
        extends: true,
        test: {
          name: "integration",
          // tests/integration: journeys across several modules, wired like a composition root.
          include: [
            "src/**/*.int.test.ts",
            "worker/**/*.int.test.ts",
            "tests/integration/**/*.int.test.ts",
          ],
          globalSetup: ["tests/setup/integration.ts"],
          setupFiles: ["tests/setup/no-network.ts", "tests/setup/quiet-logs.ts"],
          env: { DATABASE_URL: process.env.TEST_DATABASE_URL ?? "" },
          fileParallelism: false,
          testTimeout: 30_000,
        },
      },
      {
        // Calls the real MTGJSON and Scryfall. Only `pnpm test:remote` runs it: automated tests
        // never touch the network (docs/architecture/testing.md).
        extends: true,
        test: {
          name: "remote",
          include: ["src/**/*.remote.test.ts"],
        },
      },
    ],
  },
});
