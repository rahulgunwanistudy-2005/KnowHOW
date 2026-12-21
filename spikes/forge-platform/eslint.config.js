import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["ui/dist/**"] },
  tseslint.configs.recommended,
);
