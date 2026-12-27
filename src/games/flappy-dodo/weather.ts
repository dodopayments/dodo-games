import { Color, DynamicDrawUsage, Group, InstancedMesh, Matrix4, Vector3 } from 'three/webgpu';
import { clay, LIME, ownClay } from '../../engine/materials.ts';
import { approach, clamp, smoothstep as ease, lerp } from '../../engine/math.ts';
import { bake, group, part, roundedBox, sphere } from '../../engine/models/shapes.ts';
import { reducedMotion } from '../../engine/motion.ts';
import { chance, createRng, type Rng, range } from '../../engine/rng.ts';
import type { GameContext } from '../../engine/runtime.ts';
import { RULES } from './sim.ts';

const DROPS = 240;
const FAR = 26;
/** Shortest time between strikes, so it never flickers faster than twice a second. */
const STRIKE_GAP = 0.55;

/** Sky and light from a clear morning to a storm, by how bad the weather is. */
const MOODS = [
  { at: 0, top: '#4FA9EC', bottom: '#FFE6C2', sun: '#FFE9C4', power: 3.2, fill: 1, cloud: '#FFFFFF' },
  { at: 0.35, top: '#4C8FD0', bottom: '#FFD3A8', sun: '#FFDCAE', power: 2.9, fill: 0.9, cloud: '#FFF1E2' },
  { at: 0.65, top: '#41588C', bottom: '#D9A9A6', sun: '#FFC9A6', power: 2.4, fill: 0.78, cloud: '#B9B4CB' },
  { at: 1, top: '#1F2A4A', bottom: '#6B7A9E', sun: '#BFD0FF', power: 1.55, fill: 0.62, cloud: '#6A7596' },
].map((m) => ({
  ...m,
  top: new Color(m.top),
  bottom: new Color(m.bottom),
  sun: new Color(m.sun),
  cloud: new Color(m.cloud),
}));

/** One jagged fork, tip at the ground and about 13 units tall. */
function bolt(rng: Rng): Group {
  const g = new Group();
  const light = clay('#FFFFFF', { glow: '#E9FF9E', glowStrength: 2.2 });
  light.fog = false;
  const fork = (x: number, y: number, width: number, stop: number) => {
    let px = x;
    let py = y;
    while (py > stop) {
      const nx = px + range(rng, -0.9, 0.9);
      const ny = Math.max(stop, py - range(rng, 0.8, 1.7));
      const length = Math.hypot(nx - px, ny - py);
      const turn = Math.atan2(px - nx, ny - py);
      part(
        roundedBox(1, 1, 1, 0.1, 1),
        light,
        {
          at: [(px + nx) / 2, (py + ny) / 2, 0],
          turn: [0, 0, turn],
          scale: [width, length * 1.06, width],
          shadow: false,
        },
        g,
      );
      if (width > 0.12 && chance(rng, 0.3)) fork(nx, ny, width * 0.5, Math.max(stop, ny - 3.5));
      px = nx;
      py = ny;
    }
  };
  fork(0, 13, 0.2, 0);
  return bake(g);
}

