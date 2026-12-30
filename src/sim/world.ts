import { hash2, nextRng } from "./rng.ts";
import {
  BIOME_DEEP,
  BIOME_FOREST,
  BIOME_GRASS,
  BIOME_ROCK,
  BIOME_SAND,
  BIOME_SNOW,
  BIOME_WATER,
  DAYS_PER_SEASON,
  FOUNDER_COUNT,
  FORMAT_VERSION,
  STEPS_PER_DAY,
  WORLD_SIZE,
  type Agent,
  type LogEvent,
  type Policy,
  type SaveBlob,
  type World,
} from "./types.ts";

export type { Policy, SaveBlob, World };

const NAMES = [
  "Ada",
  "Ivo",
  "Nia",
  "Sol",
  "Ren",
  "Kai",
  "Mara",
  "Theo",
  "Luz",
  "Omar",
  "Yara",
  "Ellis",
  "Noor",
  "Sable",
  "Pim",
  "Hana",
];

const DIRS = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
] as const;

export function seasonIndex(step: number): number {
  const day = Math.floor(step / STEPS_PER_DAY);
  return Math.floor(day / DAYS_PER_SEASON) % 4;
}

export function seasonName(step: number): string {
  return ["Spring", "Summer", "Autumn", "Winter"][seasonIndex(step)] ?? "Spring";
}

export function hourOfDay(step: number): number {
  const morning = (step + 40) % STEPS_PER_DAY;
  return Math.floor((morning / STEPS_PER_DAY) * 24);
}

export function dayNumber(step: number): number {
  return Math.floor(step / STEPS_PER_DAY) + 1;
}

export function isWalkable(biome: number): boolean {
  return biome >= BIOME_SAND;
}

export function livingCount(world: World): number {
  let n = 0;
  for (const agent of world.agents) if (agent.alive) n += 1;
  return n;
}

function roll(world: World): number {
  const next = nextRng(world.rng);
  world.rng = next.state;
  return next.value;
}

function fade(t: number): number {
  return t * t * (3 - 2 * t);
}

function valueNoise(seed: number, x: number, y: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const tx = fade(x - x0);
  const ty = fade(y - y0);
  const v00 = (hash2(seed, x0, y0) & 255) / 255;
  const v10 = (hash2(seed, x0 + 1, y0) & 255) / 255;
  const v01 = (hash2(seed, x0, y0 + 1) & 255) / 255;
  const v11 = (hash2(seed, x0 + 1, y0 + 1) & 255) / 255;
  const a = v00 + (v10 - v00) * tx;
  const b = v01 + (v11 - v01) * tx;
  return a + (b - a) * ty;
}

function fbm(seed: number, x: number, y: number): number {
  let amp = 0.5;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < 4; i += 1) {
    sum += amp * valueNoise(seed + i * 101, x * freq, y * freq);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

function biomeAt(elevation: number, moisture: number): number {
  if (elevation < 0.34) return BIOME_DEEP;
  if (elevation < 0.42) return BIOME_WATER;
  if (elevation < 0.47) return BIOME_SAND;
  if (elevation > 0.86) return moisture < 0.45 ? BIOME_SNOW : BIOME_ROCK;
  if (elevation > 0.74) return BIOME_ROCK;
  if (moisture > 0.56 && elevation < 0.7) return BIOME_FOREST;
  return BIOME_GRASS;
}

function idx(size: number, x: number, y: number): number {
  return y * size + x;
}

function inBounds(size: number, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < size && y < size;
}

function adjacentWater(world: World, x: number, y: number): boolean {
  for (const [dx, dy] of DIRS) {
    const nx = x + dx;
    const ny = y + dy;
    if (!inBounds(world.size, nx, ny)) continue;
    const biome = world.biome[idx(world.size, nx, ny)] ?? 0;
    if (biome === BIOME_WATER || biome === BIOME_DEEP) return true;
  }
  return false;
}

function rebuildShores(world: World): void {
  const shores: number[] = [];
  const size = world.size;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const biome = world.biome[idx(size, x, y)] ?? 0;
      if (!isWalkable(biome)) continue;
      if (adjacentWater(world, x, y)) shores.push(idx(size, x, y));
    }
  }
  world.shores = shores;
}

function stampDisk(
  world: World,
  cx: number,
  cy: number,
  radius: number,
  biome: number,
  elevation: number,
  food: number,
): void {
  const size = world.size;
  const r2 = radius * radius;
  for (let y = cy - radius; y <= cy + radius; y += 1) {
    for (let x = cx - radius; x <= cx + radius; x += 1) {
      if (!inBounds(size, x, y)) continue;
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy > r2) continue;
      const i = idx(size, x, y);
      world.biome[i] = biome;
      world.elevation[i] = elevation;
      if (food > 0) world.food[i] = food;
      if (biome === BIOME_FOREST) world.wood[i] = 120;
    }
  }
}

