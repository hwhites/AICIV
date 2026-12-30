# AICIV

A persistent artificial-life experiment. The laws of a small wilderness are programmed. Civilization is not.

Phase 1 is in place:

- Seeded 96×96 terrain (elevation, moisture, water, forest, food, wood)
- A pure fixed-step engine: `createWorld(seed)` then `stepWorld(world)`
- Twelve founders with hunger, thirst, energy, and health
- Two minds for comparison: survival rules, and aimless wandering
- Deterministic replay from a seed, plus a checkpoint that round-trips
- An observer: pan, zoom, inspect a person, pause, step, change speed

Extinction is a valid result. There is no action named “build a house.”

Neon is not connected yet. The world currently stays on the device that is watching it. The next step is durable storage: worlds, checkpoints, and an event log, with the browser remaining a viewer rather than the authority.

## Engine

`src/sim/world.ts` is the simulation. It does not import the UI. The same step function is what a later scheduled runner should call.

```ts
import { createWorld, stepWorld, digest } from "./src/sim/world.ts";

const world = createWorld(18421, "survival");
stepWorld(world);
digest(world);
```

Tests: `node --experimental-strip-types --test src/sim/engine.test.ts`
