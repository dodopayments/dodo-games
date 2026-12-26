import { color, floor, mix, mod, mx_noise_float, positionWorld, smoothstep, vec3 } from 'three/tsl';
import { Group, type Object3D, PlaneGeometry } from 'three/webgpu';
import { labelTexture } from '../../engine/labels.ts';
import { clay, INK, LIME, ownClay } from '../../engine/materials.ts';
import { approach } from '../../engine/math.ts';
import { bake, cone, cylinder, group, part, roundedBox, sphere } from '../../engine/models/shapes.ts';
import { reducedMotion } from '../../engine/motion.ts';
import { createRng, int, pick, type Rng, range } from '../../engine/rng.ts';

/** The street wall. Customers come in through the open door in it. */
export const WALL_Z = -8;
export const DOOR = { x: 6.1, w: 2.1, h: 3.3 } as const;
const WINDOW = { left: -5.6, right: 4, bottom: 1.05, top: 4.2 } as const;
const WALL_H = 9;

/** Payment colours are blue, orange, violet and teal, so the shop keeps to brick, mustard, sage and cream. */
const GOODS = ['#B4483C', '#D9A441', '#EFE4CF', '#71875A', '#C67C58', '#7E3F47', '#E6CFA0', '#4F6351'];
const WOOD = '#A9713F';
const DARK_WOOD = '#7A4C2A';
const PLASTER = '#F2E1C4';
const PANEL = '#6F7F5C';

function goods(rng: Rng, shelf: Group, width: number, y: number, room: number): void {
  let x = -width / 2 + 0.14;
  while (x < width / 2 - 0.2) {
    const paint = clay(pick(rng, GOODS), { rough: 0.6 });
    const label = clay('#FBF4E4', { rough: 0.8 });
    const count = 2 + int(rng, 3);
    const kind = int(rng, 4);
    const h = room * range(rng, 0.5, 0.82);
    const w = kind === 1 ? range(rng, 0.24, 0.36) : range(rng, 0.19, 0.25);
    for (let i = 0; i < count && x + w < width / 2 - 0.05; i++) {
      const at = (up: number, out = 0): [number, number, number] => [x + w / 2, y + up, out];
      if (kind === 0) {
        part(cylinder(w * 0.46, w * 0.46, h * 0.8, 14), paint, { at: at(h * 0.4) }, shelf);
        part(cylinder(w * 0.475, w * 0.475, h * 0.34, 14), label, { at: at(h * 0.4), shadow: false }, shelf);
      } else if (kind === 1) {
        part(roundedBox(w * 0.92, h, 0.26, 0.02, 1), paint, { at: at(h / 2) }, shelf);
        part(
          roundedBox(w * 0.6, h * 0.3, 0.02, 0.006, 1),
          label,
          { at: at(h * 0.58, 0.135), shadow: false },
          shelf,
        );
      } else if (kind === 2) {
        part(cylinder(w * 0.4, w * 0.42, h * 0.62, 14), paint, { at: at(h * 0.31) }, shelf);
        part(cylinder(w * 0.15, w * 0.32, h * 0.18, 12), paint, { at: at(h * 0.71) }, shelf);
        part(cylinder(w * 0.17, w * 0.17, h * 0.1, 10), label, { at: at(h * 0.85) }, shelf);
      } else {
        part(
          sphere(w * 0.46, 14),
          paint,
          { at: at(h * 0.32), scale: [1, (h * 0.32) / (w * 0.46), 1] },
          shelf,
        );
        part(cylinder(w * 0.34, w * 0.34, h * 0.12, 14), label, { at: at(h * 0.66) }, shelf);
      }
      x += w;
    }
    x += range(rng, 0.03, 0.12);
  }
}