export function createWorld(seed: number, policy: Policy = "survival"): World {
  const size = WORLD_SIZE;
  const cells = size * size;
  const world: World = {
    version: FORMAT_VERSION,
    seed: seed >>> 0,
    size,
    step: 0,
    rng: (seed >>> 0) || 1,
    policy,
    elevation: new Uint8Array(cells),
    moisture: new Uint8Array(cells),
    biome: new Uint8Array(cells),
    food: new Uint8Array(cells),
    wood: new Uint8Array(cells),
    shores: [],
    agents: [],
    deaths: 0,
    log: [],
    popHistory: [],
  };

  let water = 0;
  let walkable = 0;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const nx = x / size;
      const ny = y / size;
      const elev = fbm(seed, nx * 4.2, ny * 4.2);
      const moist = fbm(seed + 9001, nx * 5.1 + 2, ny * 5.1 + 4);
      const biome = biomeAt(elev, moist);
      const i = idx(size, x, y);
      world.elevation[i] = Math.max(0, Math.min(255, Math.round(elev * 255)));
      world.moisture[i] = Math.max(0, Math.min(255, Math.round(moist * 255)));
      world.biome[i] = biome;
      if (biome === BIOME_WATER || biome === BIOME_DEEP) water += 1;
      if (isWalkable(biome)) walkable += 1;
      if (biome === BIOME_FOREST) {
        world.food[i] = 50 + (hash2(seed, x, y) % 70);
        world.wood[i] = 90 + (hash2(seed, y, x) % 100);
      } else if (biome === BIOME_GRASS) {
        world.food[i] = 12 + (hash2(seed, x, y) % 40);
      }
    }
  }

  const mid = (size / 2) | 0;
  if (water < 80) stampDisk(world, mid, mid + 8, 7, BIOME_WATER, 90, 0);
  if (walkable < 80) stampDisk(world, mid, mid - 6, 10, BIOME_GRASS, 140, 40);
  rebuildShores(world);

  const order = NAMES.slice();
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = Math.floor(roll(world) * (i + 1));
    const swap = order[i]!;
    order[i] = order[j]!;
    order[j] = swap;
  }

  const spots = world.shores.length > 0 ? world.shores : walkableIndexes(world);
  for (let n = 0; n < FOUNDER_COUNT; n += 1) {
    const spot = spots[Math.floor(roll(world) * spots.length)] ?? idx(size, mid, mid);
    const agent: Agent = {
      id: n + 1,
      name: order[n % order.length] ?? `Founder ${n + 1}`,
      x: spot % size,
      y: (spot / size) | 0,
      hunger: 12 + roll(world) * 22,
      thirst: 10 + roll(world) * 20,
      energy: 70 + roll(world) * 30,
      health: 92 + roll(world) * 8,
      ageDays: 18 + Math.floor(roll(world) * 12),
      alive: true,
      facing: Math.floor(roll(world) * 4),
      action: "arrive",
    };
    if (!isWalkable(world.biome[idx(size, agent.x, agent.y)] ?? 0)) {
      const fallback = walkableIndexes(world)[0];
      if (fallback !== undefined) {
        agent.x = fallback % size;
        agent.y = (fallback / size) | 0;
      }
    }
    world.agents.push(agent);
  }

  world.log.push({ step: 0, text: `${FOUNDER_COUNT} founders enter an empty valley.` });
  world.popHistory.push(FOUNDER_COUNT);
  return world;
}

function walkableIndexes(world: World): number[] {
  const out: number[] = [];
  for (let i = 0; i < world.biome.length; i += 1) {
    if (isWalkable(world.biome[i] ?? 0)) out.push(i);
  }
  if (out.length === 0) out.push(0);
  return out;
}

function pushLog(world: World, text: string): void {
  const event: LogEvent = { step: world.step, text };
  world.log.push(event);
  if (world.log.length > 28) world.log.shift();
}

function nearestShore(world: World, x: number, y: number): { x: number; y: number } | null {
  let best = -1;
  let bestD = Infinity;
  for (const spot of world.shores) {
    const sx = spot % world.size;
    const sy = (spot / world.size) | 0;
    const d = (sx - x) * (sx - x) + (sy - y) * (sy - y);
    if (d < bestD) {
      bestD = d;
      best = spot;
    }
  }
  if (best < 0) return null;
  return { x: best % world.size, y: (best / world.size) | 0 };
}

function nearestFood(world: World, x: number, y: number): { x: number; y: number } | null {
  const radius = 14;
  let bestD = Infinity;
  let bx = -1;
  let by = -1;
  for (let dy = -radius; dy <= radius; dy += 1) {
    const yy = y + dy;
    if (yy < 0 || yy >= world.size) continue;
    for (let dx = -radius; dx <= radius; dx += 1) {
      const xx = x + dx;
      if (xx < 0 || xx >= world.size) continue;
      const food = world.food[idx(world.size, xx, yy)] ?? 0;
      if (food < 14) continue;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        bx = xx;
        by = yy;
      }
    }
  }
  if (bx < 0) return null;
  return { x: bx, y: by };
}

