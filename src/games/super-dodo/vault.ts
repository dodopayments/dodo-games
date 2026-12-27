import { color, mix, positionWorld, step, uniform } from 'three/tsl';
import { Group, PlaneGeometry } from 'three/webgpu';
import { drawnTexture } from '../../engine/labels.ts';
import { clay, INK, LIME, ownClay } from '../../engine/materials.ts';
import { TAU } from '../../engine/math.ts';
import {
  bake,
  capsule,
  cone,
  cylinder,
  extruded,
  part,
  roundedBox,
  sphere,
  torus,
} from '../../engine/models/shapes.ts';
import { chance, createRng, type Rng, range } from '../../engine/rng.ts';
import type { Look } from '../../engine/stage.ts';
import type { Deck, Level } from './levels.ts';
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

const FLOOR = -11;
/** Where the wall of safe-deposit boxes stands. */
const WALL = -10;
const LENGTH = 48;
const TUBE = { y: 13.2, z: -5.2 };

export const VAULT_LOOK: Look = {
  sky: ['#0A2029', '#16424B'],
  fog: { color: '#0F3640', near: 18, far: 52 },
  sun: { color: '#FFE6BC', intensity: 2.7, from: [-7, 15, 15] },
  ambient: { sky: '#A7E4EE', ground: '#5A3A1C', intensity: 1.05 },
  bloom: { strength: 0.55 },
  vignette: 0.34,
};

const brass = clay('#D9A23F', { rough: 0.32, metal: 0.55 });
/** The same metal in the shade, so that nothing at the back looks like a coin. */
const bronze = clay('#8C6A3C', { rough: 0.5, metal: 0.4 });
const steel = clay('#B9C9CF', { rough: 0.42, metal: 0.25 });
const dark = clay('#16303A', { rough: 0.6 });

const plates = () =>
  wall('vault-plate', (ctx, size) => {
    ctx.fillStyle = '#3F8492';
    ctx.fillRect(0, 0, size, size);
    const shade = ctx.createLinearGradient(0, 0, 0, size);
    shade.addColorStop(0, 'rgb(255 255 255 / 14%)');
    shade.addColorStop(1, 'rgb(0 20 30 / 18%)');
    ctx.fillStyle = shade;
    ctx.fillRect(10, 10, size - 20, size - 20);
    ctx.strokeStyle = '#2A6170';
    ctx.lineWidth = 9;
    ctx.strokeRect(4, 4, size - 8, size - 8);
    ctx.strokeStyle = 'rgb(255 255 255 / 22%)';
    ctx.lineWidth = 3;
    ctx.strokeRect(13, 13, size - 26, size - 26);
    for (const x of [30, size - 30]) {
      for (const y of [30, size - 30]) {
        ctx.fillStyle = '#255663';
        ctx.beginPath();
        ctx.arc(x + 1, y + 2, 9, 0, TAU);
        ctx.fill();
        ctx.fillStyle = '#9AD0D8';
        ctx.beginPath();
        ctx.arc(x, y, 6, 0, TAU);
        ctx.fill();
      }
    }
  });

/** Four by five drawers with a brass lock each. A few have been left with a light on. */
const drawers = () => {
  const each = (size: number, draw: (x: number, y: number, w: number, h: number, i: number) => void) => {
    for (let i = 0; i < 20; i++) {
      draw((i % 4) * (size / 4), Math.floor(i / 4) * (size / 5), size / 4, size / 5, i);
    }
  };
  return wall(
    'vault-drawers',
    (ctx, size) => {
      ctx.fillStyle = '#123640';
      ctx.fillRect(0, 0, size, size);
      each(size, (x, y, w, h, i) => {
        ctx.fillStyle = i % 7 === 3 ? '#2C7280' : i % 3 ? '#235E6C' : '#1F5562';
        ctx.fillRect(x + 3, y + 3, w - 6, h - 6);
        ctx.fillStyle = 'rgb(255 255 255 / 12%)';
        ctx.fillRect(x + 3, y + 3, w - 6, 3);
        ctx.fillStyle = '#4A8793';
        ctx.beginPath();
        ctx.arc(x + w / 2, y + h * 0.56, 5.5, 0, TAU);
        ctx.fill();
        ctx.fillStyle = '#5E9AA5';
        ctx.fillRect(x + w / 2 - 11, y + h * 0.24, 22, 5);
      });
    },
    {
      draw: (ctx, size) => {
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, size, size);
        ctx.fillStyle = '#FFFFFF';
        each(size, (x, y, w, h, i) => {
          if (i === 6 || i === 17) ctx.fillRect(x + w / 2 - 11, y + h * 0.24, 22, 5);
        });
      },
      color: LIME,
      strength: 1.4,
    },
  );
};

