// ESLint flat config. Module boundaries are enforced by dependency-cruiser (.dependency-cruiser.cjs);
// ESLint covers the source-level rules from plan §5.2: no raw HTML in the client (design §11) and no
// interval timers in server code (INV-16).
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import react from 'eslint-plugin-react';
import globals from 'globals';

export default tseslint.config(
  {
    ignores: ['.claude/', 'node_modules/', 'dist/', 'coverage/', 'playwright-report/', 'test-results/', 'test/arch/samples/'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx,js,cjs}'],
    languageOptions: { globals: { ...globals.node } },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  {
    files: ['**/*.cjs'],
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    files: ['server/**/*.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        { name: 'setInterval', message: 'No timers or schedulers in server code (INV-16).' },
      ],
      'no-restricted-properties': [
        'error',
        { object: 'globalThis', property: 'setInterval', message: 'No timers or schedulers in server code (INV-16).' },
      ],
    },
  },
  {
    files: ['client/**/*.{ts,tsx}'],
    plugins: { react },
    languageOptions: { globals: { ...globals.browser } },
    settings: { react: { version: '19' } },
    rules: {
      'react/no-danger': 'error',
      'no-restricted-syntax': [
        'error',
        {
          selector: "MemberExpression[property.name=/^(innerHTML|outerHTML)$/]",
          message: 'Never render raw HTML (design §11).',
        },
      ],
    },
  },
);
