import { useEffect, useRef, useState, type PointerEvent } from "react";
import { clampCamera, drawWorld, tileFromPointer, type Camera } from "@/components/aiciv/draw-map";
import {
  biomeLabel,
  createWorld,
  dayNumber,
  deserializeWorld,
  hourOfDay,
  livingCount,
  seasonName,
  serializeWorld,
  stepWorld,
  temperatureC,
  type World,
} from "@/sim/world";
import type { Policy, SaveBlob } from "@/sim/types";

const SAVE_KEY = "aiciv-world-v1";

type Hud = {
  step: number;
  living: number;
  deaths: number;
  seed: number;
  policy: Policy;
  playing: boolean;
  speed: number;
  saved: boolean;
};

function readSave(): World | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    return deserializeWorld(JSON.parse(raw) as SaveBlob);
  } catch {
    return null;
  }
}

function writeSave(world: World): void {
  localStorage.setItem(SAVE_KEY, JSON.stringify(serializeWorld(world)));
}

export function Observer() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const worldRef = useRef<World | null>(null);
  const camRef = useRef<Camera>({ x: 48, y: 48, zoom: 10 });
  const playRef = useRef(true);
  const speedRef = useRef(1);
  const selectedRef = useRef<number | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const drag = useRef<{ x: number; y: number; camX: number; camY: number; moved: boolean; pinch: number; zoom: number } | null>(null);

  const [ready, setReady] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [hud, setHud] = useState<Hud>({
    step: 0,
    living: 12,
    deaths: 0,
    seed: 1,
    policy: "survival",
    playing: true,
    speed: 1,
    saved: false,
  });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const saved = readSave();
    const world = saved ?? createWorld(18421, "survival");
    worldRef.current = world;
    const across = window.innerWidth < 720 ? 26 : 46;
    const zoom = Math.max(8, Math.min(18, Math.round(window.innerWidth / across)));
    camRef.current = { x: world.size / 2, y: world.size / 2, zoom };
    setHud({
      step: world.step,
      living: livingCount(world),
      deaths: world.deaths,
      seed: world.seed,
      policy: world.policy,
      playing: true,
      speed: 1,
      saved: Boolean(saved),
    });
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    let frame = 0;
    let last = performance.now();
    let acc = 0;
    let hudAcc = 0;
    let saveAcc = 0;
    const loop = (now: number) => {
      const world = worldRef.current;
      const canvas = canvasRef.current;
      if (!world || !canvas) {
        frame = requestAnimationFrame(loop);
        return;
      }
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      acc += dt;
      hudAcc += dt;
      saveAcc += dt;
      const rate = playRef.current ? 6 * speedRef.current : 0;
      const stepDt = 1 / Math.max(rate, 0.001);
      if (rate > 0) {
        let guard = 0;
        while (acc >= stepDt && guard < 40) {
          stepWorld(world);
          acc -= stepDt;
          guard += 1;
        }
      } else {
        acc = 0;
      }
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.floor(rect.width));
      const h = Math.max(1, Math.floor(rect.height));
      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
      }
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        drawWorld(ctx, world, camRef.current, selectedRef.current, w, h);
      }
      if (hudAcc > 0.3) {
        hudAcc = 0;
        setHud((prev) => ({
          ...prev,
          step: world.step,
          living: livingCount(world),
          deaths: world.deaths,
          seed: world.seed,
          policy: world.policy,
          playing: playRef.current,
          speed: speedRef.current,
        }));
        setTick((n) => n + 1);
      }
      if (saveAcc > 2.5) {
        saveAcc = 0;
        writeSave(world);
        setHud((prev) => ({ ...prev, saved: true }));
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [ready]);

  return (
    <div className="h-screen w-screen bg-[#121610] text-[#e7eadf]">
      <canvas
        ref={canvasRef}
        className="h-full w-full touch-none"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        }}
      />
      <div className="absolute top-4 left-4 rounded bg-black/60 p-3 text-sm">
        <div>Day {dayNumber(hud.step)} · {seasonName(hud.step)} · {hourOfDay(hud.step)}:00</div>
        <div>{hud.living} living · {hud.deaths} deaths</div>
        <div>Seed {hud.seed} · {hud.policy}</div>
      </div>
    </div>
  );
}
