import { Group, LatheGeometry, type Material, type Object3D, Vector2 } from 'three/webgpu';
import { drawnTexture } from '../../engine/labels.ts';
import { clay, INK, ownClay } from '../../engine/materials.ts';
import { TAU } from '../../engine/math.ts';
import { bake, cone, cylinder, group, part, roundedBox, sphere, torus } from '../../engine/models/shapes.ts';
import { DODO_X, edges, type Pipe, type PipeMode, RULES } from './sim.ts';

/** Pixels of the rules per world unit. */
export const PX = 100;

const BODY_R = RULES.pipeWidth / 2 / PX;
const RIM_R = BODY_R + 0.04;
const RIM_H = 0.22;
const BORE_R = 0.27;
/** Long enough to leave the picture at the top and to stay buried at the bottom. */
const LENGTH = 15;
/** Pixels a new pipe flies while its two halves slide into place. */
const ENTRANCE = 110;

const COLORS: Record<PipeMode, { body: string; rim: string; bore: string; bolt: string }> = {
  normal: { body: '#2FC56D', rim: '#1C9A50', bore: '#07331B', bolt: '#D8F5DF' },
  ghost: { body: '#E3EBFA', rim: '#F8FAFF', bore: '#6D7A99', bolt: '#FFFFFF' },
  wiggle_v: { body: '#2C78EE', rim: '#1D55BE', bore: '#0A1D45', bolt: '#D6E6FF' },
  wiggle_h: { body: '#FF9B26', rim: '#DD7410', bore: '#4A2002', bolt: '#FFF0D2' },
  drop: { body: '#EE3F45', rim: '#B9222F', bore: '#3B050B', bolt: '#FFD9D4' },
  chomp: { body: '#9447C9', rim: '#6E2AA3', bore: '#E0406E', bolt: '#EBD3FF' },
};

const ghostSkins = Object.fromEntries(
  Object.values(COLORS.ghost).map((color) => {
    const skin = ownClay(color, { rough: 0.35, opacity: 0.55 });
    skin.depthWrite = true;
    return [color, skin];
  }),
);

/** All ghost pipes breathe together. */
export function fadeGhosts(tick: number): void {
  for (const skin of Object.values(ghostSkins)) skin.opacity = 0.55 + Math.sin(tick * 0.1) * 0.2;
}

/** A tube or ring spun from [radius, height] points, listed from the outside bottom, over the top, and in. */
function turned(points: [number, number][]): LatheGeometry {
  return new LatheGeometry(
    points.map(([r, y]) => new Vector2(r, y)),
    40,
  );
}

const rimShape = turned([
  [BODY_R - 0.02, -RIM_H],
  [RIM_R - 0.03, -RIM_H],
  [RIM_R - 0.006, -RIM_H + 0.012],
  [RIM_R, -RIM_H + 0.035],
  [RIM_R, -0.045],
  [RIM_R - 0.012, -0.015],
  [RIM_R - 0.04, 0],
  [BORE_R + 0.04, 0],
  [BORE_R + 0.012, -0.015],
  [BORE_R, -0.045],
  [BORE_R, -0.12],
]);
const boreShape = turned([
  [BORE_R, -0.1],
  [BORE_R, -1.3],
  [0, -1.3],
]);
const bodyShape = turned([
  [BODY_R, -LENGTH],
  [BODY_R, -RIM_H + 0.02],
]);

function ring(count: number, radius: number, make: (angle: number) => Object3D, parent: Object3D): void {
  for (let i = 0; i < count; i++) {
    const angle = ((i + 0.5) / count) * TAU;
    const thing = make(angle);
    thing.position.x = Math.sin(angle) * radius;
    thing.position.z = Math.cos(angle) * radius;
    parent.add(thing);
  }
}

