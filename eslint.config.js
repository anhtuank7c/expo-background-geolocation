// ESLint config for the package (src/), the config plugin (plugin/src/) and the
// example app.
//
// The rule set aims at mistakes that fail at runtime rather than at style:
// unhandled promises, broken hook calls, missing switch cases, imports that do
// not resolve. Formatting is left to Prettier (eslint-config-prettier turns off
// the rules that would conflict with it).
//
// The native layers (android/*.kt, ios/*.swift) are not JavaScript and are not
// linted here; they are checked by the platform toolchains on the first build.

const { defineConfig, globalIgnores } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');
const prettierConfig = require('eslint-config-prettier/flat');

module.exports = defineConfig([
  globalIgnores([
    '**/node_modules/',
    '**/.expo/',
    '**/dist/',
    '**/web-build/',
    'build/',
    'plugin/build/',
    // Generated or non-JS trees.
    'android/',
    'ios/',
    'diagrams/',
    '**/expo-env.d.ts',
    // Self-contained example projects with their own ESLint/Prettier/tsconfig
    // and their own dependencies — linted inside each, not by the root config.
    'examples/',
    // The documentation site (Astro + Starlight) has its own toolchain and
    // uses virtual modules like `astro:content` the root config cannot resolve.
    'website/',
  ]),

  expoConfig,

  // Type-aware rules. They need type information, so they only run on files
  // covered by a tsconfig (the package, the plugin and the example app).
  {
    files: ['**/*.ts', '**/*.tsx'],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: __dirname,
      },
    },
    settings: {
      'import/resolver': {
        typescript: {
          project: ['tsconfig.json', 'plugin/tsconfig.json', 'example/tsconfig.json'],
        },
      },
    },
    rules: {
      // A promise nobody awaits or catches swallows its error — exactly the
      // failure mode that makes background tracking unreliable.
      '@typescript-eslint/no-floating-promises': 'error',
      // An async function passed where a void callback is expected (onPress,
      // useEffect) loses its rejection.
      '@typescript-eslint/no-misused-promises': ['error', { checksVoidReturn: { attributes: false } }],
      '@typescript-eslint/await-thenable': 'error',
      // A new value in a union (a MotionState, an event name) must be handled by
      // every switch over it.
      '@typescript-eslint/switch-exhaustiveness-check': [
        'error',
        { considerDefaultExhaustiveForUnions: true },
      ],
      '@typescript-eslint/no-unnecessary-type-assertion': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },

  {
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
      'import/no-cycle': 'error',
      // The library warns through console.warn on misconfiguration by design.
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      eqeqeq: ['error', 'smart'],
      // The public API is imported as its default export under the same name as
      // the exported class (`import BackgroundGeolocation from ...`), which is
      // the documented usage. That is deliberate, not a mistake.
      'import/no-named-as-default': 'off',
      // types.ts pairs a `const X = {...} as const` value with an `export type X`
      // of the same name on purpose — an enum that survives isolatedModules.
      // TypeScript keeps value and type in separate namespaces; this is valid.
      '@typescript-eslint/no-redeclare': 'off',
      // Named event payload types are declared as `interface E extends Base {}`
      // so each event has its own name in errors and docs. That is deliberate.
      '@typescript-eslint/no-empty-object-type': 'off',
    },
  },

  // Node scripts and config files.
  {
    files: ['**/*.config.js', '**/*.config.cjs', 'app.plugin.js', '**/scripts/**'],
    languageOptions: {
      globals: { require: 'readonly', module: 'writable', __dirname: 'readonly', process: 'readonly' },
    },
    rules: { 'no-console': 'off' },
  },

  // The example app is a demo: it logs freely (on-screen log, headless task).
  {
    files: ['example/**'],
    rules: { 'no-console': 'off' },
  },

  prettierConfig,
]);
