import {
  instancedDynamicBufferAttribute,
  mix,
  mx_noise_float,
  positionWorld,
  smoothstep,
  color as tslColor,
  uniform,
  vec3,
} from 'three/tsl';
import {
  Color,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  type Mesh,
  type MeshStandardNodeMaterial,
  PlaneGeometry,
  type Scene,
} from 'three/webgpu';
import { drawnTexture, FONT, labelTexture } from '../../engine/labels.ts';
import { clay, INK, LIME, ownClay } from '../../engine/materials.ts';
import { approach, TAU } from '../../engine/math.ts';
import { bake, capsule, cylinder, group, part, roundedBox, sphere } from '../../engine/models/shapes.ts';
import { reducedMotion } from '../../engine/motion.ts';
import { createRng, pick, random, range } from '../../engine/rng.ts';
import { COURT_W } from './sim.ts';

/** World units per court height. The table top is y = 0, the net stands on z = 0. */
export const SCALE = 10;
export const FLOOR = -2.6;
export const HALF_W = (COURT_W * SCALE) / 2;
export const HALF_L = SCALE / 2;
export const NET_H = 0.46;
/** Lights on top of each side guard, one per hit until the ball is at full speed. */
const LIGHTS = 18;

const CROWD = ['#5E6E92', '#86697C', '#4F7F7A', '#94795C', '#6E6396', '#7F8796'] as const;
const SKIN = ['#8A6350', '#A97F66', '#6C4A3C', '#B99478'] as const;

/** Lines and lettering painted on the table, all in one texture so they stay flat and crisp. */
function tableTop() {
  return drawnTexture('pong-table', 1020, 1500, (ctx, w, h) => {
    const shade = ctx.createLinearGradient(0, 0, 0, h);
    shade.addColorStop(0, '#1C56B8');
    shade.addColorStop(1, '#2468D6');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, w, h);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgb(255 255 255 / 9%)';
    ctx.font = `900 250px ${FONT}`;
    ctx.fillText('Dodo', w / 2, h * 0.27);
    ctx.fillText('Pong', w / 2, h * 0.76);
    ctx.fillStyle = 'rgb(255 255 255 / 70%)';
    ctx.fillRect(w / 2 - 3, 0, 6, h);
    ctx.strokeStyle = '#F4F7FF';
    ctx.lineWidth = 30;
    ctx.strokeRect(0, 0, w, h);
  });
}

function netTexture() {
  return drawnTexture('pong-net', 1024, 64, (ctx, w, h) => {
    ctx.strokeStyle = 'rgb(236 241 250 / 62%)';
    ctx.lineWidth = 2;
    for (let x = 0; x <= w; x += 13) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
    }
    for (let y = 0; y <= h; y += 13) {
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();
  });
}

function table(): Group {
  const g = new Group();
  const steel = clay('#C9CFDA', { rough: 0.3, metal: 0.7 });
  const frame = clay('#173F8C', { rough: 0.5 });
  part(roundedBox(HALF_W * 2 + 0.9, 0.3, HALF_L * 2 + 0.5, 0.1), frame, { at: [0, -0.16, 0] }, g);
  part(roundedBox(HALF_W * 2 - 0.6, 0.4, HALF_L * 2 - 0.8, 0.1), clay(INK), { at: [0, -0.45, 0] }, g);
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      const at: [number, number, number] = [x * (HALF_W - 0.7), FLOOR / 2 - 0.2, z * (HALF_L - 1.1)];
      part(cylinder(0.1, 0.1, -FLOOR - 0.4, 14), steel, { at }, g);
      part(sphere(0.2, 16), clay(INK), { at: [at[0], FLOOR + 0.18, at[2]] }, g);
    }
    part(cylinder(0.07, 0.07, 0.62, 12), steel, { at: [x * (HALF_W + 0.36), 0.2, 0] }, g);
    for (const z of [-HALF_L, -HALF_L / 2, HALF_L / 2, HALF_L]) {
      part(cylinder(0.05, 0.05, 0.62, 10), steel, { at: [x * (HALF_W + 0.24), 0.3, z] }, g);
    }
  }
  return g;
}

