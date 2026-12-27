import { color, mix, mx_noise_float, positionWorld, smoothstep, uniform, uv, vec3 } from 'three/tsl';
import { Group, PlaneGeometry } from 'three/webgpu';
import { clay, INK, LIME, ownClay } from '../../engine/materials.ts';
import { TAU } from '../../engine/math.ts';
import { bake, cone, cylinder, group, part, roundedBox, sphere, torus } from '../../engine/models/shapes.ts';
import { chance, createRng, pick, type Rng, range } from '../../engine/rng.ts';
import type { Look } from '../../engine/stage.ts';
import type { Block, Deck, Draft, Level } from './levels.ts';
import {
  Backdrop,
  board,
  Crowd,
  coping,
  LANE,
  laneBox,
  MIDDLE,
  type Place,
  type Spot,
  Stretches,
  signposts,
  tiled,
  wall,
} from './scenery.ts';

/** Where the towers vanish in the clouds. */
const CLOUDS = -9;
const FOOT = -22;
const LENGTH = 104;
const BAY = { w: 1.3, h: 2.1 };

export const HEIGHTS_LOOK: Look = {
  sky: ['#4A3CA6', '#FFB98C'],
  fog: { color: '#F7A58F', near: 15, far: 88 },
  sun: { color: '#FFD3A3', intensity: 2.9, from: [-10, 13, 14] },
  ambient: { sky: '#C9B6FF', ground: '#FF9F86', intensity: 1.15 },
  bloom: { strength: 0.55 },
  vignette: 0.24,
};

const marble = clay('#FFF1E6', { rough: 0.5 });
const gold = clay('#EDB13C', { rough: 0.28, metal: 0.5 });
/** For roofs in the distance: only coins and trims are gold here. */
const copper = clay('#A9527F', { rough: 0.5, metal: 0.15 });
const plum = clay('#4B3570', { rough: 0.6 });

const STONE = ['#8C6BC4', '#C46F9B', '#6F63BE', '#D98478'] as const;
const FAR_STONE = ['#7A5FB5', '#A86098', '#6257AC', '#C97C80'] as const;

/** Tall office windows, four by four. After sunset somebody is always still settling. */
const offices = (stone: string) => {
  const each = (size: number, draw: (x: number, y: number, w: number, h: number, i: number) => void) => {
    const bay = size / 4;
    for (let i = 0; i < 16; i++) {
      draw((i % 4) * bay + bay * 0.24, Math.floor(i / 4) * bay + bay * 0.14, bay * 0.52, bay * 0.68, i);
    }
  };
  const lit = (i: number) => (i * 7) % 5 < 2;
  return wall(
    `office-${stone}`,
    (ctx, size) => {
      ctx.fillStyle = stone;
      ctx.fillRect(0, 0, size, size);
      ctx.fillStyle = 'rgb(255 255 255 / 16%)';
      for (let i = 0; i < 4; i++) ctx.fillRect((i * size) / 4 - 3, 0, 6, size);
      ctx.fillStyle = 'rgb(30 10 60 / 20%)';
      for (let i = 0; i < 4; i++) ctx.fillRect(0, ((i + 1) * size) / 4 - 8, size, 8);
      each(size, (x, y, w, h, i) => {
        ctx.fillStyle = lit(i) ? '#FFDF9E' : '#4A3A86';
        ctx.fillRect(x, y, w, h);
        if (lit(i)) return;
        ctx.fillStyle = 'rgb(255 180 170 / 45%)';
        ctx.beginPath();
        ctx.moveTo(x, y + h * 0.7);
        ctx.lineTo(x + w, y + h * 0.1);
        ctx.lineTo(x + w, y + h * 0.5);
        ctx.lineTo(x, y + h);
        ctx.fill();
      });
    },
    {
      draw: (ctx, size) => {
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, size, size);
        ctx.fillStyle = '#FFFFFF';
        each(size, (x, y, w, h, i) => {
          if (lit(i)) ctx.fillRect(x, y, w, h);
        });
      },
      color: '#FFB84D',
      strength: 0.75,
    },
  );
};

