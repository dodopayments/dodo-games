import {
  color,
  float,
  hash,
  mix,
  mx_noise_float,
  normalWorld,
  positionWorld,
  smoothstep,
  uniform,
  vec3,
} from 'three/tsl';
import {
  Color,
  Group,
  InstancedMesh,
  Matrix4,
  type Mesh,
  type Node,
  PlaneGeometry,
  Quaternion,
  Vector3,
} from 'three/webgpu';
import { clay, INK, ownClay } from '../../engine/materials.ts';
import { TAU } from '../../engine/math.ts';
import { bake, cylinder, group, part, roundedBox, sphere } from '../../engine/models/shapes.ts';
import { reducedMotion } from '../../engine/motion.ts';
import { createRng, pick, type Rng, random, range } from '../../engine/rng.ts';
import { FOOT } from './buildings.ts';
import { CELLS, GRID } from './sim.ts';

/** Distance between the middles of two plots. */
export const PITCH = 1.22;
/** Half the width of the lot, plots and hedge included. */
export const LOT = (GRID * PITCH) / 2 + 0.24;
export const STREET_Y = -0.16;
/** The city repeats every `BLOCK` units, with a road between blocks. */
const BLOCK = 9;
const ROAD = 0.72;
const PAVEMENT = 1.02;

export const plotX = (cell: number) => ((cell % GRID) - (GRID - 1) / 2) * PITCH;
export const plotZ = (cell: number) => (Math.floor(cell / GRID) - (GRID - 1) / 2) * PITCH;

const HAZE = ['#E3BFA0', '#D8AE97', '#CDA39C', '#DCC0A4', '#C7A2A8', '#E6CBAA'];
const LEAVES = ['#8F9A4C', '#A3A552', '#7F8F4E', '#B79A45'];

/** Streets, pavements and lawns painted onto one plane by world position. */
function ground(): Mesh {
  const material = ownClay('#FFFFFF', { rough: 1 });
  const { x, z } = positionWorld;
  const fromRoad = (v: Node<'float'>) => v.div(BLOCK).fract().sub(0.5).abs().mul(BLOCK);
  const across = fromRoad(x);
  const along = fromRoad(z);
  const near = across.min(along);
  const grain = mx_noise_float(vec3(x.mul(0.55), z.mul(0.55), 0))
    .mul(0.5)
    .add(0.5);
  const within = (edge: number, v: Node<'float'>) => smoothstep(float(edge + 0.02), float(edge - 0.02), v);

  const yard = mix(color('#CDB08F'), color('#DDC3A0'), grain);
  const lawn = mix(color('#8C9A52'), color('#A5AC60'), grain);
  const path = within(0.22, x.add(z.mul(0.8).sin().mul(0.5)).abs());
  const park = mix(lawn, color('#E4CDA8'), path);
  const land = mix(yard, park, smoothstep(float(BLOCK / 2), float(BLOCK / 2 + 0.01), z));

  const road = mix(color('#857378'), color('#918081'), grain);
  const dash = (v: Node<'float'>, w: Node<'float'>, other: Node<'float'>) =>
    within(0.025, v)
      .mul(smoothstep(0.45, 0.5, w.mul(1.3).fract()))
      .mul(smoothstep(1.2, 1.25, other));
  const zebra = (v: Node<'float'>, w: Node<'float'>, other: Node<'float'>) =>
    within(ROAD - 0.08, v)
      .mul(smoothstep(0.86, 0.88, other))
      .mul(smoothstep(1.12, 1.1, other))
      .mul(smoothstep(0.48, 0.55, w.mul(4.2).fract()));
  const lines = dash(across, z, along)
    .add(dash(along, x, across))
    .add(zebra(across, x, along))
    .add(zebra(along, z, across))
    .min(1);
  const street = mix(road, color('#F3E2C8'), lines.mul(0.75));
  const pavement = color('#E6D0B2');
  material.colorNode = mix(mix(land, pavement, within(PAVEMENT, near)), street, within(ROAD, near));
  const mesh = part(new PlaneGeometry(400, 400), material, {
    at: [0, STREET_Y, -60],
    turn: [-Math.PI / 2, 0, 0],
  });
  mesh.castShadow = false;
  return mesh;
}

