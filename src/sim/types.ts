export const WORLD_SIZE = 96;
export const STEPS_PER_DAY = 120;
export const DAYS_PER_SEASON = 30;
export const FOUNDER_COUNT = 12;
export const FORMAT_VERSION = 1;

export const BIOME_DEEP = 0;
export const BIOME_WATER = 1;
export const BIOME_SAND = 2;
export const BIOME_GRASS = 3;
export const BIOME_FOREST = 4;
export const BIOME_ROCK = 5;
export const BIOME_SNOW = 6;

export type Policy = "survival" | "wander";

export type Agent = {
  id: number;
  name: string;
  x: number;
  y: number;
  hunger: number;
  thirst: number;
  energy: number;
  health: number;
  ageDays: number;
  alive: boolean;
  facing: number;
  action: string;
};

export type LogEvent = {
  step: number;
  text: string;
};

export type World = {
  version: number;
  seed: number;
  size: number;
  step: number;
  rng: number;
  policy: Policy;
  elevation: Uint8Array;
  moisture: Uint8Array;
  biome: Uint8Array;
  food: Uint8Array;
  wood: Uint8Array;
  shores: number[];
  agents: Agent[];
  deaths: number;
  log: LogEvent[];
  popHistory: number[];
};

export type SaveBlob = {
  version: number;
  seed: number;
  size: number;
  step: number;
  rng: number;
  policy: Policy;
  elevation: string;
  moisture: string;
  biome: string;
  food: string;
  wood: string;
  agents: Agent[];
  deaths: number;
  log: LogEvent[];
  popHistory: number[];
};