const hazard = () =>
  clay('#FFFFFF', {
    rough: 0.55,
    map: drawnTexture('super-hazard', 256, 64, (ctx, w, h) => {
      ctx.fillStyle = '#FFC233';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = INK;
      for (let x = -h; x < w; x += 64) {
        ctx.beginPath();
        ctx.moveTo(x, h);
        ctx.lineTo(x + 32, h);
        ctx.lineTo(x + 32 + h, 0);
        ctx.lineTo(x + h, 0);
        ctx.fill();
      }
    }),
  });

function gear(radius: number, teeth: number): Group {
  const g = new Group();
  const outline: [number, number][] = [];
  for (let i = 0; i < teeth; i++) {
    for (const [at, r] of [
      [0.04, 0.84],
      [0.24, 1],
      [0.5, 1],
      [0.7, 0.84],
    ] as const) {
      const angle = ((i + at) / teeth) * TAU;
      outline.push([Math.cos(angle) * r * radius, Math.sin(angle) * r * radius]);
    }
  }
  part(extruded(`super-gear-${radius}-${teeth}`, outline, 0.5, 0.06), bronze, {}, g);
  const turn: [number, number, number] = [Math.PI / 2, 0, 0];
  part(cylinder(radius * 0.62, radius * 0.62, 0.68, 40), dark, { turn }, g);
  for (let i = 0; i < 3; i++) {
    const spoke = roundedBox(radius * 1.36, radius * 0.17, 0.74, 0.05, 2);
    part(spoke, bronze, { turn: [0, 0, (i * Math.PI) / 3] }, g);
  }
  part(cylinder(radius * 0.2, radius * 0.2, 0.95, 24), steel, { turn }, g);
  return bake(g);
}

/** One of the round doors in the wall, a landmark every now and then. */
function strongroom(radius: number): Group {
  const g = new Group();
  const turn: [number, number, number] = [Math.PI / 2, 0, 0];
  part(cylinder(radius * 1.16, radius * 1.2, 0.7, 56), dark, { turn }, g);
  part(cylinder(radius, radius, 1.3, 56), clay('#5F98A3', { rough: 0.4, metal: 0.3 }), { turn }, g);
  part(torus(radius * 0.9, 0.16), bronze, { at: [0, 0, 0.68] }, g);
  part(torus(radius * 0.42, 0.13), bronze, { at: [0, 0, 1.05] }, g);
  for (let i = 0; i < 3; i++) {
    part(
      capsule(0.12, radius * 1.05),
      bronze,
      { at: [0, 0, 1.05], turn: [0, 0, (i * Math.PI) / 3 + 0.26] },
      g,
    );
  }
  part(sphere(radius * 0.15, 20), steel, { at: [0, 0, 1.05] }, g);
  for (let i = 0; i < 12; i++) {
    const angle = (i / 12) * TAU;
    const at: [number, number, number] = [
      Math.cos(angle) * radius * 0.72,
      Math.sin(angle) * radius * 0.72,
      0.66,
    ];
    part(cylinder(0.17, 0.17, 0.2, 14), steel, { at, turn }, g);
  }
  return g;
}

