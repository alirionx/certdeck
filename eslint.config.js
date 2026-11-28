import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import pluginVue from 'eslint-plugin-vue';
import prettier from 'eslint-config-prettier';
import globals from 'globals';

export default tseslint.config(
  { ignores: ['**/dist/**', '**/coverage/**', '**/node_modules/**', 'deploy/**', '.claude/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...pluginVue.configs['flat/recommended'],
  {
    files: ['**/*.vue'],
    languageOptions: {
      parserOptions: { parser: tseslint.parser, extraFileExtensions: ['.vue'] },
    },
  },
  { files: ['apps/frontend/**/*.{ts,vue}'], languageOptions: { globals: globals.browser } },
  {
    files: ['apps/backend/**/*.ts', 'packages/**/*.ts', '*.{js,ts}', 'scripts/**/*.{js,mjs}'],
    languageOptions: { globals: globals.node },
  },
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      // Vuetify slot names like #[`item.name`] are the documented way to customise table cells.
      'vue/valid-v-slot': ['error', { allowModifiers: true }],
    },
  },
  prettier,
);