interface Box {
  at: [number, number, number];
  size: [number, number, number];
  tint: string;
}

/** A raised edge, a stair hut and vents, since the play camera mostly sees roofs. */
function roofGear(rng: Rng, { at: [x, y, z], size: [w, h, d], tint }: Box): Box[] {
  const top = y + h / 2;
  const [hx, hz] = [range(rng, -0.25, 0.25) * w, range(rng, -0.25, 0.25) * d];
  const gear: Box[] = [
    { at: [x + hx, top + 0.13, z + hz], size: [0.6, 0.3, 0.5], tint: pick(rng, HAZE) },
    { at: [x - hx, top + 0.05, z - hz], size: [0.34, 0.14, 0.34], tint: '#B9A9A6' },
    { at: [x - hx + 0.45, top + 0.05, z - hz], size: [0.34, 0.14, 0.34], tint: '#B9A9A6' },
  ];
  for (const side of [-1, 1]) {
    gear.push({ at: [x + (side * (w - 0.1)) / 2, top + 0.03, z], size: [0.12, 0.14, d + 0.04], tint });
    gear.push({ at: [x, top + 0.03, z + (side * (d - 0.1)) / 2], size: [w + 0.04, 0.14, 0.12], tint });
  }
  return gear;
}

/** Rows of plain houses. They stay pale and grow taller only far from the board. */
function neighbours(rng: Rng): { near: Box[]; far: Box[] } {
  const near: Box[] = [];
  const far: Box[] = [];
  for (let row = -9; row <= 1; row++) {
    for (let column = -8; column <= 8; column++) {
      const inFront = row === 1;
      if ((row === 0 && column === 0) || (inFront && Math.abs(column) < 2)) continue;
      const away = Math.hypot(column, row);
      for (const dx of [-1, 1]) {
        for (const dz of [-1, 1]) {
          if (random(rng) < 0.1) continue;
          const w = range(rng, 2.3, 3.1);
          const d = range(rng, 2.3, 3.1);
          const h =
            away < 1.6 ? range(rng, 0.45, 1.05) : range(rng, 0.8, 1.5) + (away - 1) ** 1.35 * random(rng);
          const box: Box = {
            at: [column * BLOCK + dx * 1.72, STREET_Y + h / 2, row * BLOCK + dz * 1.72],
            size: [w, h, d],
            tint: pick(rng, HAZE),
          };
          (away < 2.3 ? near : far).push(box);
          if (away < 2.3) near.push(...roofGear(rng, box));
        }
      }
    }
  }
  return { near, far };
}

/** Pale walls with a hint of windows, which light up as `dusk` rises. */
function houses(boxes: Box[], dusk: Node<'float'>, shadows: boolean): InstancedMesh {
  const material = ownClay('#FFFFFF', { rough: 0.95 });
  const { x, y, z } = positionWorld;
  const wall = smoothstep(0.5, 0.4, normalWorld.y.abs());
  const column = x.add(z).mul(2.3);
  const floor = y.sub(STREET_Y).mul(2.9);
  const pane = (v: Node<'float'>) => smoothstep(0.24, 0.3, v.fract()).mul(smoothstep(0.76, 0.7, v.fract()));
  const window = pane(column).mul(pane(floor)).mul(wall);
  const home = smoothstep(0.55, 0.6, hash(column.floor().add(floor.floor().mul(37)).add(900)));
  material.colorNode = mix(vec3(1), vec3(0.72, 0.66, 0.74), window.mul(0.55));
  material.emissiveNode = color('#FFB54D').mul(window.mul(home).mul(dusk).mul(0.9));
  const mesh = new InstancedMesh(roundedBox(1, 1, 1, 0.03, 1), material, boxes.length);
  const matrix = new Matrix4();
  const tint = new Color();
  boxes.forEach(({ at, size, tint: name }, i) => {
    mesh.setMatrixAt(i, matrix.makeScale(...size).setPosition(...at));
    mesh.setColorAt(i, tint.set(name));
  });
  mesh.castShadow = mesh.receiveShadow = shadows;
  mesh.frustumCulled = false;
  return mesh;
}