/** Low advertising boards around the court, as at any big match. */
function boards(): Group {
  const g = new Group();
  const foot = clay('#0F1526', { rough: 0.7 });
  const print = clay('#FFFFFF', {
    rough: 0.75,
    map: labelTexture('Dodo Payments', {
      color: '#D9E1F2',
      background: '#17223F',
      width: 1024,
      height: 256,
      size: 118,
    }),
  });
  const place = (x: number, z: number, turn: number) => {
    const board = group([x, FLOOR + 0.75, z], g);
    board.rotation.y = turn;
    part(roundedBox(4.5, 1.4, 0.16, 0.05), foot, {}, board);
    part(new PlaneGeometry(4.4, 1.1), print, { at: [0, 0, 0.09], shadow: false }, board);
  };
  for (const x of [-7.05, -2.35, 2.35, 7.05]) place(x, -9.8, 0);
  for (const side of [-1, 1]) for (const z of [-7.3, -2.6, 2.1, 6.8]) place(side * 9.5, z, (-side * TAU) / 4);
  return g;
}

interface Seat {
  x: number;
  y: number;
  z: number;
  size: number;
  phase: number;
}

/** Stepped stands on three sides. Returns where people sit. */
function stands(material: MeshStandardNodeMaterial, parent: Group): Seat[] {
  const rng = createRng(1109);
  const seats: Seat[] = [];
  const blocks = new Group();
  const row = (level: number, length: number, seat: (along: number, y: number) => [number, number]) => {
    const y = FLOOR + 0.7 + level * 0.85;
    for (let along = -length / 2 + 0.8; along < length / 2; along += range(rng, 1, 1.5)) {
      if (random(rng) < 0.14) continue;
      const [x, z] = seat(along, y);
      seats.push({ x, y, z, size: range(rng, 0.88, 1.12), phase: random(rng) * TAU });
    }
    return y;
  };
  for (let level = 0; level < 5; level++) {
    const back = -12 - level * 1.35;
    const y = row(level, 24, (along) => [along, back]);
    part(roundedBox(26, 1.2, 1.35, 0.05, 1), material, { at: [0, y - 0.6, back], shadow: false }, blocks);
    for (const side of [-1, 1]) {
      const out = side * (12 + level * 1.35);
      row(level, 20, (along) => [out, along - 2]);
      const step = roundedBox(1.35, 1.2, 22, 0.05, 1);
      part(step, material, { at: [out, y - 0.6, -2], shadow: false }, blocks);
    }
  }
  parent.add(bake(blocks));
  return seats;
}

function crowd(seats: Seat[], coat: MeshStandardNodeMaterial, face: MeshStandardNodeMaterial, parent: Group) {
  const rng = createRng(77);
  const bodies = new InstancedMesh(capsule(0.36, 0.42), coat, seats.length);
  const heads = new InstancedMesh(sphere(0.25, 12), face, seats.length);
  const tint = new Color();
  seats.forEach((_, i) => {
    bodies.setColorAt(i, tint.set(pick(rng, CROWD)));
    heads.setColorAt(i, tint.set(pick(rng, SKIN)));
  });
  bodies.frustumCulled = heads.frustumCulled = false;
  parent.add(bodies, heads);
  const matrix = new Matrix4();
  return (time: number, excitement: number) => {
    seats.forEach((seat, i) => {
      const hop = Math.abs(Math.sin(time * 7 + seat.phase)) * excitement * 0.55;
      const lean = Math.sin(time * 0.8 + seat.phase) * 0.04;
      matrix
        .makeScale(seat.size, seat.size, seat.size)
        .setPosition(seat.x + lean, seat.y + 0.4 + hop, seat.z);
      bodies.setMatrixAt(i, matrix);
      matrix.setPosition(seat.x + lean * 2, seat.y + 0.4 + hop + 0.78 * seat.size, seat.z);
      heads.setMatrixAt(i, matrix);
    });
    bodies.instanceMatrix.needsUpdate = heads.instanceMatrix.needsUpdate = true;
  };
}

