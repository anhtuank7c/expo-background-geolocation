## What and why

<!-- What this changes and the problem it solves. Link the issue: Fixes #123 -->

## How it was tested

- [ ] `npm run check` passes (typecheck, ESLint, Prettier)
- [ ] Android built (`cd example && npx expo run:android`):
- [ ] iOS built (`cd example && npx expo run:ios`):
- [ ] Driven on a real device (what the device did, what events arrived):

<!-- If you could not build or test a platform, say so here. "Not tested on iOS" is fine and expected. -->

## Checklist

- [ ] `CHANGELOG.md` updated under **Unreleased** (if users would notice the change)
- [ ] Docs updated in both languages, or noted below which one is missing
- [ ] If this touches `MotionStateMachine`, both the Kotlin and Swift twins changed together
- [ ] If this adds a config option, it is in `src/types.ts`, `Config.kt`, `Config.swift` and `docs/parity.md`
- [ ] Public API change (exports, config keys, event payloads) described below