/** A bank tower with a marble top, gold trim and pilasters. */
function tower({ x, y, w }: Block, stone: string, g: Group): void {
  const h = y - FOOT;
  const body = laneBox(x + 0.06, y - 0.15, w - 0.12, h);
  part(tiled(body.geometry, BAY.w, BAY.h, 4), offices(stone), { at: body.at }, g);
  coping(x, y, w, marble, g);
  part(
    roundedBox(w + 0.02, 0.16, 0.2, 0.05, 2),
    gold,
    { at: [x + w / 2, y - 0.4, LANE.front + 0.06], shadow: false },
    g,
  );
  part(
    roundedBox(w - 0.02, 0.62, 0.08, 0.03, 1),
    marble,
    { at: [x + w / 2, y - 0.78, LANE.front + 0.03], shadow: false },
    g,
  );
  const studs = Math.max(2, Math.round(w / 1.3));
  for (let i = 0; i <= studs; i++) {
    const at = x + 0.2 + ((w - 0.4) * i) / studs;
    part(
      roundedBox(0.24, h - 1, 0.2, 0.05, 1),
      marble,
      { at: [at, y - 0.9 - (h - 1) / 2, LANE.front + 0.04] },
      g,
    );
  }
}

/** Blades of the fan in a vent. */
function fan(): Group {
  const g = new Group();
  for (let i = 0; i < 5; i++) {
    const blade = group([0, 0, 0], g);
    blade.rotation.y = (i / 5) * TAU;
    part(roundedBox(0.92, 0.05, 0.36, 0.02, 1), gold, { at: [0.6, 0, 0], turn: [0.5, 0, 0] }, blade);
  }
  part(cylinder(0.2, 0.24, 0.2, 18), marble, {}, g);
  return bake(g);
}

function vent({ x, y, w }: Draft, g: Group): void {
  const middle = x + w / 2;
  const z = -0.1;
  part(torus(1.24, 0.13), marble, { at: [middle, y + 0.1, z], turn: [Math.PI / 2, 0, 0] }, g);
  part(cylinder(1.22, 1.22, 0.05, 32), plum, { at: [middle, y + 0.03, z] }, g);
  for (const turn of [0, Math.PI / 2]) {
    part(roundedBox(2.4, 0.05, 0.06, 0.02, 1), marble, { at: [middle, y + 0.26, z], turn: [0, turn, 0] }, g);
  }
}

/** A pane of glass that has not settled yet. */
function slab(w: number): Group {
  const g = new Group();
  const pane = ownClay('#A8E4FF', { rough: 0.12, opacity: 0.62, glow: '#6FC4FF', glowStrength: 0.18 });
  part(roundedBox(w, 0.24, 2.4, 0.07, 2), pane, { at: [0, -0.13, MIDDLE] }, g);
  part(
    roundedBox(w + 0.06, 0.1, 0.1, 0.04, 2),
    clay(LIME, { rough: 0.45 }),
    { at: [0, -0.05, MIDDLE + 1.22] },
    g,
  );
  const label = board('PENDING', 1.9, 0.38, '#FFFFFF', '#3B7FE0');
  label.position.set(0, -0.32, MIDDLE + 1.24);
  g.add(label);
  for (const side of [-1, 1]) {
    part(cylinder(0.12, 0.03, 0.34, 12), gold, { at: [side * (w / 2 - 0.3), -0.4, MIDDLE] }, g);
  }
  return bake(g);
}

/** The cradle of the window cleaners. */
function cradle(w: number): Group {
  const g = new Group();
  coping(-w / 2, 0, w, gold, g, 2.3);
  part(roundedBox(w - 0.3, 0.3, 1.7, 0.1, 2), plum, { at: [0, -0.4, MIDDLE] }, g);
  const rope = clay('#F4DCC8', { rough: 0.8 });
  for (const side of [-1, 1]) {
    const at = side * (w / 2 - 0.12);
    part(cylinder(0.035, 0.035, 26, 6), rope, { at: [at, 13, -1.55], shadow: false }, g);
    part(cylinder(0.05, 0.05, 1, 8), marble, { at: [at, 0.5, -1.55] }, g);
  }
  part(roundedBox(w - 0.2, 0.08, 0.08, 0.03, 1), marble, { at: [0, 0.95, -1.55] }, g);
  return bake(g);
}

function ledge(w: number): Group {
  const g = new Group();
  coping(-w / 2, 0, w, marble, g, 2.5);
  for (const side of [-1, 1]) {
    part(
      cone(0.34, 1, 4),
      gold,
      { at: [side * (w / 2 - 0.6), -0.72, -0.6], turn: [Math.PI, Math.PI / 4, 0] },
      g,
    );
  }
  return bake(g);
}

const DECKS: Record<Deck['kind'], (w: number) => Group> = {
  slab,
  tray: cradle,
  lift: cradle,
  ledge,
  spring: ledge,
};

