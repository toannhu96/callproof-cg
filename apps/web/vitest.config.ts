import { configDefaults, defineConfig } from "vitest/config";

// The Playwright suites in e2e/ and e2e-smoke/ run with `pnpm e2e` and `pnpm smoke`, not vitest.
export default defineConfig({ test: { exclude: [...configDefaults.exclude, "e2e/**", "e2e-smoke/**"] } });