/** The way a pipe moves, painted on its front. */
const arrowSign = (upDown: boolean, background: string) =>
  drawnTexture(`flappy-arrows-${upDown}`, 128, 128, (ctx, w, h) => {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, w, h);
    ctx.translate(w / 2, h / 2);
    if (upDown) ctx.rotate(Math.PI / 2);
    ctx.fillStyle = '#FFFFFF';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * 54, 0);
      ctx.lineTo(side * 14, -34);
      ctx.lineTo(side * 14, 34);
      ctx.fill();
    }
  });

const stripes = () =>
  drawnTexture('flappy-stripes', 256, 32, (ctx, w, h) => {
    ctx.fillStyle = '#FFD23F';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = INK;
    for (let x = -h; x < w; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, h);
      ctx.lineTo(x + 16, h);
      ctx.lineTo(x + 16 + h, 0);
      ctx.lineTo(x + h, 0);
      ctx.fill();
    }
  });

/** One half of a pipe with its mouth at y = 0, reaching down. The upper half is the same model upside down. */
function buildHalf(mode: PipeMode): Group {
  const colors = COLORS[mode];
  const skin = (color: string, rough = 0.38): Material =>
    (mode === 'ghost' && ghostSkins[color]) || clay(color, { rough });
  const body = skin(colors.body);
  const rim = skin(colors.rim);
  const bolt = skin(colors.bolt, 0.3);
  const g = new Group();
  part(bodyShape, body, {}, g);
  part(rimShape, rim, {}, g);
  part(boreShape, skin(colors.bore, 0.9), { shadow: false }, g);
  ring(12, RIM_R, () => part(sphere(0.034, 10), bolt, { at: [0, -RIM_H / 2, 0], shadow: false }), g);

  for (let y = 1.75; y < 9; y += 1.75) {
    part(cylinder(BODY_R + 0.03, BODY_R + 0.03, 0.12, 40), rim, { at: [0, -y, 0] }, g);
    ring(10, BODY_R + 0.03, () => part(sphere(0.024, 8), bolt, { at: [0, -y, 0], shadow: false }), g);
  }

  if (mode === 'wiggle_v') {
    for (let i = 0; i < 6; i++) {
      part(torus(BODY_R + 0.01, 0.05), rim, { at: [0, -0.92 - i * 0.11, 0], turn: [Math.PI / 2, 0, 0] }, g);
    }
  }
  if (mode === 'wiggle_h') {
    ring(14, BODY_R, () => part(roundedBox(0.07, 1.3, 0.07, 0.025, 2), rim, { at: [0, -0.92, 0] }), g);
  }
  if (mode === 'ghost') {
    ring(9, RIM_R - 0.06, () => part(sphere(0.15, 16), rim, { at: [0, -RIM_H, 0] }), g);
  }
  if (mode === 'chomp') {
    const ivory = clay('#FFF8E2', { rough: 0.3 });
    ring(9, RIM_R - 0.08, () => part(cone(0.105, 0.27, 16), ivory, { at: [0, 0.08, 0] }), g);
    part(torus(RIM_R - 0.05, 0.055), clay(colors.bore, { rough: 0.35 }), { turn: [Math.PI / 2, 0, 0] }, g);
  }
  if (mode === 'drop') {
    const tape = clay('#FFFFFF', { rough: 0.5, map: stripes() });
    part(cylinder(BODY_R + 0.025, BODY_R + 0.025, 0.2, 40), tape, { at: [0, -1.5, 0] }, g);
  }
  return bake(g);
}

/** The two dangerous kinds always look at you. */
export const hasFace = (pipe: Pipe) => pipe.eyes || pipe.mode === 'drop' || pipe.mode === 'chomp';

/** One of every look a pipe can have, to build and compile them all before a run needs them. */
export const samplePipes: Pipe[] = (Object.keys(COLORS) as PipeMode[]).flatMap((mode, i) =>
  [true, false].map((eyes) => ({
    id: -1 - i * 2 - Number(eyes),
    mode,
    eyes,
    x: 0,
    top: 0,
    gap: 0,
    passed: false,
    warned: false,
    offsetX: 0,
    offsetY: 0,
    dropY: 0,
    chompY: 0,
  })),
);

