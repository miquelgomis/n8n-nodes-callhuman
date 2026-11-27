import { n8nCommunityNodesPlugin } from "@n8n/eslint-plugin-community-nodes";
import tseslint from "typescript-eslint";

export default [
  { ignores: ["dist/**", "node_modules/**", "**/*.test.ts", "scripts/**", "templates/**", "eslint.config.mjs"] },
  ...tseslint.configs.recommended,
  n8nCommunityNodesPlugin.configs.recommended,
];