/** The wall and what stands before it, repeated along the level. */
function hall(): Group {
  const g = new Group();
  const high = 44;
  const face = tiled(new PlaneGeometry(LENGTH, high), 2, 1.55, 4);
  // The drawing has four drawers across and five down.
  const uv = face.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * 0.8);
  part(face, drawers(), { at: [LENGTH / 2, FLOOR + high / 2, WALL] }, g).castShadow = false;
  for (let x = 6; x < LENGTH; x += 12) {
    part(roundedBox(1.5, high, 1, 0.12, 2), dark, { at: [x, FLOOR + high / 2, WALL + 0.5] }, g);
    part(roundedBox(0.24, high, 0.2, 0.05, 1), bronze, { at: [x, FLOOR + high / 2, WALL + 1.05] }, g);
    for (const y of [-3, 6, 15]) {
      part(roundedBox(1.9, 0.5, 1.3, 0.1, 2), bronze, { at: [x, y, WALL + 0.5] }, g);
    }
  }
  const pipe = clay('#2B6A78', { rough: 0.4, metal: 0.3 });
  for (const [y, z, r] of [
    [16.4, -7.2, 0.34],
    [17.4, -7, 0.22],
    [-2.6, -7.6, 0.4],
  ] as const) {
    part(cylinder(r, r, LENGTH, 16), pipe, { at: [LENGTH / 2, y, z], turn: [0, 0, Math.PI / 2] }, g);
    for (let x = 3; x < LENGTH; x += 8) {
      part(cylinder(r * 1.3, r * 1.3, 0.3, 16), bronze, { at: [x, y, z], turn: [0, 0, Math.PI / 2] }, g);
    }
  }
  return g;
}

function treasure(rng: Rng): Group {
  const g = new Group();
  const gold = clay('#F2B632', { rough: 0.3, metal: 0.5 });
  part(sphere(1, 22), gold, { scale: [3.4, 1.7, 2.2] }, g);
  for (let i = 0; i < 26; i++) {
    const angle = range(rng, 0, TAU);
    const out = range(rng, 0.3, 0.98);
    const up = Math.sqrt(1 - out * out);
    part(
      cylinder(0.34, 0.34, 0.09, 16),
      i % 3 ? gold : clay('#FFD978', { rough: 0.3, metal: 0.4 }),
      {
        at: [Math.cos(angle) * out * 3.4, up * 1.72, Math.sin(angle) * out * 2.2],
        turn: [range(rng, -0.7, 0.7), 0, range(rng, -0.7, 0.7)],
      },
      g,
    );
  }
  return g;
}

function lamp(): Group {
  const g = new Group();
  part(cylinder(0.03, 0.03, 9, 6), dark, { at: [0, 4.9, 0], shadow: false }, g);
  part(cone(0.85, 0.62, 28), brass, { at: [0, 0.3, 0], shadow: false }, g);
  const bulb = clay('#FFF2CF', { glow: '#FFC76A', glowStrength: 1.7 });
  part(sphere(0.3, 16), bulb, { at: [0, 0, 0], shadow: false }, g);
  return g;
}

/** A tray or a lift, `w` wide with its top at y = 0. */
function platform({ kind, w }: Deck): Group {
  const g = new Group();
  coping(-w / 2, 0, w, kind === 'ledge' ? brass : steel, g, 2.6);
  part(roundedBox(w - 0.3, 0.34, 1.9, 0.1, 2), dark, { at: [0, -0.42, MIDDLE] }, g);
  part(
    roundedBox(w - 0.1, 0.17, 0.05, 0.02, 1),
    hazard(),
    { at: [0, -0.26, MIDDLE + 1.31], shadow: false },
    g,
  );
  if (kind !== 'ledge') {
    const lampOn = clay(LIME, { glow: LIME, glowStrength: 1.1 });
    for (const side of [-1, 1]) {
      part(sphere(0.1, 12), lampOn, { at: [side * (w / 2 - 0.3), -0.44, 0.38], shadow: false }, g);
    }
    part(roundedBox(0.7, 0.5, 0.5, 0.08, 2), brass, { at: [0, -0.4, -1.75] }, g);
  }
  return bake(g);
}