/** Street trees and the park in front of the lot. */
function trees(rng: Rng): Group {
  const g = new Group();
  const spots: [number, number, number][] = [];
  const edge = BLOCK / 2 + PAVEMENT + 0.25;
  for (let i = -3; i <= 3; i++) {
    for (const side of [-1, 1]) {
      if (Math.abs(i) < 3) spots.push([side * (edge - 0.45), i * 1.25, 0.24]);
      if (side < 0) spots.push([i * 1.25, side * (edge - 0.45), 0.24]);
    }
  }
  while (spots.length < 74) {
    const x = range(rng, -13, 13);
    const z = range(rng, edge + 0.1, 15);
    if (Math.abs(x + Math.sin(z * 0.8) * 0.5) < 0.75) continue;
    spots.push([x, z, range(rng, 0.26, 0.5)]);
  }
  const crowns = new InstancedMesh(sphere(1, 12), clay('#FFFFFF', { rough: 0.95 }), spots.length);
  const trunks = new InstancedMesh(cylinder(0.05, 0.07, 1, 8), clay('#8A6244', { rough: 0.9 }), spots.length);
  const matrix = new Matrix4();
  const turn = new Quaternion();
  const at = new Vector3();
  const size = new Vector3();
  const tint = new Color();
  spots.forEach(([x, z, r], i) => {
    const tall = r * range(rng, 1.5, 1.9);
    crowns.setMatrixAt(i, matrix.compose(at.set(x, STREET_Y + tall, z), turn, size.set(r, r * 1.12, r)));
    crowns.setColorAt(i, tint.set(pick(rng, LEAVES)));
    trunks.setMatrixAt(i, matrix.compose(at.set(x, STREET_Y + tall / 2, z), turn, size.set(1, tall, 1)));
  });
  for (const mesh of [crowns, trunks]) {
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    g.add(mesh);
  }
  return g;
}

/** The building lot: a stone slab with sixteen lawns, a low hedge and four lamps. */
function lot(): Group {
  const g = new Group();
  const stone = clay('#E9D8BD', { rough: 0.9 });
  const side = (LOT + 0.28) * 2;
  part(roundedBox(side, 0.3, side, 0.07, 3), stone, { at: [0, -0.15, 0] }, g);
  const lawn = clay('#6F8A55', { rough: 1 });
  const rim = clay('#CBB596', { rough: 0.95 });
  for (let cell = 0; cell < CELLS; cell++) {
    const at: [number, number, number] = [plotX(cell), 0.004, plotZ(cell)];
    part(roundedBox(FOOT + 0.07, 0.02, FOOT + 0.07, 0.008, 1), rim, { at }, g);
    part(roundedBox(FOOT - 0.03, 0.024, FOOT - 0.03, 0.01, 1), lawn, { at: [at[0], 0.006, at[2]] }, g);
  }
  const hedge = clay('#5D7A45', { rough: 1 });
  const lampPost = clay('#4A4038', { rough: 0.6 });
  const bulb = clay('#FFF0CC', { glow: '#FFC769', glowStrength: 1 });
  for (let i = 0; i < 4; i++) {
    const arm = group([0, 0, 0], g);
    arm.rotation.y = (i * TAU) / 4;
    part(roundedBox(LOT * 2 - 0.5, 0.13, 0.13, 0.05, 2), hedge, { at: [0, 0.06, LOT + 0.08] }, arm);
    part(cylinder(0.03, 0.045, 0.5, 10), lampPost, { at: [LOT + 0.08, 0.25, LOT + 0.08] }, arm);
    part(sphere(0.09, 14), bulb, { at: [LOT + 0.08, 0.54, LOT + 0.08], shadow: false }, arm);
  }
  return bake(g);
}

