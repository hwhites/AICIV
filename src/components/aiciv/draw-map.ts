import { hash2 } from "@/sim/rng";
import { hourOfDay, isRaining, type World } from "@/sim/world";

export type Camera = {
  x: number;
  y: number;
  zoom: number;
};

const BIOME_DEEP = 0;
const BIOME_WATER = 1;
const BIOME_SAND = 2;
const BIOME_GRASS = 3;
const BIOME_FOREST = 4;
const BIOME_ROCK = 5;
const BIOME_SNOW = 6;

const BIOME_COLOR = ["#16343a", "#2c6e78", "#c6ae78", "#5c8a46", "#2e5934", "#6e685e", "#d5dde2"];
const TUNIC = ["#c46b4a", "#d4a054", "#7ea36a", "#6ea8a0", "#c4899a", "#e4d2a4", "#8a7d4e", "#b08d57"];

function tileColor(biome: number): string {
  return BIOME_COLOR[biome] ?? "#5c8a46";
}

export function drawWorld(
  ctx: CanvasRenderingContext2D,
  world: World,
  cam: Camera,
  selectedId: number | null,
  width: number,
  height: number,
): void {
  ctx.fillStyle = "#10140e";
  ctx.fillRect(0, 0, width, height);

  const zoom = cam.zoom;
  const left = cam.x - width / 2 / zoom;
  const top = cam.y - height / 2 / zoom;
  const x0 = Math.max(0, Math.floor(left));
  const y0 = Math.max(0, Math.floor(top));
  const x1 = Math.min(world.size - 1, Math.floor(left + width / zoom) + 1);
  const y1 = Math.min(world.size - 1, Math.floor(top + height / zoom) + 1);
  const size = world.size;

  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const i = y * size + x;
      const biome = world.biome[i] ?? BIOME_GRASS;
      const px = (x - left) * zoom;
      const py = (y - top) * zoom;
      ctx.fillStyle = tileColor(biome);
      ctx.fillRect(px, py, zoom + 0.5, zoom + 0.5);
      const speckle = hash2(world.seed, x, y);
      if (biome === BIOME_GRASS || biome === BIOME_FOREST || biome === BIOME_SAND) {
        ctx.fillStyle = speckle % 2 === 0 ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.08)";
        ctx.fillRect(px + (speckle % 5), py + ((speckle >> 3) % 5), 2, 2);
      }
      if (biome === BIOME_WATER || biome === BIOME_DEEP) {
        const shift = (world.step + x) % 6;
        ctx.fillStyle = biome === BIOME_DEEP ? "rgba(180,220,220,0.08)" : "rgba(220,245,240,0.16)";
        ctx.fillRect(px, py + ((y + shift) % Math.max(3, zoom - 2)), zoom, 1.5);
      }
      if (biome === BIOME_FOREST && (world.wood[i] ?? 0) > 0) {
        const cx = px + zoom * 0.5;
        const cy = py + zoom * 0.42;
        ctx.fillStyle = "#214628";
        ctx.beginPath();
        ctx.arc(cx, cy, zoom * 0.28, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#3f7a48";
        ctx.beginPath();
        ctx.arc(cx - zoom * 0.08, cy - zoom * 0.06, zoom * 0.16, 0, Math.PI * 2);
        ctx.fill();
      }
      if ((biome === BIOME_GRASS || biome === BIOME_FOREST) && (world.food[i] ?? 0) > 22) {
        ctx.fillStyle = "#c45c4a";
        ctx.fillRect(px + zoom * 0.62, py + zoom * 0.62, Math.max(2, zoom * 0.12), Math.max(2, zoom * 0.12));
      }
      if (biome === BIOME_ROCK || biome === BIOME_SNOW) {
        ctx.fillStyle = biome === BIOME_SNOW ? "rgba(255,255,255,0.35)" : "rgba(0,0,0,0.18)";
        ctx.fillRect(px + 2, py + zoom * 0.45, zoom * 0.45, 2);
      }
    }
  }

  const sorted = world.agents.slice().sort((a, b) => a.y - b.y || a.x - b.x);
  for (const agent of sorted) {
    const px = (agent.x - left) * zoom;
    const py = (agent.y - top) * zoom;
    if (px < -zoom || py < -zoom || px > width + zoom || py > height + zoom) continue;
    const tunic = TUNIC[(agent.id - 1) % TUNIC.length] ?? "#d4a054";
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    ctx.beginPath();
    ctx.ellipse(px + zoom * 0.5, py + zoom * 0.78, zoom * 0.22, zoom * 0.08, 0, 0, Math.PI * 2);
    ctx.fill();
    if (!agent.alive) {
      ctx.fillStyle = "rgba(226,220,206,0.7)";
      ctx.fillRect(px + zoom * 0.38, py + zoom * 0.55, zoom * 0.24, 2);
      ctx.fillRect(px + zoom * 0.48, py + zoom * 0.42, 2, zoom * 0.28);
      continue;
    }
    ctx.fillStyle = tunic;
    ctx.fillRect(px + zoom * 0.32, py + zoom * 0.38, zoom * 0.36, zoom * 0.32);
    ctx.fillStyle = "#f0d2b8";
    ctx.beginPath();
    ctx.arc(px + zoom * 0.5, py + zoom * 0.32, zoom * 0.13, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#1b140f";
    const fx = agent.facing === 1 ? 0.08 : agent.facing === 3 ? -0.08 : 0;
    const fy = agent.facing === 2 ? 0.05 : agent.facing === 0 ? -0.04 : 0;
    ctx.fillRect(px + zoom * (0.46 + fx), py + zoom * (0.28 + fy), Math.max(1.5, zoom * 0.08), Math.max(1.5, zoom * 0.08));
    if (agent.id === selectedId) {
      ctx.strokeStyle = "#d4a054";
      ctx.lineWidth = 2;
      ctx.strokeRect(px + 1, py + 1, zoom - 2, zoom - 2);
      ctx.font = `600 ${Math.max(11, zoom * 0.7)}px Outfit, sans-serif`;
      ctx.fillStyle = "#e7eadf";
      ctx.textAlign = "center";
      ctx.fillText(agent.name, px + zoom * 0.5, py - 4);
    }
  }

  const hour = hourOfDay(world.step);
  const night = Math.max(0, -Math.cos(((hour - 12) / 12) * Math.PI));
  if (night > 0.05) {
    ctx.fillStyle = `rgba(8, 12, 28, ${night * 0.42})`;
    ctx.fillRect(0, 0, width, height);
  }
  if (isRaining(world)) {
    ctx.strokeStyle = "rgba(190, 214, 220, 0.35)";
    ctx.lineWidth = 1;
    const drops = 70;
    for (let n = 0; n < drops; n += 1) {
      const rx = ((hash2(world.seed, n, 3) % 1000) / 1000) * width;
      const ry = ((hash2(world.seed, n, world.step % 17) % 1000) / 1000) * height;
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx + 2, ry + 10);
      ctx.stroke();
    }
  }

  const map = 92;
  const ox = 12;
  const oy = 108;
  ctx.fillStyle = "rgba(18,22,16,0.78)";
  ctx.fillRect(ox - 4, oy - 4, map + 8, map + 8);
  const scale = map / world.size;
  for (let y = 0; y < world.size; y += 2) {
    for (let x = 0; x < world.size; x += 2) {
      const biome = world.biome[y * size + x] ?? 0;
      ctx.fillStyle = tileColor(biome);
      ctx.fillRect(ox + x * scale, oy + y * scale, scale * 2 + 0.4, scale * 2 + 0.4);
    }
  }
  ctx.fillStyle = "#e7eadf";
  for (const agent of world.agents) {
    if (!agent.alive) continue;
    ctx.fillRect(ox + agent.x * scale, oy + agent.y * scale, 2.2, 2.2);
  }
  const viewW = width / zoom;
  const viewH = height / zoom;
  ctx.strokeStyle = "#d4a054";
  ctx.strokeRect(ox + (left * map) / world.size, oy + (top * map) / world.size, (viewW * map) / world.size, (viewH * map) / world.size);
}

export function tileFromPointer(
  rect: DOMRect,
  clientX: number,
  clientY: number,
  cam: Camera,
): { x: number; y: number } {
  const px = clientX - rect.left;
  const py = clientY - rect.top;
  const left = cam.x - rect.width / 2 / cam.zoom;
  const top = cam.y - rect.height / 2 / cam.zoom;
  return { x: Math.floor(left + px / cam.zoom), y: Math.floor(top + py / cam.zoom) };
}

export function clampCamera(cam: Camera, size: number): void {
  cam.x = Math.max(0, Math.min(size - 1, cam.x));
  cam.y = Math.max(0, Math.min(size - 1, cam.y));
  cam.zoom = Math.max(6, Math.min(22, Math.round(cam.zoom)));
}
