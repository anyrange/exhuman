import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite-plus";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  plugins: [
    process.env.VITEST
      ? undefined
      : tanstackRouter({ target: "react", autoCodeSplitting: true, quoteStyle: "double" }),
    react(),
    tailwindcss(),
  ],
  resolve: {
    alias: { "~": here("./src") },
    dedupe: ["effect", "react", "react-dom"],
  },
  server: {
    port: Number(process.env.PORT ?? 6420),
    strictPort: true,
    host: "127.0.0.1",
    fs: { allow: [here("."), here("../../packages/contracts")] },
  },
  preview: { port: Number(process.env.PORT ?? 6421), strictPort: true, host: "127.0.0.1" },
  build: { target: "es2023", sourcemap: true },
  test: {
    include: ["src/**/*.test.{ts,tsx}", "test/**/*.test.{ts,tsx}"],
    environment: "node",
  },
  fmt: {
    ignorePatterns: ["dist", "node_modules", "src/routeTree.gen.ts", "pnpm-lock.yaml"],
  },
  lint: {
    ignorePatterns: ["dist", "node_modules", "src/routeTree.gen.ts"],
    plugins: ["eslint", "oxc", "react", "typescript", "unicorn"],
    categories: { correctness: "error", suspicious: "error", perf: "error" },
    rules: {
      "oxc/no-accumulating-spread": "error",
      "react/memo-dependencies": "error",
      "react/purity": "error",
      "react/refs": "error",
      "react/exhaustive-effect-dependencies": "error",
      "react/set-state-in-effect": "error",
      "react/immutability": "error",
      "react/no-array-index-key": "error",
      "react/no-unstable-nested-components": "error",
      "react/static-components": "error",
      "react/rules-of-hooks": "error",
      "typescript/no-explicit-any": "error",
      "typescript/ban-ts-comment": "error",
      "typescript/no-extraneous-class": "error",
      "eslint/no-empty-pattern": "error",
      "eslint/no-new": "error",
      "eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
      ],
      "eslint/no-unsafe-optional-chaining": "error",
      "eslint/no-unneeded-ternary": "error",
      "unicorn/no-useless-spread": "error",
      "unicorn/no-useless-fallback-in-spread": "error",
      "react/react-in-jsx-scope": "off",
      "react/jsx-no-constructed-context-values": "off",
      "react-hooks/exhaustive-deps": "off",
      "eslint/no-shadow": "off",
      "eslint/no-underscore-dangle": "off",
      "eslint/no-unmodified-loop-condition": "off",
      "unicorn/no-array-sort": "off",
      "unicorn/no-array-reverse": "off",
      "unicorn/consistent-function-scoping": "off",
      "oxc/no-map-spread": "off",
      "typescript/consistent-return": "off",
      "typescript/no-base-to-string": "off",
      "typescript/no-unnecessary-type-conversion": "off",
      "typescript/no-unsafe-type-assertion": "off",
      "typescript/restrict-template-expressions": "off",
      "typescript/unbound-method": "off",
    },
    options: { typeAware: true, typeCheck: true, reportUnusedDisableDirectives: "error" },
  },
});