/** Benches and flower tubs on the strip beside the lot. */
function furniture(): Group {
  const g = new Group();
  const wood = clay('#B07F55', { rough: 0.8 });
  const iron = clay('#5C5048', { rough: 0.7 });
  const tub = clay('#C79A78', { rough: 0.9 });
  const leaf = clay('#7F8F4E', { rough: 1 });
  const strip = LOT + 0.62;
  for (const side of [-1, 1]) {
    for (const z of [-0.9, 0.9]) {
      const bench = group([side * strip, STREET_Y, z], g);
      part(roundedBox(0.24, 0.04, 0.8, 0.015, 1), wood, { at: [0, 0.17, 0] }, bench);
      part(roundedBox(0.04, 0.2, 0.8, 0.015, 1), wood, { at: [-side * 0.13, 0.28, 0] }, bench);
      for (const end of [-0.3, 0.3]) {
        part(roundedBox(0.2, 0.16, 0.04, 0.012, 1), iron, { at: [0, 0.08, end] }, bench);
      }
    }
    for (const z of [-2.2, 0, 2.2]) {
      if (side < 0 && z > 0) continue;
      const pot = group([side * strip, STREET_Y, z], g);
      part(cylinder(0.2, 0.15, 0.22, 16), tub, { at: [0, 0.11, 0] }, pot);
      part(sphere(0.19, 12), leaf, { at: [0, 0.25, 0], scale: [1, 0.7, 1] }, pot);
      ['#E98C8C', '#F3E2C8', '#E9B45C'].forEach((petal, i) => {
        const angle = (i / 3) * TAU + z;
        const spot: [number, number, number] = [Math.cos(angle) * 0.1, 0.36, Math.sin(angle) * 0.1];
        part(sphere(0.055, 8), clay(petal, { rough: 0.9 }), { at: spot }, pot);
      });
    }
  }
  return bake(g);
}

function car(tint: string): Group {
  const g = new Group();
  part(roundedBox(0.5, 0.14, 0.25, 0.05, 2), clay(tint, { rough: 0.4 }), { at: [0, 0.12, 0] }, g);
  part(roundedBox(0.27, 0.11, 0.21, 0.04, 2), clay('#3A4560', { rough: 0.2 }), { at: [-0.03, 0.22, 0] }, g);
  part(roundedBox(0.23, 0.03, 0.19, 0.012, 1), clay(tint, { rough: 0.4 }), { at: [-0.03, 0.275, 0] }, g);
  const lamp = clay('#FFF3D0', { glow: '#FFDE9A', glowStrength: 0.9 });
  const tyre = clay(INK, { rough: 0.9 });
  for (const side of [-1, 1]) {
    part(sphere(0.026, 8), lamp, { at: [0.245, 0.13, side * 0.08], shadow: false }, g);
    for (const x of [-0.15, 0.15]) {
      part(cylinder(0.05, 0.05, 0.03, 12), tyre, { at: [x, 0.05, side * 0.12], turn: [TAU / 4, 0, 0] }, g);
    }
  }
  return bake(g);
}

/** A tower crane on the next block over. Child 1 is the part that swings. */
function crane(): Group {
  const g = new Group();
  const steel = clay('#E3A93C', { rough: 0.6 });
  const mast = new Group();
  part(roundedBox(0.7, 0.14, 0.7, 0.04, 1), clay('#B8A48C', { rough: 0.9 }), { at: [0, 0.07, 0] }, mast);
  for (const x of [-0.1, 0.1]) {
    for (const z of [-0.1, 0.1]) part(roundedBox(0.04, 2.5, 0.04, 0.01, 1), steel, { at: [x, 1.3, z] }, mast);
  }
  for (let i = 0; i < 8; i++) {
    part(roundedBox(0.24, 0.03, 0.24, 0.01, 1), steel, { at: [0, 0.3 + i * 0.3, 0] }, mast);
  }
  const jib = new Group();
  part(roundedBox(2.7, 0.07, 0.14, 0.02, 1), steel, { at: [0.75, 0, 0] }, jib);
  part(
    roundedBox(0.26, 0.28, 0.26, 0.04, 1),
    clay('#FFF3DC', { rough: 0.5 }),
    { at: [0.1, -0.1, 0.12] },
    jib,
  );
  part(roundedBox(0.3, 0.26, 0.24, 0.04, 1), clay('#8C7A70', { rough: 0.9 }), { at: [-0.5, -0.08, 0] }, jib);
  part(roundedBox(0.05, 0.45, 0.05, 0.01, 1), steel, { at: [0, 0.22, 0] }, jib);
  part(cylinder(0.008, 0.008, 0.7, 6), clay('#5C5048'), { at: [1.7, -0.38, 0] }, jib);
  part(roundedBox(0.3, 0.08, 0.16, 0.02, 1), clay('#C98A5A', { rough: 0.8 }), { at: [1.7, -0.75, 0] }, jib);
  const swing = bake(jib);
  swing.position.y = 2.6;
  g.add(bake(mast), swing);
  return g;
}