function tryStep(world: World, x: number, y: number, dx: number, dy: number): { x: number; y: number } | null {
  const nx = x + dx;
  const ny = y + dy;
  if (!inBounds(world.size, nx, ny)) return null;
  if (!isWalkable(world.biome[idx(world.size, nx, ny)] ?? 0)) return null;
  return { x: nx, y: ny };
}

function moveToward(world: World, agent: Agent, tx: number, ty: number): boolean {
  const dx = Math.sign(tx - agent.x);
  const dy = Math.sign(ty - agent.y);
  const preferX = Math.abs(tx - agent.x) >= Math.abs(ty - agent.y);
  const first = preferX ? tryStep(world, agent.x, agent.y, dx, 0) : tryStep(world, agent.x, agent.y, 0, dy);
  const second = preferX ? tryStep(world, agent.x, agent.y, 0, dy) : tryStep(world, agent.x, agent.y, dx, 0);
  const next = first ?? second;
  if (!next) return false;
  if (next.x > agent.x) agent.facing = 1;
  else if (next.x < agent.x) agent.facing = 3;
  else if (next.y > agent.y) agent.facing = 2;
  else if (next.y < agent.y) agent.facing = 0;
  agent.x = next.x;
  agent.y = next.y;
  return true;
}

function wander(world: World, agent: Agent): void {
  const start = Math.floor(roll(world) * 4);
  for (let i = 0; i < 4; i += 1) {
    const [dx, dy] = DIRS[(start + i) % 4]!;
    const next = tryStep(world, agent.x, agent.y, dx, dy);
    if (!next) continue;
    agent.facing = (start + i) % 4;
    agent.x = next.x;
    agent.y = next.y;
    agent.action = "wander";
    return;
  }
  agent.action = "wait";
}

function actSurvival(world: World, agent: Agent): boolean {
  const here = idx(world.size, agent.x, agent.y);
  const foodHere = world.food[here] ?? 0;
  if (agent.thirst >= 46 && adjacentWater(world, agent.x, agent.y)) {
    agent.thirst = Math.max(0, agent.thirst - 24);
    agent.action = "drink";
    return false;
  }
  if (agent.hunger >= 38 && foodHere > 0) {
    const bite = Math.min(foodHere, 16);
    world.food[here] = foodHere - bite;
    agent.hunger = Math.max(0, agent.hunger - bite * 1.15);
    agent.action = "eat";
    return false;
  }
  if (agent.thirst >= 52) {
    const shore = nearestShore(world, agent.x, agent.y);
    agent.action = "seek water";
    if (shore) moveToward(world, agent, shore.x, shore.y);
    else wander(world, agent);
    return true;
  }
  if (agent.hunger >= 46) {
    const food = nearestFood(world, agent.x, agent.y);
    agent.action = "seek food";
    if (food) moveToward(world, agent, food.x, food.y);
    else wander(world, agent);
    return true;
  }
  if (agent.energy < 22) {
    agent.action = "rest";
    return false;
  }
  wander(world, agent);
  return agent.action === "wander";
}

function actWander(world: World, agent: Agent): boolean {
  const here = idx(world.size, agent.x, agent.y);
  const foodHere = world.food[here] ?? 0;
  const chance = roll(world);
  if (chance < 0.18 && foodHere > 0 && agent.hunger > 25) {
    const bite = Math.min(foodHere, 10);
    world.food[here] = foodHere - bite;
    agent.hunger = Math.max(0, agent.hunger - bite);
    agent.action = "eat";
    return false;
  }
  if (chance < 0.32 && adjacentWater(world, agent.x, agent.y) && agent.thirst > 25) {
    agent.thirst = Math.max(0, agent.thirst - 16);
    agent.action = "drink";
    return false;
  }
  wander(world, agent);
  return agent.action === "wander";
}

function regrow(world: World): void {
  const winter = seasonIndex(world.step) === 3;
  const stride = 19;
  let i = world.step % stride;
  while (i < world.food.length) {
    const biome = world.biome[i] ?? 0;
    if (biome === BIOME_GRASS || biome === BIOME_FOREST) {
      const cap = biome === BIOME_FOREST ? 150 : 72;
      const food = world.food[i] ?? 0;
      if (food < cap && (!winter || world.step % 2 === 0)) {
        world.food[i] = Math.min(255, food + 1);
      }
    }
    i += stride;
  }
}