function shelving(rng: Rng, width: number, rows: number): Group {
  const g = new Group();
  const wood = clay(WOOD, { rough: 0.7 });
  const room = 0.72;
  const height = rows * room + 0.24;
  part(
    roundedBox(width, height, 0.06, 0.02, 1),
    clay(DARK_WOOD, { rough: 0.8 }),
    { at: [0, height / 2, -0.24] },
    g,
  );
  for (const x of [-1, 1]) {
    part(
      roundedBox(0.09, height + 0.08, 0.56, 0.03, 2),
      wood,
      { at: [x * (width / 2 + 0.03), height / 2, 0] },
      g,
    );
  }
  part(roundedBox(width + 0.24, 0.1, 0.64, 0.03, 2), wood, { at: [0, height + 0.08, 0] }, g);
  for (let row = 0; row < rows; row++) {
    const y = 0.16 + row * room;
    part(roundedBox(width, 0.07, 0.54, 0.02, 1), wood, { at: [0, y, 0] }, g);
    goods(rng, g, width, y + 0.035, room - 0.09);
  }
  return g;
}

/** Slanted wooden crates heaped with fruit. */
function produce(rng: Rng): Group {
  const g = new Group();
  const wood = clay(WOOD, { rough: 0.8 });
  part(roundedBox(3.1, 0.5, 1, 0.05), clay(DARK_WOOD, { rough: 0.8 }), { at: [0, 0.25, 0] }, g);
  ['#B4483C', '#D9A441', '#71875A'].forEach((fruit, i) => {
    const crate = group([(i - 1) * 1.02, 0.68, 0.05], g);
    crate.rotation.x = 0.36;
    part(roundedBox(0.96, 0.08, 1.02, 0.02, 1), wood, { at: [0, -0.1, 0] }, crate);
    for (const side of [-1, 1]) {
      part(roundedBox(0.96, 0.26, 0.06, 0.02, 1), wood, { at: [0, 0, side * 0.5] }, crate);
      part(roundedBox(0.06, 0.26, 1.02, 0.02, 1), wood, { at: [side * 0.46, 0, 0] }, crate);
    }
    for (let n = 0; n < 20; n++) {
      const at: [number, number, number] = [
        ((n % 5) - 2) * 0.175 + range(rng, -0.02, 0.02),
        0.08 + range(rng, 0, 0.09),
        (Math.floor(n / 5) - 1.5) * 0.225,
      ];
      part(sphere(0.115, 10), clay(fruit, { rough: 0.45 }), { at }, crate);
    }
  });
  return g;
}

function plant(size: number): Group {
  const g = new Group();
  part(cylinder(0.3, 0.22, 0.46, 20), clay('#B9623F', { rough: 0.8 }), { at: [0, 0.23, 0] }, g);
  for (let i = 0; i < 9; i++) {
    const angle = i * 2.4;
    const lean = 0.25 + (i % 3) * 0.24;
    const green = clay(i % 2 ? '#5E7F4C' : '#7C9A5C', { rough: 0.8 });
    part(
      sphere(0.2, 12),
      green,
      {
        at: [Math.cos(angle) * lean * 0.8, 1.08 - lean * 0.45, Math.sin(angle) * lean * 0.8],
        turn: [Math.sin(angle) * lean, 0, -Math.cos(angle) * lean],
        scale: [0.55, 2.1, 0.55],
      },
      g,
    );
  }
  g.scale.setScalar(size);
  return g;
}