const CARS = ['#D98C6A', '#F0E3CF', '#8F9FB8', '#C96F62', '#E8C27A'];
const LOOP = BLOCK / 2;

/** Drives a car around the lot on one of two lanes, `t` from 0 to 1. */
function drive(body: Group, t: number, lane: number): void {
  const half = LOOP + lane * 0.3;
  const leg = Math.floor(t * 4) % 4;
  const along = ((t * 4) % 1) * 2 - 1;
  // Cuts the corner on a quarter circle so nobody turns on the spot.
  const corner = 0.55;
  const s = along * half;
  const over = Math.max(0, Math.abs(s) - (half - corner)) / corner;
  const angle = (over * TAU) / 8;
  const reach = half - corner;
  const straight = Math.min(Math.abs(s), reach);
  const forward = Math.sign(s) * (straight + Math.sin(angle) * corner);
  const out = half - (1 - Math.cos(angle)) * corner;
  const heading = (leg * TAU) / 4;
  const way = lane > 0 ? 1 : -1;
  const x = forward * way;
  body.position.set(
    x * Math.cos(heading) + out * Math.sin(heading),
    STREET_Y,
    -x * Math.sin(heading) + out * Math.cos(heading),
  );
  body.rotation.y = heading + Math.sign(s) * angle * way + (way < 0 ? Math.PI : 0);
}

export interface City {
  /** `dusk` goes from 0, golden hour, to 1, lights on. */
  update(dt: number, dusk: number): void;
}

export function buildCity(scene: Group): City {
  const rng = createRng(2048);
  const dusk = uniform(0);
  const { near, far } = neighbours(rng);
  scene.add(ground(), lot(), furniture(), trees(rng), houses(near, dusk, true), houses(far, dusk, false));

  const hills = new InstancedMesh(sphere(1, 32), clay('#A98BA6', { rough: 1 }), 9);
  const matrix = new Matrix4();
  for (let i = 0; i < hills.count; i++) {
    const size = range(rng, 20, 34);
    matrix
      .makeScale(size, size * range(rng, 0.24, 0.42), 14)
      .setPosition((i - 4) * 27, -2, range(rng, -112, -96));
    hills.setMatrixAt(i, matrix);
  }
  hills.frustumCulled = false;
  scene.add(hills);

  const site = crane();
  site.position.set(-1.6, STREET_Y, -BLOCK / 2 - 2.3);
  scene.add(site);
  const cars = CARS.map((tint, i) => {
    const body = car(tint);
    scene.add(body);
    return { body, at: i * 0.21 + 0.06, lane: i % 2 ? 1 : -1, pace: 0.02 + (i % 3) * 0.003 };
  });

  let time = 0;
  return {
    update(dt, evening) {
      dusk.value = evening;
      if (!reducedMotion()) time += dt;
      const swing = site.children[1];
      if (swing) swing.rotation.y = 0.5 + Math.sin(time * 0.16) * 0.9;
      for (const { body, at, lane, pace } of cars) drive(body, (at + time * pace) % 1, lane);
    },
  };
}