/** Towers further off, standing in the clouds. */
function skyline(): Group {
  const rng = createRng(77);
  const g = new Group();
  const row = (z: number, wide: [number, number], tops: [number, number], gap: [number, number]) => {
    for (let x = 0; x < LENGTH - wide[1] * 0.5; ) {
      const w = range(rng, ...wide);
      const top = range(rng, ...tops);
      const at = x + w / 2;
      const h = top - FOOT;
      const d = range(rng, 3.5, 5);
      const stone = pick(rng, FAR_STONE);
      part(
        tiled(roundedBox(w, h, d, 0.1, 1), BAY.w, BAY.h, 4),
        offices(stone),
        { at: [at, top - h / 2, z] },
        g,
      );
      part(roundedBox(w + 0.5, 0.4, d + 0.5, 0.1, 1), marble, { at: [at, top, z] }, g);
      if (chance(rng, 0.35)) {
        part(sphere(w * 0.36, 20), copper, { at: [at, top + 0.1, z], scale: [1, 0.85, 1] }, g);
        part(cylinder(0.06, 0.12, 2, 8), copper, { at: [at, top + w * 0.3 + 0.9, z] }, g);
      } else if (chance(rng, 0.6)) {
        part(roundedBox(w * 0.66, 1.8, d * 0.66, 0.1, 1), clay(stone), { at: [at, top + 1, z] }, g);
        part(cone(w * 0.4, 1.8, 4), copper, { at: [at, top + 2.8, z], turn: [0, Math.PI / 4, 0] }, g);
      } else {
        part(cylinder(0.09, 0.14, 3.4, 8), marble, { at: [at + w * 0.2, top + 1.8, z] }, g);
      }
      x += w + range(rng, ...gap);
    }
  };
  row(-17, [3.6, 5.6], [-3, 3], [5, 12]);
  row(-30, [4.5, 7], [0, 9], [3, 9]);
  row(-46, [5, 9], [4, 17], [2, 7]);
  return g;
}

function puffs(rng: Rng): Group {
  const g = new Group();
  const soft = clay('#FFE3DC', { rough: 1, glow: '#FF9C8C', glowStrength: 0.16 });
  for (let i = 0; i < 6; i++) {
    const size = range(rng, 1.3, 2.4);
    const at: [number, number, number] = [
      (i - 2.5) * 1.9 + range(rng, -0.4, 0.4),
      range(rng, -0.4, 0.3),
      range(rng, -1, 1),
    ];
    part(sphere(size, 14), soft, { at, scale: [1.2, 0.72, 1], shadow: false }, g);
  }
  return g;
}

function blimp(): Group {
  const g = new Group();
  part(sphere(1, 30), clay('#F7F7F2', { rough: 0.5 }), { scale: [6, 2.1, 2.1], shadow: false }, g);
  part(sphere(1, 30), clay(LIME, { rough: 0.5 }), { scale: [6.05, 0.72, 2.16], shadow: false }, g);
  for (const turn of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
    const fin = group([-5.1, 0, 0], g);
    fin.rotation.x = turn;
    part(roundedBox(1.7, 1.5, 0.16, 0.07, 1), clay(INK), { at: [0, 1.3, 0], shadow: false }, fin);
  }
  part(roundedBox(2.4, 0.7, 0.9, 0.2, 2), clay(INK), { at: [0.3, -2.2, 0], shadow: false }, g);
  const words = board('FUNDS ON THE WAY', 6.2, 0.95, LIME, INK);
  words.position.set(0, 0, 2.14);
  g.add(words);
  return bake(g);
}

