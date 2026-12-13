import tseslint from "typescript-eslint";

export default [
  { ignores: ["dist/**", ".wrangler/**"] },
  ...tseslint.configs.recommended,
];