function streetWall(): Group {
  const g = new Group();
  const plaster = clay(PLASTER, { rough: 0.95 });
  const panel = clay(PANEL, { rough: 0.8 });
  const frame = clay('#FBF6EA', { rough: 0.6 });
  const block = (left: number, right: number, bottom: number, top: number, material = plaster, depth = 0.3) =>
    part(
      roundedBox(right - left, top - bottom, depth, 0.01, 1),
      material,
      { at: [(left + right) / 2, (bottom + top) / 2, WALL_Z], shadow: false },
      g,
    );
  const { left, right, bottom, top } = WINDOW;
  const doorLeft = DOOR.x - DOOR.w / 2;
  const doorRight = DOOR.x + DOOR.w / 2;
  block(-15, left, bottom, WALL_H);
  block(left, right, top, WALL_H);
  block(right, doorLeft, bottom, WALL_H);
  block(doorLeft, doorRight, DOOR.h, WALL_H);
  block(doorRight, 16, bottom, WALL_H);
  block(-15, doorLeft, 0, bottom, panel, 0.36);
  block(doorRight, 16, 0, bottom, panel, 0.36);
  block(-15, doorLeft, bottom - 0.06, bottom + 0.06, frame, 0.5);
  block(doorRight, 16, bottom - 0.06, bottom + 0.06, frame, 0.5);

  for (let i = 0; i <= 4; i++) {
    const x = left + ((right - left) * i) / 4;
    part(roundedBox(0.13, top - bottom, 0.34, 0.03, 2), frame, { at: [x, (top + bottom) / 2, WALL_Z] }, g);
  }
  part(roundedBox(right - left, 0.1, 0.3, 0.03, 2), frame, { at: [(left + right) / 2, 3.35, WALL_Z] }, g);
  part(
    roundedBox(right - left + 0.3, 0.16, 0.7, 0.04, 2),
    frame,
    { at: [(left + right) / 2, bottom, WALL_Z + 0.2] },
    g,
  );
  for (const x of [doorLeft, doorRight])
    part(roundedBox(0.16, DOOR.h, 0.42, 0.04, 2), frame, { at: [x, DOOR.h / 2, WALL_Z] }, g);
  part(roundedBox(DOOR.w + 0.3, 0.18, 0.42, 0.04, 2), frame, { at: [DOOR.x, DOOR.h, WALL_Z] }, g);

  // Striped awnings over the window and the door, scalloped along the front.
  const awning = (from: number, to: number, y: number) => {
    const count = Math.round((to - from) / 0.6);
    const w = (to - from) / count;
    for (let i = 0; i < count; i++) {
      const cloth = clay(i % 2 ? '#FBF6EA' : '#C2513F', { rough: 0.85 });
      const x = from + w * (i + 0.5);
      part(roundedBox(w, 0.05, 0.95, 0.01, 1), cloth, { at: [x, y, WALL_Z + 0.55], turn: [0.5, 0, 0] }, g);
      part(roundedBox(w, 0.24, 0.05, 0.01, 1), cloth, { at: [x, y - 0.35, WALL_Z + 0.97] }, g);
      part(
        cylinder(w / 2, w / 2, 0.05, 20),
        cloth,
        { at: [x, y - 0.46, WALL_Z + 0.97], turn: [Math.PI / 2, 0, 0] },
        g,
      );
    }
  };
  awning(left - 0.3, right + 0.3, 4.75);
  return g;
}

