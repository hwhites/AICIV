export type Camera = { x: number; y: number; zoom: number };

export function clampCamera(cam: Camera, size: number) {
  cam.zoom = Math.max(4, Math.min(32, cam.zoom));
  cam.x = Math.max(0, Math.min(size - 1, cam.x));
  cam.y = Math.max(0, Math.min(size - 1, cam.y));
}

export function tileFromPointer(
  rect: DOMRect,
  clientX: number,
  clientY: number,
  cam: Camera,
) {
  const x = (clientX - rect.left) / cam.zoom + cam.x - rect.width / (2 * cam.zoom);
  const y = (clientY - rect.top) / cam.zoom + cam.y - rect.height / (2 * cam.zoom);
  return { x: Math.floor(x), y: Math.floor(y) };
}

export function drawWorld(
  ctx: CanvasRenderingContext2D,
  world: { size: number; agents: { id: number; x: number; y: number; alive: boolean; facing?: number }[] },
  cam: Camera,
  selected: number | null,
  w: number,
  h: number,
) {
  ctx.fillStyle = "#121610";
  ctx.fillRect(0, 0, w, h);
  const ox = w / 2 - cam.x * cam.zoom;
  const oy = h / 2 - cam.y * cam.zoom;
  for (const agent of world.agents) {
    if (!agent.alive) continue;
    const x = ox + agent.x * cam.zoom;
    const y = oy + agent.y * cam.zoom;
    ctx.fillStyle = agent.id === selected ? "#d4a054" : "#8fb573";
    ctx.beginPath();
    ctx.arc(x + cam.zoom / 2, y + cam.zoom / 2, Math.max(2, cam.zoom * 0.35), 0, Math.PI * 2);
    ctx.fill();
  }
}
