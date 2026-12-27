import { color, float, mix, positionWorld, smoothstep } from 'three/tsl';
import { Group, PlaneGeometry } from 'three/webgpu';
import { clay, INK, LIME, ownClay } from '../../engine/materials.ts';
import {
  bake,
  capsule,
  cone,
  cylinder,
  group,
  part,
  roundedBox,
  sphere,
} from '../../engine/models/shapes.ts';
import { chance, createRng, int, pick, type Rng, range } from '../../engine/rng.ts';
import type { Look } from '../../engine/stage.ts';
import type { Block, Deck, Level } from './levels.ts';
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

/** The road, far below the roofs. */
const ROAD = -10;
const BAY = { w: 1.55, h: 1.9 };
const LENGTH = 96;

const PAINT = ['#F7C59F', '#EE8B78', '#8EC5EA', '#F5E3C2', '#B8A4E8', '#F3BF55', '#7FCDB4'] as const;
const CLOTH = ['#F0645A', '#2F9E9A', '#E8A021', '#5673D9'] as const;
const SHOPS = [
  'BUY NOW',
  'PAY LATER',
  'FREE TRIAL*',
  'TIP JAR',
  'NO REFUNDS',
  'UPSELLS',
  'EXACT CHANGE',
  'CARD ONLY',
];
const SHOPS_2 = [
  'SUBSCRIBE',
  'CART & CO',
  'TAX INCLUDED',
  'ADD TO CART',
  'FINAL SALE',
  'CHECKOUT 9',
  'SMALL PRINT',
];

const cream = clay('#FFF5E2', { rough: 0.75 });

/** Two by two windows with frames, curtains and sills. */
const facade = (paint: string) =>
  wall(`shop-${paint}`, (ctx, size) => {
    ctx.fillStyle = paint;
    ctx.fillRect(0, 0, size, size);
    const bay = size / 2;
    for (let i = 0; i < 4; i++) {
      const x = (i % 2) * bay + bay * 0.24;
      const y = Math.floor(i / 2) * bay + bay * 0.2;
      const w = bay * 0.52;
      const h = bay * 0.6;
      ctx.fillStyle = '#FFF9EE';
      ctx.fillRect(x - 6, y - 6, w + 12, h + 12);
      const glass = ctx.createLinearGradient(x, y, x + w, y + h);
      glass.addColorStop(0, '#9CC6E4');
      glass.addColorStop(1, '#54789C');
      ctx.fillStyle = glass;
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = 'rgb(255 255 255 / 60%)';
      if (i === 1 || i === 2) ctx.fillRect(x, y, w * (i === 1 ? 0.3 : 1), h * (i === 1 ? 1 : 0.34));
      ctx.fillStyle = '#FFF9EE';
      ctx.fillRect(x + w / 2 - 3, y, 6, h);
      ctx.fillRect(x, y + h * 0.45, w, 6);
      ctx.fillStyle = 'rgb(60 30 20 / 22%)';
      ctx.fillRect(x - 10, y + h + 12, w + 20, 6);
      ctx.fillStyle = '#FFF9EE';
      ctx.fillRect(x - 10, y + h + 4, w + 20, 9);
    }
  });

function shop(b: Block, name: string, paint: string, rng: Rng, g: Group): void {
  const { x, y, w } = b;
  const h = y - ROAD;
  const body = laneBox(x + 0.06, y - 0.15, w - 0.12, h - 0.15);
  part(tiled(body.geometry, BAY.w, BAY.h, 2), facade(paint), { at: body.at }, g);
  // The roof juts out over the street, with brackets under it.
  coping(x, y, w, cream, g);
  for (let at = 0.4; at < w - 0.2; at += 0.62) {
    part(
      roundedBox(0.13, 0.2, 0.16, 0.03, 1),
      cream,
      { at: [x + at, y - 0.38, LANE.front + 0.04], shadow: false },
      g,
    );
  }
  const width = Math.min(w - 1.2, 3.9);
  const sign = board(name, width, 0.62, chance(rng, 0.5) ? LIME : '#FFF5E2', INK);
  sign.position.set(x + range(rng, width / 2 + 0.5, w - width / 2 - 0.5), y - 0.98, LANE.front + 0.12);
  g.add(sign);
  const bays = Math.max(1, Math.round(w / BAY.w));
  for (let bay = 0; bay < bays; bay++) {
    if (!chance(rng, 0.4)) continue;
    const at: [number, number, number] = [
      x + ((bay + 0.5) * w) / bays,
      y - BAY.h * 2 + 0.24,
      LANE.front + 0.16,
    ];
    part(roundedBox(0.92, 0.2, 0.26, 0.05, 1), clay('#C9683C', { rough: 0.9 }), { at }, g);
    for (let i = 0; i < 4; i++) {
      const petal = clay(pick(rng, ['#FF8FA3', '#FFFFFF', '#FFC94D', '#6DBB62']), { rough: 0.8 });
      part(sphere(0.13, 9), petal, { at: [at[0] - 0.33 + i * 0.22, at[1] + 0.15, at[2]], shadow: false }, g);
    }
  }
}

