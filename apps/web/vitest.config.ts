import { configDefaults, defineConfig } from "vitest/config";

// The Playwright suite in e2e/ runs with `pnpm e2e`, not vitest.
export default defineConfig({ test: { exclude: [...configDefaults.exclude, "e2e/**"] } });