export function createHeights(level: Level): Place {
  const root = new Group();
  const rng = createRng(31);
  const stretches = new Stretches();
  const clock = uniform(0);
  const last = level.blocks.length - 1;

  for (const [i, block] of level.blocks.entries()) {
    const g = stretches.at(block.x + block.w / 2);
    tower(block, STONE[(i * 3) % STONE.length] ?? STONE[0], g);
    if (i !== last) continue;
    const sign = board('BANK', 5.4, 1.7, LIME, INK);
    sign.position.set(block.x + 3.4, level.box[1] + 5.6, LANE.front + 0.32);
    g.add(sign);
  }
  const decks = level.decks.map(({ kind, w }) => {
    const model = DECKS[kind](w);
    root.add(model);
    return model;
  });
  signposts(level, '#FFF1E6', stretches);

  // Streaks that rush up through every draft and thin out towards its end.
  const air = ownClay('#FFFFFF', { rough: 1, opacity: 0.5, glow: '#FFF3DD', glowStrength: 0.35 });
  const { x, y, z } = positionWorld;
  const flow = mx_noise_float(vec3(x.mul(4.2).add(z.mul(9)), y.mul(0.42).sub(clock.mul(2.6)), z.mul(3)));
  const { x: across, y: up } = uv();
  const edges = smoothstep(0, 0.25, across).mul(smoothstep(1, 0.75, across));
  air.opacityNode = smoothstep(0.12, 0.5, flow)
    .mul(edges)
    .mul(smoothstep(0, 0.04, up).mul(smoothstep(1, 0.55, up)))
    .mul(0.5);
  const blades = fan();
  const fans = level.drafts.map((draft) => {
    const g = stretches.at(draft.x + draft.w / 2);
    vent(draft, g);
    for (const depth of [-1.3, -0.8, -0.35]) {
      const sheet = part(
        new PlaneGeometry(draft.w, draft.h),
        air,
        { at: [draft.x + draft.w / 2, draft.y + draft.h / 2, depth], shadow: false },
        root,
      );
      sheet.renderOrder = 2;
    }
    const model = blades.clone();
    model.position.set(draft.x + draft.w / 2, draft.y + 0.14, -0.1);
    root.add(model);
    return model;
  });
  stretches.bake(root);

  const end = level.box[0];
  const sea = (z: [number, number], y: [number, number], size: [number, number], gap: number): Spot[] => {
    const spots: Spot[] = [];
    for (let x = -50; x < end + 60; x += range(rng, gap * 0.7, gap * 1.3)) {
      spots.push({ x, y: range(rng, ...y), z: range(rng, ...z), size: range(rng, ...size) });
    }
    return spots;
  };
  const cloud = puffs(rng);
  const crowds = [
    new Crowd(cloud, sea([-14, -8], [CLOUDS - 1.4, CLOUDS], [1, 1.6], 6), false),
    new Crowd(cloud, sea([-30, -20], [CLOUDS, CLOUDS + 2], [1.5, 2.3], 8), false),
    new Crowd(cloud, sea([-48, -36], [CLOUDS + 1, CLOUDS + 4], [2.2, 3.4], 11), false),
    new Crowd(cloud, sea([3.4, 4.6], [CLOUDS - 0.6, CLOUDS + 0.4], [0.8, 1.2], 8), false),
    new Crowd(cloud, sea([-60, -40], [17, 26], [0.8, 1.6], 26), false),
  ];
  const backdrop = new Backdrop(skyline(), LENGTH);
  root.add(...crowds, backdrop);

  const haze = ownClay('#FFFFFF', { rough: 1 });
  haze.fog = false;
  haze.colorNode = mix(
    color('#F9C3B4'),
    color('#FFD9C4'),
    mx_noise_float(positionWorld.xz.mul(0.09)).add(0.5),
  );
  const floor = part(new PlaneGeometry(320, 110), haze, { turn: [-Math.PI / 2, 0, 0], shadow: false }, root);
  const disc = ownClay('#FFE2A6', { glow: '#FFB35C', glowStrength: 1.5 });
  disc.fog = false;
  const sun = part(sphere(13, 40), disc, { shadow: false }, root);
  const ship = blimp();
  root.add(ship);
  const gulls = new Group();
  const paper = clay('#FFF7EF', { rough: 0.7 });
  for (let i = 0; i < 5; i++) {
    const plane = group([i * 1.5 - (i % 2) * 0.5, Math.abs(i - 2) * -0.6, (i % 2) * 1.2], gulls);
    for (const side of [-1, 1]) {
      part(
        cone(0.34, 1, 3),
        paper,
        { at: [0, 0, side * 0.16], turn: [side * 0.5, 0, -Math.PI / 2], scale: [1, 1, 0.12], shadow: false },
        plane,
      );
    }
  }
  const flock = bake(gulls);
  root.add(flock);

  return {
    look: HEIGHTS_LOOK,
    tone: 'dark',
    root,
    decks,
    update(sight) {
      const { x, time } = sight;
      clock.value = time;
      for (const crowd of crowds) crowd.show(sight);
      backdrop.show(sight);
      floor.position.set(x, CLOUDS - 2.6, -48);
      sun.position.set(x + 18, 3, -100);
      for (const model of fans) model.rotation.y = time * 11;
      // Both drift past more slowly than the towers do, and come round again.
      const around = (start: number, speed: number, share: number, span: number) => {
        const at = start + time * speed - x * share;
        return x + (((at % span) + span) % span) - span / 2;
      };
      ship.position.set(around(70, 1.1, 0.35, 130), 15 + Math.sin(time * 0.4) * 0.5, -38);
      flock.position.set(around(20, 3.2, 0.5, 90), 9 + Math.sin(time * 0.9) * 0.6, -21);
      flock.rotation.z = Math.sin(time * 1.3) * 0.08;
    },
  };
}