function crates({ x, y, w, h = 1 }: Block, g: Group): void {
  const card = clay('#D9A469', { rough: 0.95 });
  const tape = clay('#F3DDB0', { rough: 0.6 });
  const rows = Math.max(1, Math.round(h / 1.2));
  const cols = Math.max(1, Math.round(w / 1.3));
  const cw = w / cols;
  const ch = h / rows;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const at: [number, number, number] = [x + (col + 0.5) * cw, y - (row + 0.5) * ch, 0];
      part(roundedBox(cw - 0.03, ch - 0.02, 1.6, 0.05, 2), card, { at }, g);
      part(
        roundedBox(cw - 0.02, 0.2, 1.62, 0.04, 1),
        tape,
        { at: [at[0], at[1] + ch * 0.18, 0], shadow: false },
        g,
      );
    }
  }
  const label = board('FRAGILE', Math.min(w * 0.6, 1.3), 0.36, '#E8293F', '#FFF7EA');
  label.position.set(x + w / 2, y - h / 2 - 0.12, 0.76);
  g.add(label);
}

/** An awning to stand on, `w` wide with its top at y = 0. Springs are taut, lime and bouncy. */
function awning({ kind, w }: Deck, index: number): Group {
  const g = new Group();
  const spring = kind === 'spring';
  const one = spring ? LIME : (CLOTH[index % CLOTH.length] ?? CLOTH[0]);
  const count = Math.round(w / 0.42);
  const each = w / count;
  for (let i = 0; i < count; i++) {
    const cloth = clay(i % 2 ? '#FFF8EA' : one, { rough: 0.8 });
    const at = -w / 2 + (i + 0.5) * each;
    part(roundedBox(each, 0.16, 2.5, 0.03, 1), cloth, { at: [at, -0.08, -0.35] }, g);
    part(capsule(each / 2 - 0.004, 0.18), cloth, { at: [at, -0.2, 0.88], scale: [1, 1, 0.3] }, g);
  }
  const steel = clay('#5B6479', { rough: 0.4, metal: 0.3 });
  for (const side of [-1, 1]) {
    part(
      cylinder(0.035, 0.035, 2.3, 8),
      steel,
      { at: [side * (w / 2 - 0.12), -0.62, -0.75], turn: [1.05, 0, 0] },
      g,
    );
  }
  if (spring) {
    for (const side of [-0.55, 0, 0.55]) {
      part(
        cone(0.17, 0.26, 3),
        clay(INK, { rough: 0.5 }),
        { at: [side, 0.012, 0.55], turn: [-Math.PI / 2, 0, 0], scale: [1, 1, 0.1], shadow: false },
        g,
      );
    }
  }
  return bake(g);
}

/** The building an awning hangs on: a step back from the lane, so that the dodo runs in front of it. */
function shopBehind(x: number, w: number, top: number, rng: Rng, g: Group): void {
  const h = top - ROAD;
  const wide = w + 0.9;
  const z = -3.1;
  const face = tiled(roundedBox(wide, h, 3, 0.08, 2), BAY.w, BAY.h, 2);
  part(face, facade(pick(rng, PAINT)), { at: [x + w / 2, top - h / 2, z] }, g);
  part(roundedBox(wide + 0.2, 0.26, 3.3, 0.08, 2), cream, { at: [x + w / 2, top, z] }, g);
}

