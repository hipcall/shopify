import { defineConfig } from "vitest/config";

// Separate from vite.config.js: the React Router plugin there builds the app
// and is not needed (nor wanted) when running tests.
export default defineConfig({
  // The app uses React's automatic JSX runtime (no `import React`).
  esbuild: { jsx: "automatic" },
  test: {
    include: ["test/**/*.test.{js,jsx}"],
    environment: "node",
    clearMocks: true,
    restoreMocks: true,
    unstubEnvs: true,
    unstubGlobals: true,
    coverage: {
      provider: "v8",
      // Every file listed here counts, at 0% if no test loads it.
      include: ["app/**/*.{js,jsx}", "extensions/*/assets/**/*.js"],
      reporter: ["text-summary", "lcov"],
      reportsDirectory: "coverage",
    },
  },
});