export function createWeather(ctx: GameContext) {
  const { stage, fx, audio } = ctx;
  const root = new Group();

  const puff = ownClay('#FFFFFF', { rough: 1 });
  const cloudRng = createRng(12);
  const banks = [
    { z: -9, y: [7.2, 9.4], size: [0.5, 0.85], every: 9, count: 5 },
    { z: -24, y: [8, 14], size: [1.2, 2], every: 13, count: 7 },
    { z: -52, y: [13, 26], size: [2.6, 4.6], every: 21, count: 8 },
  ] as const;
  const layers = banks.map(({ z, y, size, every, count }) => {
    const layer = new Group();
    for (let i = 0; i < count; i++) {
      const cloud = group([i * every, range(cloudRng, y[0], y[1]), range(cloudRng, -1, 1)], layer);
      const s = range(cloudRng, size[0], size[1]);
      for (const [px, py, pr] of [
        [-1.25, -0.05, 0.62],
        [-0.45, 0.28, 0.86],
        [0.5, 0.16, 0.74],
        [1.25, -0.08, 0.52],
      ] as const) {
        const r = pr * s * range(cloudRng, 0.85, 1.15);
        part(
          sphere(1, 18),
          puff,
          { at: [px * s, py * s, 0], scale: [r * 1.12, r * 0.8, r * 0.8], shadow: false },
          cloud,
        );
      }
    }
    const bank = bake(layer);
    const span = every * count;
    const model = group([0, 0, z], root);
    for (const turn of [-1, 0, 1]) {
      const copy = bank.clone();
      copy.position.x = turn * span;
      model.add(copy);
    }
    return { model, span };
  });

  const disc = ownClay('#FFF0B8', { glow: '#FFDC8A', glowStrength: 1.3 });
  disc.fog = false;
  const sun = part(sphere(3.4, 32), disc, { shadow: false }, root);

  const rain = new InstancedMesh(
    roundedBox(0.026, 0.42, 0.026, 0.01, 1),
    ownClay(LIME, { glow: LIME, glowStrength: 0.55, opacity: 0.75 }),
    DROPS,
  );
  rain.instanceMatrix.setUsage(DynamicDrawUsage);
  rain.frustumCulled = false;
  const drops = Array.from({ length: DROPS }, () => ({
    x: range(cloudRng, 0, 1),
    y: range(cloudRng, 0, 1),
    z: range(cloudRng, -4.5, 2),
    speed: range(cloudRng, 7, 15),
  }));
  root.add(rain);

  const bolts = [1, 2, 3].map((seed) => {
    const model = bolt(createRng(seed));
    model.visible = false;
    model.position.z = -FAR;
    root.add(model);
    return model;
  });

  const top = new Color();
  const bottom = new Color();
  const white = new Color('#F4FFD6');
  const matrix = new Matrix4();
  const slant = new Matrix4();
  const stretch = new Vector3();
  let gloom = 0;
  let wet = 0;
  let flash = 0;
  let calm = 0;

  function strike(width: number): void {
    flash = 1;
    calm = STRIKE_GAP;
    const chosen = bolts[Math.floor(range(ctx.rng, 0, bolts.length))];
    for (const model of bolts) model.visible = model === chosen;
    chosen?.position.setX(range(ctx.rng, 0.2, 1.2) * Math.max(width, 7));
    fx.flash(LIME, 0.2);
    audio.play('thunder', { pitch: range(ctx.rng, 0.8, 1.15) });
  }

  return {
    root,
    /** How stormy the scene looks now, 0 to 1. */
    get gloom() {
      return gloom;
    },
    /** Jumps to the weather a run starts with. */
    clear(): void {
      wet = flash = calm = 0;
      gloom = 0;
    },
    update(
      dt: number,
      state: { score: number; rain: number; speed: number },
      /** `left` and `right` are the edges of the picture where the pipes are. */
      view: { scroll: number; time: number; width: number; height: number; left: number; right: number },
      live: boolean,
    ): void {
      const raining = state.rain > 0;
      wet = approach(wet, raining ? 1 : 0, raining ? 4 : 2.2, dt);
      const target = clamp(state.score / 28 + (raining ? 0.3 : 0), 0, 1);
      gloom = approach(gloom, target, 1.6, dt);

      calm -= dt;
      if (live && raining && calm <= 0 && !reducedMotion()) {
        // The first strike lands with the level-up, the rest at the original's 2 % a step.
        const first = state.rain > RULES.rainSteps - 12;
        if (first || chance(ctx.rng, 1 - 0.98 ** (dt * 60))) strike(view.width);
      }
      flash = Math.max(0, flash - dt * 3);
      for (const model of bolts) model.visible &&= flash > 0.35;

      const next = Math.max(
        1,
        MOODS.findIndex((m) => m.at >= gloom),
      );
      const a = MOODS[next - 1];
      const b = MOODS[next];
      if (!a || !b) return;
      const t = ease(0, 1, (gloom - a.at) / (b.at - a.at));
      const spark = flash * flash * 0.55;
      top.lerpColors(a.top, b.top, t).lerp(white, spark);
      bottom.lerpColors(a.bottom, b.bottom, t).lerp(white, spark);
      stage.setSky(top, bottom);
      stage.scene.fog?.color.copy(bottom);
      stage.sun.color.lerpColors(a.sun, b.sun, t);
      stage.sun.intensity = lerp(a.power, b.power, t) + spark * 3;
      const fill = lerp(a.fill, b.fill, t);
      stage.setAmbient(top, fill + spark);
      stage.scene.environmentIntensity = fill * 0.42;
      puff.color.lerpColors(a.cloud, b.cloud, t);
      disc.emissiveIntensity = 1.3 * (1 - gloom);
      sun.visible = gloom < 0.8;
      sun.position.set(view.width * 0.72 + 9, 17 - gloom * 16, -74);

      layers.forEach(({ model, span }, i) => {
        model.position.x = -((view.scroll * 0.25 + view.time * (0.5 - i * 0.12)) % span) - span * 0.28;
      });

      rain.visible = wet > 0.02;
      if (!rain.visible) return;
      const wind = reducedMotion() ? 0.5 : 1.6 + state.speed * 0.28;
      const wide = view.right - view.left + 6;
      const tall = view.height + 3;
      slant.makeRotationZ(-Math.atan2(wind, 11));
      rain.count = Math.ceil(wet * (reducedMotion() ? 60 : DROPS));
      drops.forEach((drop, i) => {
        drop.y -= (drop.speed * dt) / tall;
        drop.x -= (wind * dt) / wide;
        if (drop.y < 0) {
          drop.y += 1;
          drop.x = range(ctx.rng, 0, 1.2);
        }
        matrix.copy(slant);
        matrix.scale(stretch.set(1, 0.6 + drop.speed * 0.06, 1));
        matrix.setPosition(view.left - 2 + drop.x * wide, drop.y * tall, drop.z);
        rain.setMatrixAt(i, matrix);
      });
      rain.instanceMatrix.needsUpdate = true;
    },
  };
}