function tree(rng: Rng, size: number): Group {
  const g = new Group();
  part(cylinder(0.12, 0.17, 1.6, 8), clay('#8A5A3C'), { at: [0, 0.8, 0] }, g);
  const leaf = clay(pick(rng, ['#5DB56A', '#7CC76B', '#48A15F']), { rough: 0.95 });
  for (const [x, y, r] of [
    [0, 2.3, 0.95],
    [0.5, 2.9, 0.68],
    [-0.5, 2.85, 0.6],
  ] as const) {
    part(sphere(r, 12), leaf, { at: [x, y, range(rng, -0.2, 0.2)] }, g);
  }
  g.scale.setScalar(size);
  return g;
}

/** The town on the far side of the road, back to the hills. */
function town(): Group {
  const rng = createRng(20261227);
  const g = new Group();
  const house = (x: number, z: number, w: number, top: number) => {
    const h = top - ROAD;
    const d = range(rng, 3.4, 5);
    part(
      tiled(roundedBox(w, h, d, 0.1, 1), BAY.w, BAY.h, 2),
      facade(pick(rng, PAINT)),
      { at: [x, top - h / 2, z] },
      g,
    );
    const roof = clay(pick(rng, ['#D9644F', '#5B7FA8', '#E8A33D', '#5FA08C']), { rough: 0.85, flat: true });
    if (chance(rng, 0.45)) {
      const cap = group([x, top + 0.75, z], g);
      cap.scale.set(w * 1.1, 1.5, d * 1.1);
      part(cone(Math.SQRT1_2, 1, 4), roof, { turn: [0, Math.PI / 4, 0] }, cap);
      return;
    }
    part(roundedBox(w + 0.3, 0.3, d + 0.3, 0.08, 1), cream, { at: [x, top, z] }, g);
    const side = range(rng, -0.25, 0.25) * w;
    if (chance(rng, 0.5))
      part(roundedBox(w * 0.4, 0.9, 1.6, 0.08, 1), roof, { at: [x + side, top + 0.5, z] }, g);
    else {
      part(cylinder(0.6, 0.6, 1.1, 14), roof, { at: [x + side, top + 1.1, z] }, g);
      part(cone(0.72, 0.5, 14), cream, { at: [x + side, top + 1.9, z] }, g);
    }
  };
  const row = (z: number, wide: [number, number], tops: [number, number], gap: number) => {
    for (let x = 0; x < LENGTH - wide[1] * 0.6; ) {
      const w = range(rng, wide[0], wide[1]);
      house(x + w / 2, z + range(rng, -0.8, 0.8), w, range(rng, tops[0], tops[1]));
      x += w + range(rng, 0.2, gap);
    }
  };
  row(-15.5, [4, 7], [-5.4, -1.4], 1.6);
  row(-25, [4.5, 8], [-3, 3.5], 1.2);
  row(-38, [5, 9], [0, 8.5], 1);
  for (let x = 0; x < LENGTH; x += range(rng, 3, 7)) {
    const it = tree(rng, range(rng, 0.8, 1.3));
    it.position.set(x, ROAD, -11.4);
    g.add(it);
  }
  // Far enough away to be all haze, so it brings a colour of its own.
  const hill = ownClay('#A9D3B4', { rough: 1 });
  hill.fog = false;
  for (let x = 6; x < LENGTH; x += 24) {
    const size = range(rng, 13, 21);
    part(sphere(1, 24), hill, { at: [x, ROAD - 2, -66], scale: [size * 1.5, size, 9], shadow: false }, g);
  }
  return g;
}

function clouds(): Group {
  const rng = createRng(4);
  const g = new Group();
  const puff = clay('#FFFFFF', { rough: 1, glow: '#FFF3E2', glowStrength: 0.12 });
  for (let i = 0; i < 9; i++) {
    const s = range(rng, 1.4, 2.8);
    const at = group([i * (LENGTH / 9) + range(rng, 0, 4), range(rng, 13, 27), range(rng, -62, -46)], g);
    for (const [x, y, r] of [
      [-1.5, -0.1, 0.75],
      [-0.5, 0.35, 1.05],
      [0.7, 0.15, 0.9],
      [1.7, -0.15, 0.62],
    ] as const) {
      part(sphere(r * s, 14), puff, { at: [x * s, y * s, 0], scale: [1.15, 0.8, 0.8], shadow: false }, at);
    }
  }
  return g;
}