/** What a moving platform runs along, or what holds up one that does not move. */
function track({ x, y, w, move }: Deck, g: Group): void {
  const z = -2.25;
  const middle = x + w / 2;
  if (!move) {
    for (const side of [-1, 1]) {
      const at: [number, number, number] = [middle + side * (w / 2 - 0.2), y + 10, -0.6];
      part(cylinder(0.045, 0.045, 20, 8), steel, { at, shadow: false }, g);
    }
    return;
  }
  const long = Math.abs(move.x + move.y) + 1.6;
  const centre: [number, number, number] = [middle + move.x / 2, y - 0.4 + move.y / 2, z];
  const [wide, high] = move.x ? [long, 0.34] : [0.34, long];
  part(roundedBox(wide, high, 0.2, 0.08, 2), dark, { at: centre }, g);
  part(
    roundedBox(wide - 0.3 * Number(wide > 1), high - 0.3 * Number(high > 1), 0.24, 0.03, 1).clone(),
    steel,
    { at: centre, scale: move.x ? [1, 0.3, 1] : [0.3, 1, 1] },
    g,
  );
  for (const side of [-0.5, 0.5]) {
    const at: [number, number, number] = [
      centre[0] + (move.x ? side * long : 0),
      centre[1] + (move.x ? 0 : side * long),
      z,
    ];
    part(cylinder(0.3, 0.3, 0.36, 20), dark, { at, turn: [Math.PI / 2, 0, 0] }, g);
  }
}

