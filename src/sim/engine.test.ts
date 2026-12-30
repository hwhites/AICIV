import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createWorld, digest, livingCount, serializeWorld, deserializeWorld, stepWorld, isWalkable } from "./world.ts";

describe("aiciv engine", () => {
  it("replays the same seed to the same digest", () => {
    const a = createWorld(42, "survival");
    const b = createWorld(42, "survival");
    for (let i = 0; i < 240; i += 1) {
      stepWorld(a);
      stepWorld(b);
    }
    assert.equal(digest(a), digest(b));
    assert.equal(a.step, 240);
  });

  it("keeps people off the water and food in range", () => {
    const world = createWorld(7, "survival");
    for (let i = 0; i < 80; i += 1) stepWorld(world);
    for (const agent of world.agents) {
      const biome = world.biome[agent.y * world.size + agent.x] ?? 0;
      assert.equal(isWalkable(biome), true);
      assert.ok(agent.hunger >= 0 && agent.hunger <= 100);
      assert.ok(agent.thirst >= 0 && agent.thirst <= 100);
    }
    for (const food of world.food) assert.ok(food <= 255);
  });

  it("round-trips a checkpoint", () => {
    const world = createWorld(99, "wander");
    stepWorld(world);
    const restored = deserializeWorld(serializeWorld(world));
    assert.equal(digest(restored), digest(world));
    assert.equal(livingCount(restored), livingCount(world));
  });

  it("lets a wander policy diverge from survival", () => {
    const survival = createWorld(1234, "survival");
    const wander = createWorld(1234, "wander");
    for (let i = 0; i < 60; i += 1) {
      stepWorld(survival);
      stepWorld(wander);
    }
    assert.notEqual(digest(survival), digest(wander));
  });
});