/** Shops and trees over the road, bright and simple so they stay behind the queue. */
function street(): Group {
  const g = new Group();
  const flat = (w: number, d: number, paint: string, y: number, z: number) =>
    part(
      new PlaneGeometry(w, d),
      clay(paint, { rough: 1 }),
      { at: [0, y, z], turn: [-Math.PI / 2, 0, 0], shadow: false },
      g,
    );
  flat(90, 5, '#E9DCC4', -0.03, -10.6);
  flat(90, 8, '#A7A3A0', -0.05, -17);
  flat(90, 40, '#E9DCC4', -0.04, -41);
  for (let i = 0; i < 12; i++) {
    part(
      roundedBox(1.7, 0.01, 0.16, 0.004, 1),
      clay('#FFFFFF'),
      { at: [i * 3.6 - 20, -0.03, -17], shadow: false },
      g,
    );
  }
  const fronts = ['#F0C9A0', '#E9A98A', '#F5DDA6', '#D8C6A6', '#EBB9A0', '#F3E2BE'];
  let x = -24;
  for (let i = 0; i < 9; i++) {
    const w = 5 + ((i * 7) % 4);
    const h = 7 + ((i * 5) % 5);
    const middle = x + w / 2;
    part(
      roundedBox(w - 0.1, h, 4, 0.1, 2),
      clay(fronts[i % 6] ?? PLASTER, { rough: 0.95 }),
      { at: [middle, h / 2, -25], shadow: false },
      g,
    );
    part(
      roundedBox(w + 0.2, 0.35, 4.4, 0.08, 2),
      clay('#FBF3E2'),
      { at: [middle, h, -25], shadow: false },
      g,
    );
    const pane = clay('#CFE3E6', { rough: 0.25 });
    for (let row = 0; row < 3; row++) {
      for (const side of [-1, 1]) {
        const y = 4 + row * 2.2;
        if (y > h - 1) continue;
        part(
          roundedBox(1, 1.3, 0.1, 0.03, 1),
          pane,
          { at: [middle + side * w * 0.23, y, -22.98], shadow: false },
          g,
        );
      }
    }
    part(roundedBox(w * 0.74, 2, 0.1, 0.03, 1), pane, { at: [middle, 1.3, -22.98], shadow: false }, g);
    const shade = clay(i % 2 ? '#71875A' : '#C2513F', { rough: 0.9 });
    part(
      roundedBox(w * 0.84, 0.12, 1, 0.03, 1),
      shade,
      { at: [middle, 2.7, -22.5], turn: [0.4, 0, 0], shadow: false },
      g,
    );
    x += w;
  }
  for (const at of [-11, -4.5, 1.5, 9.5]) {
    part(cylinder(0.12, 0.16, 2, 10), clay('#7A5236'), { at: [at, 1, -12.4], shadow: false }, g);
    part(
      sphere(1, 16),
      clay('#7FA35C', { rough: 0.95 }),
      { at: [at, 2.7, -12.4], scale: [1, 1.15, 1], shadow: false },
      g,
    );
    part(sphere(0.7, 14), clay('#92B56A', { rough: 0.95 }), { at: [at + 0.6, 2.2, -12.2], shadow: false }, g);
  }
  return g;
}

function van(): Group {
  const g = new Group();
  part(
    roundedBox(3.4, 1.5, 1.6, 0.25),
    clay('#FBF6EA', { rough: 0.45 }),
    { at: [0, 1.15, 0], shadow: false },
    g,
  );
  part(
    roundedBox(3.44, 0.35, 1.64, 0.1),
    clay('#C2513F', { rough: 0.45 }),
    { at: [0, 0.75, 0], shadow: false },
    g,
  );
  part(
    roundedBox(0.9, 0.55, 1.64, 0.08),
    clay('#4C5A63', { rough: 0.2 }),
    { at: [1.05, 1.5, 0], shadow: false },
    g,
  );
  for (const x of [-1, 1])
    part(
      cylinder(0.36, 0.36, 1.7, 20),
      clay('#2B2A2E'),
      { at: [x, 0.36, 0], turn: [Math.PI / 2, 0, 0], shadow: false },
      g,
    );
  return bake(g);
}

/** Open on one side, closed on the other. */
function doorSign(): Group {
  const g = new Group();
  part(roundedBox(1.02, 0.54, 0.08, 0.03, 2), clay(INK), {}, g);
  for (const [text, paint, side] of [
    ['Open', LIME, 1],
    ['Closed', '#FF4757', -1],
  ] as const) {
    const map = labelTexture(text, { color: paint, background: INK, width: 256, height: 128, size: 92 });
    const face = clay('#FFFFFF', { rough: 0.7, map });
    part(
      roundedBox(0.94, 0.46, 0.02, 0.006, 1),
      face,
      { at: [0, 0, side * 0.04], turn: [0, side > 0 ? 0 : Math.PI, 0], shadow: false },
      g,
    );
  }
  return g;
}

export interface Shop {
  root: Object3D;
  update(closed: boolean, dt: number): void;
}