/** The bank at the end of the street, which is where the money goes. */
function bankFront({ x, y, w }: Block, g: Group): void {
  const stone = clay('#FBF1DC', { rough: 0.8 });
  const body = laneBox(x, y, w, y - ROAD);
  part(tiled(body.geometry, 2.4, 2.9, 2), facade('#E9DCC0'), { at: body.at }, g);
  part(roundedBox(w + 0.6, 1, 4.4, 0.12, 2), stone, { at: [x + w / 2, y, MIDDLE] }, g);
  for (let at = 0.8; at < w; at += 2.4) {
    part(cylinder(0.42, 0.5, y - ROAD - 1, 18), stone, { at: [x + at, (y + ROAD) / 2, LANE.front + 0.1] }, g);
  }
  const sign = board('BANK', 5.4, 1.7, LIME, INK);
  sign.position.set(x + 3.4, y - 6.4, LANE.front + 0.75);
  g.add(sign);
}

export const STREET_LOOK: Look = {
  sky: ['#4FA6EC', '#FFE9C9'],
  fog: { color: '#F6E6D2', near: 19, far: 92 },
  sun: { color: '#FFF0D0', intensity: 3.1, from: [-9, 17, 13] },
  ambient: { sky: '#CFE8FF', ground: '#E8B98A', intensity: 1 },
  vignette: 0.16,
};

