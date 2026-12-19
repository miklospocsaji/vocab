import { defineConfig } from "vitest/config";

// Two projects (change add-app-foundations): `node` for every package but the web app, and
// `web` for the web app's tests in a DOM. `pnpm test` runs both; a run filtered by path,
// such as `vitest run app/`, runs only the matching files of each.
//
// Many tests run Postgres in process (PGlite) or write SQLite files. A slow CI runner takes them
// past Vitest's defaults, 5 seconds for a test and 10 for a hook, so both projects allow more.
// Projects do not inherit these from the root.
const timeouts = { testTimeout: 20_000, hookTimeout: 30_000 };

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "node",
          ...timeouts,
          include: ["app/*/test/**/*.test.ts", "infra/test/**/*.test.ts"],
          exclude: ["**/node_modules/**", "app/web/**"],
          environment: "node",
        },
      },
      {
        test: {
          name: "web",
          ...timeouts,
          include: ["app/web/test/**/*.test.{ts,tsx}"],
          exclude: ["**/node_modules/**"],
          environment: "happy-dom",
          setupFiles: ["app/web/test/setup.ts"],
        },
      },
    ],
  },
});