function tickAgent(world: World, agent: Agent, moved: boolean): void {
  const winter = seasonIndex(world.step) === 3;
  agent.thirst = Math.min(100, agent.thirst + 0.34);
  agent.hunger = Math.min(100, agent.hunger + (winter ? 0.28 : 0.2));
  if (moved) agent.energy = Math.max(0, agent.energy - (winter ? 0.7 : 0.45));
  else agent.energy = Math.min(100, agent.energy + 1.15);
  if (agent.thirst > 90 || agent.hunger > 90) agent.health -= agent.thirst > 96 || agent.hunger > 96 ? 1.4 : 0.7;
  else if (agent.thirst < 65 && agent.hunger < 65) agent.health = Math.min(100, agent.health + 0.12);
  agent.health = Math.max(0, agent.health);
  if (world.step % STEPS_PER_DAY === 0) agent.ageDays += 1;
  if (agent.health <= 0) {
    agent.alive = false;
    agent.health = 0;
    agent.action = "died";
    world.deaths += 1;
    const cause = agent.thirst >= agent.hunger ? "thirst" : "hunger";
    pushLog(world, `${agent.name} died of ${cause} on day ${dayNumber(world.step)}.`);
  }
}

export function stepWorld(world: World): void {
  world.step += 1;
  regrow(world);
  for (const agent of world.agents) {
    if (!agent.alive) continue;
    const moved = world.policy === "wander" ? actWander(world, agent) : actSurvival(world, agent);
    tickAgent(world, agent, moved);
  }
  if (world.step % 20 === 0) {
    world.popHistory.push(livingCount(world));
    if (world.popHistory.length > 160) world.popHistory.shift();
  }
}

export function temperatureC(world: World, x: number, y: number): number {
  const bases = [13, 26, 11, -2];
  const base = bases[seasonIndex(world.step)] ?? 12;
  const elev = (world.elevation[idx(world.size, x, y)] ?? 128) / 255;
  const hour = hourOfDay(world.step);
  const night = Math.max(0, -Math.cos(((hour - 12) / 12) * Math.PI));
  return Math.round(base + (1 - elev) * 6 - night * 7);
}

export function biomeLabel(biome: number): string {
  return ["deep water", "water", "sand", "grass", "forest", "rock", "snow"][biome] ?? "unknown";
}

export function digest(world: World): number {
  let h = (world.rng ^ Math.imul(world.step + 1, 2246822519) ^ world.seed) >>> 0;
  for (const agent of world.agents) {
    h ^= Math.imul(agent.x + 3, 374761393) ^ Math.imul(agent.y + 7, 668265263);
    h ^= agent.alive ? Math.round(agent.health * 10) : 0x9e3779b9;
    h = Math.imul(h ^ (h >>> 16), 2246822519) >>> 0;
  }
  for (let i = 0; i < world.food.length; i += 17) {
    h ^= (world.food[i] ?? 0) << (i % 24);
  }
  return h >>> 0;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin);
}

function base64ToBytes(value: string, expected: number): Uint8Array {
  const bin = atob(value);
  if (bin.length !== expected) throw new Error("checkpoint size mismatch");
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

export function serializeWorld(world: World): SaveBlob {
  return {
    version: FORMAT_VERSION,
    seed: world.seed,
    size: world.size,
    step: world.step,
    rng: world.rng,
    policy: world.policy,
    elevation: bytesToBase64(world.elevation),
    moisture: bytesToBase64(world.moisture),
    biome: bytesToBase64(world.biome),
    food: bytesToBase64(world.food),
    wood: bytesToBase64(world.wood),
    agents: world.agents.map((agent) => ({ ...agent })),
    deaths: world.deaths,
    log: world.log.slice(),
    popHistory: world.popHistory.slice(),
  };
}

export function deserializeWorld(blob: SaveBlob): World {
  if (blob.version !== FORMAT_VERSION || blob.size !== WORLD_SIZE) {
    throw new Error("unsupported checkpoint");
  }
  const cells = blob.size * blob.size;
  const world: World = {
    version: FORMAT_VERSION,
    seed: blob.seed >>> 0,
    size: blob.size,
    step: blob.step,
    rng: blob.rng >>> 0,
    policy: blob.policy === "wander" ? "wander" : "survival",
    elevation: base64ToBytes(blob.elevation, cells),
    moisture: base64ToBytes(blob.moisture, cells),
    biome: base64ToBytes(blob.biome, cells),
    food: base64ToBytes(blob.food, cells),
    wood: base64ToBytes(blob.wood, cells),
    shores: [],
    agents: blob.agents.map((agent) => ({ ...agent })),
    deaths: blob.deaths,
    log: blob.log.slice(-28),
    popHistory: blob.popHistory.slice(-160),
  };
  rebuildShores(world);
  return world;
}

export function isRaining(world: World): boolean {
  const day = Math.floor(world.step / STEPS_PER_DAY);
  return hash2(world.seed, day, 77) % 6 === 0;
}