function lamps(): Group {
  const g = new Group();
  const shade = clay('#5A6684', { rough: 0.45, metal: 0.3 });
  const tube = clay('#FFE9BE', { glow: '#FFDFA3', glowStrength: 0.7 });
  for (const x of [-4.8, 4.8]) {
    for (const z of [-6, -1, 4]) {
      const lamp = group([x, 6.4, z], g);
      part(roundedBox(1.1, 0.3, 3.8, 0.12), shade, { shadow: false }, lamp);
      part(roundedBox(1.24, 0.1, 3.94, 0.04), tube, { at: [0, -0.17, 0], shadow: false }, lamp);
      for (const end of [-1.4, 1.4]) {
        part(cylinder(0.025, 0.025, 7, 6), shade, { at: [0, 3.6, end], shadow: false }, lamp);
      }
    }
  }
  return bake(g);
}

/** The umpire's desk with a flip scoreboard, off to the merchant's right. */
function umpireDesk() {
  const g = group([6.6, FLOOR, -1.2]);
  g.rotation.y = -0.42;
  const wood = clay('#B98654', { rough: 0.6 });
  part(roundedBox(2.7, 0.14, 1.2, 0.05), wood, { at: [0, 1.7, 0] }, g);
  for (const x of [-1.15, 1.15]) part(roundedBox(0.12, 1.65, 1, 0.04), wood, { at: [x, 0.83, 0] }, g);
  const board = group([0, 2.35, 0.1], g);
  board.rotation.x = -0.32;
  part(roundedBox(2.3, 1.15, 0.16, 0.06), clay(INK, { rough: 0.5 }), {}, board);
  const cards = [LIME, '#D9DEE8'].map((background, i) => {
    const pivot = group([i ? 0.55 : -0.55, 0.46, 0.1], board);
    const face = ownClay('#FFFFFF', { rough: 0.7 });
    part(roundedBox(0.94, 0.92, 0.04, 0.015, 1), face, { at: [0, -0.46, 0] }, pivot);
    return { pivot, face, background, shown: -1, flip: 0 };
  });
  return {
    root: g,
    update(scores: [number, number], dt: number) {
      cards.forEach((card, i) => {
        const score = scores[i] ?? 0;
        if (score !== card.shown) {
          card.shown = score;
          card.flip = 1;
          card.face.map = labelTexture(String(score), { background: card.background, size: 190 });
          card.face.needsUpdate = true;
        }
        card.flip = approach(card.flip, 0, 7, dt);
        card.pivot.rotation.x = -card.flip * 1.5;
      });
    },
  };
}

/** Rows of lights along both side guards that fill towards the far end as a rally grows. */
function rallyLights(parent: Group) {
  // Red, green, blue and how strongly the lamp glows.
  const tint = new InstancedBufferAttribute(new Float32Array(LIGHTS * 2 * 4), 4);
  const lamp = instancedDynamicBufferAttribute<'vec4'>(tint, 'vec4');
  const material = ownClay('#FFFFFF', { rough: 0.4 });
  material.colorNode = lamp.xyz;
  material.emissiveNode = lamp.xyz.mul(lamp.w);
  const length = (HALF_L * 2) / LIGHTS;
  const lights = new InstancedMesh(roundedBox(0.14, 0.08, length * 0.8, 0.03, 2), material, LIGHTS * 2);
  const matrix = new Matrix4();
  for (let i = 0; i < LIGHTS * 2; i++) {
    const side = i < LIGHTS ? -1 : 1;
    const z = HALF_L - ((i % LIGHTS) + 0.5) * length;
    lights.setMatrixAt(i, matrix.makeTranslation(side * (HALF_W + 0.24), 0.62, z));
  }
  lights.frustumCulled = false;
  parent.add(lights);
  const off = new Color('#8FA3CC');
  const tiers = [new Color(LIME), new Color('#FFC53D'), new Color('#FF7A54')] as const;
  let shown = -1;
  return (rally: number) => {
    const lit = Math.min(rally, LIGHTS);
    if (lit === shown) return;
    shown = lit;
    const on = rally >= 10 ? tiers[2] : rally >= 6 ? tiers[1] : tiers[0];
    for (let i = 0; i < LIGHTS * 2; i++) {
      const bright = i % LIGHTS < lit;
      const c = bright ? on : off;
      tint.setXYZW(i, c.r, c.g, c.b, bright ? 0.7 : 0);
    }
    tint.needsUpdate = true;
  };
}

