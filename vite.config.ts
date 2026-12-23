import {defineConfig} from 'vite-plus'

// Upstream Humanoit code keeps its own dense style; fmt and lint skip it.
// bench/task/ is the upstream-style script whose length the bench reports as is.
const UPSTREAM = ['scripts/audit/**', 'scripts/licenses.mjs', 'scripts/package-audit.mjs', 'bench/task/**']
const ENGINE_FMT_IGNORE = [
  'packages/engine/*.*',
  'packages/engine/public/**',
  'packages/engine/test/**',
  'packages/engine/src/**/*.json',
  'packages/engine/shipped/**',
  // Third-party TypeScript (AnyHair, Apache-2.0).
  'packages/engine/src/hair-studio/alembicExport.ts',
  'packages/engine/src/hair-studio/types.ts',
]
const ENGINE_LINT_IGNORE = [
  'packages/engine/*.*',
  'packages/engine/{public,shipped,test}/**',
  // Worker entry points: they need the WebWorker library, which only tsconfig.worker.json sets, and lint reads
  // tsconfig.json. `vp run typecheck` checks them.
  'packages/engine/src/**/*-worker.ts',
  'packages/engine/src/hair-studio/locks/worker.ts',
  // Third-party TypeScript (AnyHair, Apache-2.0).
  'packages/engine/src/hair-studio/alembicExport.ts',
  'packages/engine/src/hair-studio/types.ts',
]
// The pins, recipes and catalogs are compared byte for byte.
const SETUP_DATA = ['packages/setup/**/*.json']
const GENERATED = [
  '**/dist/**',
  '**/node_modules/**',
  '**/output/**',
  '**/routeTree.gen.ts',
  'pnpm-lock.yaml',
  'bench/results.json',
  'apps/server/src/commands.json',
  'apps/server/src/catalog.json',
]

// Tasks read the user's assets, EXH_HOME, Chrome and the GPU, none of which Vite Task
// can fingerprint, so only the pure checks are cached.
const live = (command: string) => ({command, cache: false})

export default defineConfig({
  run: {
    tasks: {
      // The packages that import packages/setup check against its emitted declarations, so those come first.
      typecheck: 'tsc -b packages/setup/tsconfig.numeric.json && vp run -r typecheck && tsc -p scripts',
      test: {command: 'vp run test:scripts && vp run -r test', cache: false},
      'test:scripts': live('vp test run --dir scripts/test --testTimeout 30000'),
      'test:public': {
        command:
          'vp run test:scripts && vp run --filter @exhuman/engine test:public && vp run --filter exhuman --filter @exhuman/contracts --filter @exhuman/setup --filter @exhuman/web test',
        cache: false,
      },
      'test:exh': live('vp run --filter exhuman test:exh'),
      'test:ui': live('vp run --filter exhuman test:ui'),
      build: 'vp run --filter @exhuman/engine --filter @exhuman/web build',
      bench: live('vp run --filter @exhuman/bench bench'),
      'golden:capture': live('node scripts/golden/golden.ts capture'),
      'golden:check': live('node scripts/golden/golden.ts check'),
      'readme:builtin': live('node scripts/readme/builtin.ts'),
      'commands:generate': live('node scripts/commands.ts'),
      'check:specifiers': live('node scripts/specifiers/check.mjs'),
      'licenses:check': 'node scripts/licenses.mjs --check',
      'licenses:generate': live('node scripts/licenses.mjs'),
      'assets:audit': live('node scripts/package-audit.mjs'),
      'assets:snapshot': live('node scripts/package-audit.mjs snapshot'),
      'dev:env': live('node scripts/dev-env.mjs'),
      exh: live('node apps/server/bin/exh.mjs'),
      changeset: live('vp exec changeset'),
      version: live('vp exec changeset version && vp install --lockfile-only && vp fmt'),
      release: live('node scripts/release.ts'),
    },
  },
  fmt: {
    // The house style of the exhuman TypeScript (apps/, bench/, scripts/).
    printWidth: 120,
    singleQuote: true,
    semi: false,
    bracketSpacing: false,
    arrowParens: 'avoid',
    trailingComma: 'all',
    ignorePatterns: [...ENGINE_FMT_IGNORE, ...SETUP_DATA, ...UPSTREAM, ...GENERATED, '**/*.md'],
  },
  lint: {
    ignorePatterns: [...ENGINE_LINT_IGNORE, ...UPSTREAM, ...GENERATED],
    jsPlugins: [{name: 'vite-plus', specifier: 'vite-plus/oxlint-plugin'}],
    // A rule is an error or it is off: warnings fail nothing, so nobody fixes them.
    categories: {correctness: 'error'},
    rules: {
      'vite-plus/prefer-vite-plus-imports': 'error',
      // Off: every report here was deliberate code, not a mistake. Page functions are
      // serialized, so shared helpers travel as source and are rebuilt with eval.
      'eslint/no-eval': 'off',
      // Off: values are stringified on purpose for feeds, tables and form defaults.
      'typescript/no-base-to-string': 'off',
      'typescript/restrict-template-expressions': 'off',
    },
    overrides: [
      {
        files: ['packages/engine/src/**'],
        rules: {
          // `const {name, ...rest} = item` leaves a field out. A callback may name what it is given.
          'eslint/no-unused-vars': ['error', {argsIgnorePattern: '^_', ignoreRestSiblings: true}],
          // Off: the engine's modules are functions that return records of closures. None of them reads `this`,
          // so they may be taken out of their record.
          'typescript/unbound-method': 'off',
          // Off: older projects lack fields that the types of a current one promise, so defaults are needed.
          'typescript/no-useless-default-assignment': 'off',
          // Off: a list of known length is allocated once in the solvers.
          'unicorn/no-new-array': 'off',
          // Off: names from files are searched for control characters on purpose.
          'eslint/no-control-regex': 'off',
        },
      },
      {
        // The contracts and the new UI are written to stricter rules than the code they replace.
        files: [
          'packages/contracts/**',
          'packages/setup/**',
          'apps/web/**',
          'apps/server/src/rpc/**',
          'packages/engine/src/host/**',
        ],
        plugins: ['eslint', 'oxc', 'react', 'typescript', 'unicorn'],
        rules: {
          'oxc/no-accumulating-spread': 'error',
          'react/memo-dependencies': 'error',
          'react/purity': 'error',
          'react/refs': 'error',
          'react/exhaustive-effect-dependencies': 'error',
          'react/set-state-in-effect': 'error',
          'react/immutability': 'error',
          'react/no-array-index-key': 'error',
          'react/no-unstable-nested-components': 'error',
          'react/static-components': 'error',
          'react/rules-of-hooks': 'error',
          'typescript/no-explicit-any': 'error',
          'typescript/ban-ts-comment': 'error',
          'typescript/no-extraneous-class': 'error',
          'eslint/no-empty-pattern': 'error',
          'eslint/no-new': 'error',
          'eslint/no-unused-vars': [
            'error',
            {argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_'},
          ],
          'eslint/no-unsafe-optional-chaining': 'error',
          'eslint/no-unneeded-ternary': 'error',
          'unicorn/no-useless-spread': 'error',
          'unicorn/no-useless-fallback-in-spread': 'error',
        },
      },
    ],
    options: {typeAware: true, typeCheck: true},
  },
  staged: {
    // Opt-in pre-commit hook (`vp config` installs it; see AGENTS.md).
    '*': 'vp check --fix',
  },
})
