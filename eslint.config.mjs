import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,

  globalIgnores([
    ".next/**",
    ".next-backup-*/**",
    "out/**",
    "build/**",
    "generated/prisma/**",
    "DRAFT-NOT-FOR-INSTALL/**",
    "next-env.d.ts",
  ]),

  {
    files: [
      "tests/**/*.test.cjs",
      "https-local.cjs",
    ],
    rules: {
      "@typescript-eslint/no-require-imports": "off",
    },
  },
]);

export default eslintConfig;