export function createShop(): Shop {
  const root = new Group();
  const rng = createRng(20251126);

  // Terracotta tiles with sunlight falling in through the window.
  const tiles = ownClay('#FFFFFF', { rough: 0.75 });
  const { x, z } = positionWorld;
  const tone = mx_noise_float(vec3(floor(x), floor(z), 0).mul(3.7))
    .mul(0.5)
    .add(0.5);
  const checker = mod(floor(x).add(floor(z)), 2);
  const seam = smoothstep(0.47, 0.49, x.fract().sub(0.5).abs()).max(
    smoothstep(0.47, 0.49, z.fract().sub(0.5).abs()),
  );
  const base = mix(color('#D9A67C'), color('#E6BE94'), checker.mul(0.75).add(tone.mul(0.25)));
  const across = x.sub(z.add(8).mul(0.42));
  const pane = across.sub(WINDOW.left).div((WINDOW.right - WINDOW.left) / 4);
  const beam = smoothstep(0, 0.1, pane)
    .mul(smoothstep(4, 3.9, pane))
    .mul(smoothstep(0.5, 0.45, pane.fract().sub(0.5).abs()))
    .mul(smoothstep(-7.7, -7.4, z))
    .mul(smoothstep(-4.3, -4.8, z));
  tiles.colorNode = mix(mix(base, color('#C08E68'), seam.mul(0.7)), color('#FFF0CC'), beam.mul(0.72));
  const ground = part(new PlaneGeometry(44, 16), tiles, { at: [0, 0, 0], turn: [-Math.PI / 2, 0, 0] }, root);
  ground.castShadow = false;

  const still = new Group();
  still.add(streetWall());
  const stand = (thing: Object3D, px: number, pz: number, turn = 0) => {
    thing.position.set(px, 0, pz);
    thing.rotation.y = turn;
    still.add(thing);
  };
  for (const [px, width] of [
    [-7.9, 3.2],
    [-11.4, 3.2],
    [9.2, 3],
    [12.5, 3],
  ] as const) {
    stand(shelving(rng, width, 5), px, WALL_Z + 0.55);
  }
  for (const pz of [-5.2, -1.6]) {
    stand(shelving(rng, 3.3, 5), -8.6, pz, Math.PI / 2);
    stand(shelving(rng, 3.3, 5), 10.2, pz, -Math.PI / 2);
  }
  stand(produce(rng), -3.7, -6.2, 0.06);
  stand(plant(1.25), 4.6, WALL_Z + 0.85);
  stand(plant(0.95), 8, WALL_Z + 0.9);
  stand(plant(1), -6.1, WALL_Z + 0.8);
  still.add(street());
  root.add(bake(still));

  const sign = doorSign();
  sign.position.set(DOOR.x, DOOR.h + 0.62, WALL_Z + 0.25);
  root.add(sign);

  const cord = clay('#3A2C22');
  const brass = clay('#C98F3E', { rough: 0.3, metal: 0.6 });
  const bulb = clay('#FFE9BE', { glow: '#FFD48A', glowStrength: 1.3 });
  const lamp = new Group();
  part(cylinder(0.02, 0.02, 4, 6), cord, { at: [0, 2.2, 0], shadow: false }, lamp);
  part(cone(0.46, 0.4, 28), brass, { at: [0, 0.1, 0], shadow: false }, lamp);
  part(sphere(0.17, 16), bulb, { at: [0, -0.12, 0], shadow: false }, lamp);
  const lamps = [-4.6, -0.8, 3, 6.8].map((px) => {
    const copy = bake(lamp);
    copy.position.set(px, 6.1, -5.6);
    root.add(copy);
    return copy;
  });

  const traffic = van();
  traffic.position.set(-30, -0.05, -15.6);
  root.add(traffic);
  let time = 0;

  return {
    root,
    update(closed, dt) {
      sign.rotation.y = approach(sign.rotation.y, closed ? Math.PI : 0, 9, dt);
      if (reducedMotion()) return;
      time += dt;
      traffic.position.x = -34 + ((time * 6.5 + 26) % 110);
      lamps.forEach((copy, i) => {
        copy.rotation.z = Math.sin(time * 0.9 + i) * 0.012;
      });
    },
  };
}
