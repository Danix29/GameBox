import svelte from 'eslint-plugin-svelte';
import tseslint from 'typescript-eslint';

const MODULES = ['account', 'social', 'catalog', 'recommender', 'tinder', 'stats', 'utilities', 'party', 'devices'];

export default tseslint.config(
  { ignores: ['**/dist/', '**/.wrangler/', '**/node_modules/', '**/public/', 'apps/android/android/', 'apps/desktop-agent/src-tauri/'] },
  ...tseslint.configs.strict,
  ...svelte.configs['flat/recommended'],
  {
    files: ['**/*.svelte', '**/*.svelte.ts'],
    languageOptions: { parserOptions: { parser: tseslint.parser } },
  },
  {
    files: ['**/*.{ts,svelte}'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/ban-ts-comment': 'error',
      'no-eval': 'error',
    },
  },
  {
    files: ['**/*.svelte', '**/*.svelte.ts'],
    rules: { 'svelte/no-at-html-tags': 'error', 'svelte/no-navigation-without-resolve': 'off' },
  },
  {
    files: ['packages/ui-web/src/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        { paths: [{ name: 'svelte/store', message: 'Use runes instead of stores.' }] },
      ],
      // A static import would put the native code in the web. Types cost nothing.
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@capacitor/*', '@capgo/*', '@tauri-apps/*'],
              allowTypeImports: true,
              message: 'Load native code with import().',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['packages/core/src/**'],
    rules: {
      'no-restricted-imports': ['error', { patterns: ['svelte*', '@supabase/*', 'dexie', '@gamebox/*', '@capacitor/*', '@tauri-apps/*'] }],
      'no-restricted-globals': ['error', 'window', 'document', 'localStorage', 'navigator'],
    },
  },
  // A domain module may use src/lib, never the inside of another module.
  ...MODULES.map((name) => ({
    files: [`packages/ui-web/src/modules/${name}/**`],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [{ name: 'svelte/store', message: 'Use runes instead of stores.' }],
          patterns: [
            {
              group: MODULES.filter((other) => other !== name).map((other) => `**/${other}/**`),
              message: 'Modules must not import from each other. Move shared code to src/lib.',
            },
          ],
        },
      ],
    },
  })),
  {
    files: ['packages/ui-web/src/lib/**'],
    ignores: ['packages/ui-web/src/lib/routes.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: ['**/modules/**'], message: 'src/lib must not depend on modules.' }] },
      ],
    },
  },
);
