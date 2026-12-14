import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';

export default tseslint.config(
  {
    ignores: [
      'out/**',
      'dist/**',
      'node_modules/**',
      'tests/fixtures/**',
      'playwright-report/**',
      'test-results/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  // Node side: main, preload, scripts, config files, tests.
  {
    files: ['src/main/**', 'src/preload/**', 'scripts/**', '*.config.{ts,js}', 'tests/**'],
    languageOptions: { globals: { ...globals.node } },
  },
  // Renderer: browser globals + React hooks rules.
  {
    files: ['src/renderer/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { 'react-hooks': reactHooks },
    rules: { ...reactHooks.configs.recommended.rules },
  },
  // Spec §4.1: core/ and shared/ are pure — no React, DOM, Node or Electron imports.
  {
    files: ['src/shared/**', 'src/renderer/core/**', 'src/renderer/export/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['react', 'react-dom', 'react/*', 'zustand', 'zustand/*'],
              message: 'core/shared must be pure (no React/stores).',
            },
            {
              group: ['electron', 'electron/*', 'node:*'],
              message: 'core/shared must be pure (no Node/Electron).',
            },
          ],
        },
      ],
    },
  },
);
