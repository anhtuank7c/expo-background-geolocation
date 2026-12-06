# Diagrams

`expo-background-geolocation.drawio` — a single multi-page [draw.io](https://app.diagrams.net)
file. Open it at app.diagrams.net, in the desktop app, or with the VS Code draw.io
extension.

| Page | Shows | Referenced from |
|---|---|---|
| **Layer architecture** | The six layers, both platforms side by side, and the four invariants | `docs/architecture.md` |
| **Motion state machine** | STOPPED / MOVING / STATIONARY, the per-fix pipeline, the elasticity curve | `docs/state-machine.md` |
| **Android process lifecycle** | The wake-up path, process death, and the `ACCESS_BACKGROUND_LOCATION` gate that can kill tracking | `docs/flows.md` §1, §4 |
| **iOS tiered strategy** | Which CoreLocation API per deployment target, `CLServiceSession` and `CLMonitor` traps, force-quit reality | `docs/architecture.md`, `docs/platform-compliance.md` |
| **Sync pipeline** | fix → gate → odometer → SQLite → claim → POST → delete/release | `docs/flows.md` §5 |
| **Geofence paging** | The unimplemented "infinite geofencing" design | `docs/parity.md`, `docs/flows.md` §6 |
| **Permission flow** | Android's two prompts in their required order; iOS's single call | `docs/flows.md` §7 |

## Regenerating

The `.drawio` is generated, so layout stays consistent and ids never collide:

```sh
python3 generate.py
```

`drawio.py` is a ~100-line mxGraph builder; `generate.py` declares the pages.

For **structural** changes (new nodes, new edges) edit `generate.py` and regenerate. For
**cosmetic** tweaks it is fine to edit the `.drawio` directly in draw.io — but fold the
change back into `generate.py`, or the next regeneration will drop it.

The generator is checked for well-formed XML, unique ids, resolvable edge endpoints,
in-bounds geometry and non-overlapping shapes. It has **not** been opened in draw.io from
this repo's CI, so if a page looks wrong visually, fix the coordinates in `generate.py`.