export function createVault(level: Level): Place {
  const root = new Group();
  const rng = createRng(23);
  const stretches = new Stretches();
  const clock = uniform(0);
  /** The middles of the housings above the lasers. */
  const housings = new Set(level.lasers.map(({ x }) => x));

  /** Rubber with lime arrows that run the way the belt does. */
  const rubber = (speed: number) => {
    const material = ownClay('#FFFFFF', { rough: 0.85 });
    const { x, z } = positionWorld;
    const along = x.sub(clock.mul(speed)).add(
      z
        .add(0.5)
        .abs()
        .mul(Math.sign(speed) * 0.8),
    );
    const arrow = step(0.72, along.mul(0.62).fract()).mul(step(z.add(0.5).abs(), 0.62));
    material.colorNode = mix(color('#1B2A30'), color('#A8D81C'), arrow);
    return material;
  };

  for (const [i, { x, y, w, h, belt }] of level.blocks.entries()) {
    const g = stretches.at(x + w / 2);
    const tall = h ?? y - FLOOR;
    const inner = laneBox(x + 0.05, y - 0.1, w - 0.1, tall - 0.12);
    part(tiled(inner.geometry, 1.9, 1.9, 1), plates(), { at: inner.at }, g);
    if (h !== undefined && w < 2 && housings.has(x + w / 2)) {
      // The housing of a laser: it only matters where it ends.
      part(
        roundedBox(w + 0.24, 0.5, 3.7, 0.08, 2),
        hazard(),
        { at: [x + w / 2, y - tall + 0.24, MIDDLE] },
        g,
      );
      continue;
    }
    if (i === level.blocks.length - 1) {
      const sign = board('MAIN SAFE', 5.4, 1.2, LIME, INK);
      sign.position.set(x + 3.4, y - 7.6, LANE.front + 0.2);
      g.add(sign);
      continue;
    }
    if (belt) {
      const top = part(
        roundedBox(w, 0.3, LANE.front - LANE.back + 0.3, 0.12, 3),
        rubber(belt),
        { at: [x + w / 2, y - 0.15, MIDDLE] },
        root,
      );
      top.castShadow = false;
      for (let at = 0.45; at < w; at += 0.72) {
        const turn: [number, number, number] = [Math.PI / 2, 0, 0];
        part(cylinder(0.2, 0.2, 0.14, 16), steel, { at: [x + at, y - 0.46, LANE.front + 0.12], turn }, g);
      }
      part(
        roundedBox(w + 0.1, 0.1, 0.1, 0.04, 2),
        clay(LIME, { rough: 0.45 }),
        { at: [x + w / 2, y - 0.06, LANE.front + 0.2] },
        g,
      );
      continue;
    }
    coping(x, y, w, steel, g);
    part(roundedBox(w - 0.1, 0.12, 0.1, 0.04, 1), brass, { at: [x + w / 2, y - 0.52, LANE.front + 0.03] }, g);
  }

  const decks = level.decks.map((deck) => {
    track(deck, stretches.at(deck.x + deck.w / 2));
    const model = platform(deck);
    root.add(model);
    return model;
  });
  signposts(level, '#D9A23F', stretches);
  // Between the pillars, which stand every twelve units.
  const doors: [number, number][] = [
    [12, 9.5],
    [72, 13],
    [132, 4],
    [192, 12.5],
    [240, 12],
  ];
  for (const [x, y] of doors) {
    const door = strongroom(4.2);
    door.position.set(x, y, WALL + 0.4);
    stretches.at(x).add(door);
  }
  stretches.bake(root);

  const last = level.box[0];
  const lamps: Spot[] = [];
  const piles: Spot[] = [];
  for (let x = -18; x < last + 24; x += 8.5) {
    lamps.push({
      x: x + range(rng, -0.8, 0.8),
      y: range(rng, 11.4, 13),
      z: -3.6,
      size: range(rng, 0.9, 1.2),
    });
  }
  for (let x = -20; x < last + 24; x += range(rng, 4, 8)) {
    piles.push({
      x,
      y: FLOOR - 0.3,
      z: range(rng, -7, -4),
      size: range(rng, 0.8, 1.7),
      turn: range(rng, 0, 6),
    });
  }
  const crowds = [new Crowd(lamp(), lamps, false), new Crowd(treasure(rng), piles)];
  const backdrop = new Backdrop(hall(), LENGTH);
  root.add(...crowds, backdrop);
  const floor = part(
    new PlaneGeometry(200, 40),
    clay('#B98523', { rough: 0.45, metal: 0.4 }),
    { turn: [-Math.PI / 2, 0, 0] },
    root,
  );

  const big = gear(2.5, 14);
  const small = gear(1.5, 9);
  const gears: { model: Group; pace: number }[] = [];
  for (let x = -6; x < last + 16; x += range(rng, 13, 21)) {
    const y = range(rng, -1, 10);
    if (doors.some(([at]) => Math.abs(at - x - 1) < 8.5)) continue;
    const up = chance(rng, 0.5) ? 1 : -1;
    for (const [model, dx, dy, pace] of [
      [big.clone(), 0, 0, 0.35],
      [small.clone(), 2.9, up * 2.45, -0.35 * (14 / 9)],
    ] as const) {
      model.position.set(x + dx, y + dy, WALL + 1.9);
      root.add(model);
      gears.push({ model, pace });
    }
  }

  // Payments on their way through the building, by tube.
  const glass = ownClay('#BFF2FF', { rough: 0.1, opacity: 0.2 });
  const tube = part(cylinder(0.5, 0.5, 90, 18), glass, { turn: [0, 0, Math.PI / 2], shadow: false }, root);
  const pod = new Group();
  part(capsule(0.3, 0.7), clay(LIME, { glow: LIME, glowStrength: 0.6 }), { turn: [0, 0, Math.PI / 2] }, pod);
  for (const side of [-0.42, 0.42]) {
    part(cylinder(0.36, 0.36, 0.16, 16), dark, { at: [side, 0, 0], turn: [0, 0, Math.PI / 2] }, pod);
  }
  const podModel = bake(pod);
  const pods = [0, 1, 2, 3, 4].map((i) => {
    const model = i ? podModel.clone() : podModel;
    root.add(model);
    return model;
  });
  floor.castShadow = false;

  return {
    look: VAULT_LOOK,
    tone: 'dark',
    root,
    decks,
    update(sight) {
      const { x, time } = sight;
      clock.value = time;
      for (const crowd of crowds) crowd.show(sight);
      backdrop.show(sight);
      floor.position.set(x, FLOOR, -8);
      tube.position.set(x, TUBE.y, TUBE.z);
      for (const { model, pace } of gears) model.rotation.z = time * pace;
      const span = 70;
      for (const [i, model] of pods.entries()) {
        const at = i * 14.5 + time * 13 - x;
        model.position.set(x + (((at % span) + span) % span) - span / 2, TUBE.y, TUBE.z);
      }
    },
  };
}
