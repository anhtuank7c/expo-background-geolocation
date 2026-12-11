# Documentation

> 🌐 **English** · [Tiếng Việt](README.vi.md)

Every document exists in English and Vietnamese. English is the primary version; the `*.vi.md` file
beside it is a secondary translation.

| Document | Contents | VI |
| --- | --- | --- |
| [Integration guide](integration.md) | Install, plugin config and opt-outs, permission flow and prominent disclosure, running the example, troubleshooting | [vi](integration.vi.md) |
| [Architecture](architecture.md) | The six layers, why the controller is a singleton, durable state, queue semantics, the four invariants | [vi](architecture.vi.md) |
| [Motion state machine](state-machine.md) | The core algorithm, the elasticity curve, and the iOS 17+ tiering | [vi](state-machine.vi.md) |
| [Operational flows](flows.md) | Cold start, start/stop, going stationary, waking, sync, geofences, permissions | [vi](flows.vi.md) |
| [Module reference](modules.md) | Every module and function, with what is unimplemented marked | [vi](modules.vi.md) |
| [Feature parity](parity.md) | Every commercial-SDK config option with a verdict, plus the anti-goals | [vi](parity.vi.md) |
| [Platform compliance](platform-compliance.md) | Play Console and App Review requirements, the version timeline, the release checklist | [vi](platform-compliance.vi.md) |
| [Running on a device](running-on-device.md) | Install the example on a physical Android / iOS device (iOS with a free Apple ID), and read results from the SQLite queue | [vi](running-on-device.vi.md) |
| [Roadmap](roadmap.md) | Implementation plan, Phase 0 and milestones 1–5 | [vi](roadmap.vi.md) |

See also [`CLAUDE.md`](../CLAUDE.md) at the repository root — the working agreement for Claude Code,
with the architecture invariants, the roadmap in priority order, and the anti-goals.

## Diagrams

The diagrams are a single multi-page draw.io document,
[`diagrams/expo-background-geolocation.drawio`](../diagrams/expo-background-geolocation.drawio). It
opens in [app.diagrams.net](https://app.diagrams.net), the draw.io desktop app, or the "Draw.io
Integration" extension for VS Code.

| Page | Diagram | Doc |
| --- | --- | --- |
| Layer architecture | The six layers, both platforms side by side, and the four invariants | [architecture](architecture.md) |
| Motion state machine | STOPPED / MOVING / STATIONARY, the per-fix pipeline, the elasticity curve | [state-machine](state-machine.md) |
| Android process lifecycle | The wake-up path, process death, and the `ACCESS_BACKGROUND_LOCATION` gate | [flows](flows.md) §1, §4 |
| iOS tiered strategy | Which CoreLocation API per deployment target, the `CLServiceSession` / `CLMonitor` traps | [architecture](architecture.md), [platform-compliance](platform-compliance.md) |
| Sync pipeline | fix → gate → odometer → SQLite → claim → POST → delete/release | [flows](flows.md) §5 |
| Geofence paging | The unimplemented "infinite geofencing" design | [parity](parity.md), [flows](flows.md) §6 |
| Permission flow | Android's two prompts in their required order; iOS's single call | [flows](flows.md) §7 |

The diagram source is the single source of truth. See [`diagrams/README.md`](../diagrams/README.md)
for how the pages map to the docs and how to regenerate them. Do not hand-edit exported images.
