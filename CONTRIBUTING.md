# Contributing

Thanks for helping. Issues and pull requests can be written in English or Vietnamese.

## Project status — please read first

This repository is a **scaffold**. The TypeScript layer compiles under `tsc --strict`, but the
Kotlin and Swift have **never been through a compiler**, and nothing has run on a device. Expect
compile errors on the first `expo run:android` / `expo run:ios`; fixing them is the current work,
not a regression. Please do not describe the library as working, tested or production-ready in code,
docs or commit messages until the target you touched has actually built and run. See the
[build status in the README](README.md).

## Reporting a bug

Use the [bug report form](https://github.com/anhtuank7c/expo-background-geolocation/issues/new?template=bug_report.yml).
A report that can be reproduced gets fixed first, so please include:

- versions of `expo-background-geolocation`, Expo SDK and React Native (`npx expo --version`,
  `npm ls expo-background-geolocation`)
- platform and OS version, device or simulator, and whether it is a development or release build
  (this library cannot run in Expo Go)
- the smallest code that shows the problem, ideally a change to [`example/`](example)
- for tracking or battery issues: a timeline of what the device did (walked, stood still,
  backgrounded, force-quit) against what events arrived, with `debug: true` and `logLevel: 5`

Security issues: see [SECURITY.md](SECURITY.md) instead of opening a public issue.

## Development setup

Requirements: Node 20 or later, npm 10 or later. A development build is required to run the example
(the module has native code), so Android Studio or Xcode is needed on top of the JS toolchain.

```bash
git clone https://github.com/anhtuank7c/expo-background-geolocation.git
cd expo-background-geolocation
npm install            # also installs the pre-commit hook (husky)
npm run check          # typecheck + ESLint + Prettier
```

The package source is in `src/`. The example app imports it directly from `../src` through Metro, so
a TypeScript change shows up after a reload with no build step. Running the native side:

```bash
cd example
npx expo run:android   # first real Kotlin compile
npx expo run:ios       # first real Swift compile (needs a Mac)
```

The native toolchain is not available in every environment. If you cannot build a platform, say so
in the pull request rather than claiming it builds.

## Before opening a pull request

```bash
npm run check          # typecheck (package, plugin, example), ESLint, Prettier check
```

The pre-commit hook runs ESLint and Prettier on staged files and then the typecheck. CI runs
`npm run check` and a package build on every pull request.

## Architecture invariants

These are described in full in [`CLAUDE.md`](CLAUDE.md) and [`docs/architecture.md`](docs/architecture.md).
The two that most often trip up a change:

1. **No tracking logic in the Expo module files.** `BackgroundGeolocationModule.{kt,swift}` are
   declarative façades, created and destroyed with the React context. All orchestration lives in
   the `TrackingController` singleton; durable state lives in SharedPreferences/UserDefaults and
   SQLite. Never hold durable state on the module.
2. **The two state machines are twins.** `MotionStateMachine.kt` and `MotionStateMachine.swift` are
   line-for-line comparable on purpose. **Change both in the same commit, or neither.** They take an
   injectable clock and touch no platform APIs, so add unit tests there first.

## Pull requests

- One topic per pull request. Refactors and behavior changes in separate pull requests.
- Commit messages: imperative mood, short subject line.
- Adding a config option is additive and touches four places: `src/types.ts`, `android/.../Config.kt`,
  `ios/Config.swift` and `docs/parity.md`. A pull request that adds one and misses a place is incomplete.
- Update `CHANGELOG.md` under **Unreleased** for any change a user of the package would notice.
- Update both language versions of a document you change (`<name>.md` and `<name>.vi.md`,
  `README.md` and `README.vi.md`). If you only write one language, say so in the pull request and the
  other will be added before merge.
- A change to the public API (exports of `src/index.ts`, config keys, event payloads) needs a note on
  compatibility in the pull request description.
- Diagrams are generated from `diagrams/*.drawio` — edit the source, do not hand-edit exported images.

## Releasing (maintainers)

Do **not** publish to npm until both native targets build and the library has been exercised on a
real device. When that day comes:

1. Move the **Unreleased** entries in `CHANGELOG.md` under a new version heading.
2. `npm version <patch|minor|major>`: updates `package.json` and creates the `vX.Y.Z` tag.
3. `git push --follow-tags`.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
