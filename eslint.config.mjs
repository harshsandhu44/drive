import js from "@eslint/js";
import next from "eslint-config-next";
import prettier from "eslint-config-prettier";
import tseslint from "typescript-eslint";

const config = [
  { ignores: ["node_modules/**", "dist/**", ".next/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...next,
  prettier,
];

export default config;