export function createStreet(level: Level): Place {
  const root = new Group();
  const rng = createRng(11);
  const stretches = new Stretches();
  const names = [...SHOPS, ...SHOPS_2];
  const roofs: Spot[][] = [[], [], []];
  /** Where something else stands behind the lane. */
  const busy = [level.checkpoint[0], level.box[0] + 1.2, ...level.signs.map(({ x }) => x)];
  for (const [i, block] of level.blocks.entries()) {
    const g = stretches.at(block.x + block.w / 2);
    if (block.h !== undefined) crates(block, g);
    else if (i === level.blocks.length - 1) bankFront(block, g);
    else {
      shop(block, names[i % names.length] ?? 'SALE', PAINT[(i * 3) % PAINT.length] ?? PAINT[0], rng, g);
      for (let x = block.x + 1.3; x < block.x + block.w - 1; x += range(rng, 2.2, 4.4)) {
        if (busy.some((at) => Math.abs(at - x) < 1.9)) continue;
        roofs[int(rng, roofs.length)]?.push({
          x,
          y: block.y,
          z: range(rng, -2, -1.7),
          size: range(rng, 0.8, 1.1),
        });
      }
    }
  }
  const decks = level.decks.map((deck, i) => {
    const model = awning(deck, i);
    const behind = stretches.at(deck.x + deck.w / 2);
    shopBehind(deck.x, deck.w, deck.y + range(rng, 2.6, 4.4), rng, behind);
    root.add(model);
    return model;
  });
  signposts(level, '#5B6479', stretches);
  stretches.bake(root);

  const chimney = new Group();
  part(roundedBox(0.62, 1, 0.62, 0.07, 2), clay('#C9704F', { rough: 0.95 }), { at: [0, 0.5, 0] }, chimney);
  part(roundedBox(0.76, 0.16, 0.76, 0.05, 1), cream, { at: [0, 1, 0] }, chimney);
  for (const x of [-0.15, 0.15])
    part(cylinder(0.1, 0.12, 0.32, 10), clay('#A9553A'), { at: [x, 1.22, 0] }, chimney);
  const planter = new Group();
  part(roundedBox(1.3, 0.42, 0.5, 0.08, 2), clay('#F2E4C8', { rough: 0.9 }), { at: [0, 0.21, 0] }, planter);
  for (const [x, r] of [
    [-0.42, 0.3],
    [0, 0.38],
    [0.42, 0.3],
  ] as const) {
    part(sphere(r, 12), clay('#6DBB62', { rough: 0.95 }), { at: [x, 0.55, 0] }, planter);
  }
  const fan = new Group();
  part(roundedBox(1, 0.8, 0.7, 0.1, 2), clay('#DDE3EA', { rough: 0.5 }), { at: [0, 0.46, 0] }, fan);
  part(
    cylinder(0.28, 0.28, 0.04, 20),
    clay('#8D98A8', { rough: 0.6 }),
    { at: [0, 0.48, 0.35], turn: [Math.PI / 2, 0, 0] },
    fan,
  );
  const crowds = [chimney, planter, fan].map((model, i) => new Crowd(model, roofs[i] ?? []));

  const last = level.blocks.at(-1)?.x ?? 0;
  const along = (every: [number, number], z: [number, number], size: [number, number]): Spot[] => {
    const spots: Spot[] = [];
    for (let x = -30; x < last + 30; x += range(rng, every[0], every[1])) {
      spots.push({
        x,
        y: ROAD,
        z: range(rng, z[0], z[1]),
        size: range(rng, size[0], size[1]),
        turn: range(rng, 0, 6),
      });
    }
    return spots;
  };
  // Tree tops between the camera and the shops, low enough to stay out of the way.
  crowds.push(new Crowd(tree(rng, 1), along([9, 19], [5.4, 7], [1.15, 1.4]), false));
  const lamp = new Group();
  const iron = clay('#46506A', { rough: 0.5 });
  part(cylinder(0.07, 0.11, 4.4, 10), iron, { at: [0, 2.2, 0] }, lamp);
  part(sphere(0.32, 14), clay('#FFF4CF', { rough: 0.3 }), { at: [0, 4.6, 0] }, lamp);
  crowds.push(new Crowd(lamp, along([7, 7], [-4.6, -4.6], [1, 1])));
  root.add(...crowds);

  const backdrops = [new Backdrop(town(), LENGTH), new Backdrop(clouds(), LENGTH)];
  root.add(...backdrops);
  const disc = ownClay('#FFF0B8', { glow: '#FFDC8A', glowStrength: 1.2 });
  disc.fog = false;
  const sun = part(sphere(5, 32), disc, { shadow: false }, root);

  const ground = ownClay('#FFFFFF', { rough: 1 });
  const { x, z } = positionWorld;
  const band = (from: number, to: number) =>
    smoothstep(from - 0.04, from + 0.04, z).mul(smoothstep(to + 0.04, to - 0.04, z));
  const dash = smoothstep(0.46, 0.5, x.mul(0.3).fract()).mul(band(-7.6, -7.4));
  const slabs = mix(
    color('#EADCC2'),
    color('#D3C2A0'),
    float(1).sub(smoothstep(0.02, 0.05, x.mul(0.6).fract())),
  );
  const road = mix(color('#737B94'), color('#FFFFFF'), dash);
  ground.colorNode = mix(slabs, road, band(-10, -5));
  const floor = part(new PlaneGeometry(260, 110), ground, { turn: [-Math.PI / 2, 0, 0] }, root);
  floor.castShadow = false;

  const cars = (['#FF5A4D', '#FFFFFF', '#FFC93C', '#4DA3FF', '#8E6CF0', '#2FB58A'] as const).map(
    (paint, i) => {
      const car = new Group();
      part(roundedBox(2.7, 0.75, 1.3, 0.25, 2), clay(paint, { rough: 0.35 }), { at: [0, 0.7, 0] }, car);
      part(roundedBox(1.5, 0.66, 1.1, 0.2, 2), clay('#2D3A55', { rough: 0.2 }), { at: [-0.1, 1.25, 0] }, car);
      for (const wx of [-0.8, 0.8]) {
        for (const wz of [-0.55, 0.55]) {
          part(
            cylinder(0.3, 0.3, 0.24, 16),
            clay('#20222B'),
            { at: [wx, 0.3, wz], turn: [Math.PI / 2, 0, 0] },
            car,
          );
        }
      }
      const model = bake(car);
      model.position.set(0, ROAD, i % 2 ? -6.2 : -8.8);
      root.add(model);
      return { model, start: i * 13, speed: i % 2 ? 5 : -6.2 };
    },
  );

  return {
    look: STREET_LOOK,
    tone: 'light',
    root,
    decks,
    update(sight) {
      for (const crowd of crowds) crowd.show(sight);
      for (const backdrop of backdrops) backdrop.show(sight);
      floor.position.set(sight.x, ROAD, -45);
      sun.position.set(sight.x + 25, 19, -84);
      const span = 78;
      for (const { model, start, speed } of cars) {
        const at = start + speed * sight.time - sight.x;
        model.position.x = sight.x + (((at % span) + span) % span) - span / 2;
      }
    },
  };
}