const halves = new Map<PipeMode, Group>();

function half(mode: PipeMode): Group {
  let model = halves.get(mode);
  if (!model) {
    model = buildHalf(mode);
    halves.set(mode, model);
  }
  return model.clone();
}

/** A pair of pipes with everything that moves on them. */
export class PipeModel extends Group {
  private readonly upper = group([0, 0, 0], this);
  private readonly lower = group([0, 0, 0], this);
  private readonly pupils: Group[] = [];

  constructor(pipe: Pipe) {
    super();
    const { mode } = pipe;
    const top = half(mode);
    top.rotation.x = Math.PI;
    this.upper.add(top);
    this.lower.add(half(mode));
    const stone = clay('#D9D3C6', { rough: 0.9 });
    part(cylinder(0.52, 0.58, 0.16, 36), stone, { at: [0, 0.06, 0] }, this);
    if (hasFace(pipe)) this.addFace(mode);
    if (mode === 'wiggle_v' || mode === 'wiggle_h') this.addArrows(mode);
  }

  private addFace(mode: PipeMode): void {
    const white = clay('#FFFFFF', { rough: 0.25 });
    const ink = clay(INK, { rough: 0.3 });
    const cross = mode === 'drop' || mode === 'chomp';
    for (const side of [-1, 1]) {
      const eye = group([side * 0.165, 0.44, BODY_R - 0.07], this.upper);
      part(sphere(0.15, 20), white, {}, eye);
      const pupil = group([0, 0, 0], eye);
      part(sphere(0.074, 14), ink, {}, pupil);
      part(sphere(0.022, 8), white, { at: [-0.025, 0.03, 0.06], shadow: false }, pupil);
      this.pupils.push(pupil);
      if (!cross) continue;
      part(
        roundedBox(0.3, 0.085, 0.12, 0.035),
        ink,
        { at: [side * 0.01, 0.13, 0.1], turn: [0, 0, side * 0.42] },
        eye,
      );
    }
  }

  private addArrows(mode: 'wiggle_v' | 'wiggle_h'): void {
    const sign = clay('#FFFFFF', { rough: 0.5, map: arrowSign(mode === 'wiggle_v', COLORS[mode].rim) });
    const frame = clay('#FFFFFF', { rough: 0.5 });
    for (const [parent, y] of [
      [this.upper, 0.92],
      [this.lower, -0.47],
    ] as const) {
      const plate = group([0, y, BODY_R + 0.05], parent);
      part(roundedBox(0.44, 0.44, 0.06, 0.028), frame, {}, plate);
      part(roundedBox(0.37, 0.37, 0.02, 0.008, 1), sign, { at: [0, 0, 0.027], shadow: false }, plate);
    }
  }

  /** `now` and `before` are the same pipe one step apart, `alpha` how far between them to draw it. */
  place(now: Pipe, before: Pipe, alpha: number, field: { w: number; h: number }, dodoY: number): void {
    const a = edges(before);
    const b = edges(now);
    const mix = (from: number, to: number) => from + (to - from) * alpha;
    const floor = field.h - RULES.ground;
    const flown = Math.min(1, (field.w - mix(before.x, now.x)) / ENTRANCE);
    const late = (1 - flown) ** 2 * 5;
    this.position.x = (mix(a.left, b.left) + RULES.pipeWidth / 2) / PX;
    this.upper.position.y = (floor - mix(a.top, b.top)) / PX + late;
    this.lower.position.y = (floor - mix(a.bottom, b.bottom)) / PX - late;
    if (this.pupils.length === 0) return;
    const angle = Math.atan2(
      (floor - dodoY) / PX - this.upper.position.y - 0.44,
      DODO_X / PX - this.position.x,
    );
    for (const pupil of this.pupils) pupil.position.set(Math.cos(angle) * 0.07, Math.sin(angle) * 0.07, 0.09);
  }
}