/** Everything that is not a player, a ball or a pickup. */
export function createHall(scene: Scene) {
  const root = group([0, 0, 0], scene);
  const dim = uniform(0);

  const floor = ownClay('#FFFFFF', { rough: 0.72 });
  const spot = vec3(positionWorld.x.mul(0.9), positionWorld.z.add(0.5).mul(0.8), 0).length();
  const pool = smoothstep(12.5, 2.5, spot).mul(dim.mul(0.62).oneMinus());
  const grain = mx_noise_float(vec3(positionWorld.x.mul(1.1), positionWorld.z.mul(1.1), 0)).mul(0.06);
  floor.colorNode = mix(tslColor('#2B1420'), tslColor('#A8402F'), pool.add(grain));
  const ground = part(new PlaneGeometry(90, 90), floor, { at: [0, FLOOR, 0], turn: [-TAU / 4, 0, 0] }, root);
  ground.castShadow = false;

  // These four dim together on match point, so only the table stays bright.
  const wall = ownClay('#2C3757', { rough: 0.95 });
  part(new PlaneGeometry(70, 26), wall, { at: [0, 8, -21], shadow: false }, root);
  const bench = ownClay('#26304C', { rough: 0.9 });
  const coat = ownClay('#C4C8D4', { rough: 0.9 });
  const face = ownClay('#C4C8D4', { rough: 0.8 });
  const cheer = crowd(stands(bench, root), coat, face, root);

  root.add(bake(table()), bake(boards()));
  const top = part(
    new PlaneGeometry(HALF_W * 2, HALF_L * 2),
    clay('#FFFFFF', { rough: 0.42, map: tableTop() }),
    { turn: [-TAU / 4, 0, 0] },
    root,
  );
  top.castShadow = false;
  const glass = clay('#CFE2FF', { rough: 0.08, opacity: 0.2 });
  for (const side of [-1, 1]) {
    const guard = roundedBox(0.06, 0.56, HALF_L * 2, 0.02, 1);
    part(guard, glass, { at: [side * (HALF_W + 0.24), 0.3, 0], shadow: false }, root);
  }
  const lights = rallyLights(root);

  const mesh = ownClay('#FFFFFF', { rough: 0.9, map: netTexture() });
  mesh.transparent = true;
  mesh.depthWrite = false;
  const width = HALF_W * 2 + 0.72;
  part(new PlaneGeometry(width, NET_H), mesh, { at: [0, NET_H / 2, 0], shadow: false }, root);
  part(roundedBox(width, 0.09, 0.05, 0.02, 2), clay('#F7F9FF', { rough: 0.6 }), { at: [0, NET_H, 0] }, root);
  const tape = ownClay(LIME, { glow: LIME, glowStrength: 0.45 });
  const timer: Mesh = part(
    roundedBox(1, 0.15, 0.12, 0.04, 2),
    tape,
    { at: [0, NET_H, 0], shadow: false },
    root,
  );
  timer.visible = false;

  const lampRow = lamps();
  root.add(lampRow);
  const desk = umpireDesk();
  root.add(desk.root);

  const hushed = [wall, bench, coat, face].map((material) => ({ material, base: material.color.clone() }));
  let dimmed = 0;
  let excitement = 0;
  let time = 0;

  return {
    lamps: lampRow,
    /** 0 to 1. The crowd settles down again by itself. */
    excite(amount: number) {
      excitement = Math.max(excitement, amount);
    },
    /** Shrinks along the net tape as a power-up runs out. */
    countdown(share: number, color: string) {
      timer.visible = share > 0;
      if (!timer.visible) return;
      timer.scale.x = Math.max(0.02, share * width);
      tape.color.set(color);
      tape.emissive.set(color);
    },
    update(state: { rally: number; scores: [number, number]; tense: boolean }, dt: number) {
      time += dt;
      excitement = approach(excitement, Math.min(0.32, state.rally / 40), 1.1, dt);
      cheer(reducedMotion() ? 0 : time, reducedMotion() ? 0 : excitement);
      dimmed = approach(dimmed, state.tense ? 1 : 0, 2.5, dt);
      dim.value = dimmed;
      const light = 1 - dimmed * 0.68;
      for (const { material, base } of hushed) material.color.copy(base).multiplyScalar(light);
      lights(state.rally);
      desk.update(state.scores, dt);
    },
  };
}
