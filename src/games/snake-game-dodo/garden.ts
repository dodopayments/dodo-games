import { color, mix, mx_noise_float, positionWorld, smoothstep, uniform, vec2, vec3 } from 'three/tsl';
import {
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  Path,
  RingGeometry,
  Shape,
  ShapeGeometry,
} from 'three/webgpu';
import { clay, INK, ownClay } from '../../engine/materials.ts';
import { TAU } from '../../engine/math.ts';
import { Dodo } from '../../engine/models/dodo.ts';
import {
  bake,
  capsule,
  cylinder,
  group,
  part,
  roundedBox,
  sphere,
  torus,
} from '../../engine/models/shapes.ts';
import { reducedMotion } from '../../engine/motion.ts';
import { createRng } from '../../engine/rng.ts';
import { dapple } from './ground.ts';
import { bench, flowerBed, hedge, type Plant, pot, tree } from './plants.ts';
import { RULES } from './sim.ts';

const EDGE = RULES.grid / 2;
export const KERB = { wide: 0.5, high: 0.24 };
const stone = clay('#EFE6D2', { rough: 0.85 });
const JETS = 9;
const DROPS = 7;

/** Flagstones all round the grid, with a square left out for it. */
function paving() {
  const half = 60;
  const shape = new Shape();
  shape.moveTo(-half, -half).lineTo(half, -half).lineTo(half, half).lineTo(-half, half).closePath();
  const gap = new Path();
  gap.moveTo(-EDGE, -EDGE).lineTo(-EDGE, EDGE).lineTo(EDGE, EDGE).lineTo(EDGE, -EDGE).closePath();
  shape.holes.push(gap);
  const material = ownClay('#FFFFFF', { rough: 0.95 });
  const p = vec2(positionWorld.x, positionWorld.z).div(2.4);
  const row = p.y.floor();
  const brick = vec2(p.x.add(row.mod(2).mul(0.5)), p.y);
  const inBrick = brick.fract().sub(0.5).abs();
  const joint = smoothstep(0.455, 0.485, inBrick.x.max(inBrick.y));
  const tone = mx_noise_float(vec3(brick.x.floor().mul(3.7), row.mul(5.3), 1))
    .mul(0.5)
    .add(0.5);
  const grain = mx_noise_float(vec3(positionWorld.x.mul(2.2), positionWorld.z.mul(2.2), 3)).mul(0.05);
  const slab = mix(color('#E3D3B6'), color('#F1E6CF'), tone).mul(grain.add(1));
  material.colorNode = mix(slab, color('#CDBE98'), joint).mul(dapple(0.84));
  const floor = part(new ShapeGeometry(shape), material, { at: [0, -0.01, 0], turn: [-Math.PI / 2, 0, 0] });
  floor.castShadow = false;
  return floor;
}

/** The wall of the grid: a stone kerb with a hedge behind it, and flowers on the near side to keep the view open. */
function border(): Group {
  const rng = createRng(12);
  const g = new Group();
  const { wide, high } = KERB;
  const reach = EDGE + wide / 2;
  const length = EDGE * 2 + wide * 2;
  for (const side of [-1, 1]) {
    part(roundedBox(length, high + 0.8, wide, 0.09), stone, { at: [0, high / 2 - 0.4, side * reach] }, g);
    part(roundedBox(wide, high + 0.8, length, 0.09), stone, { at: [side * reach, high / 2 - 0.4, 0] }, g);
    for (const end of [-1, 1]) {
      part(roundedBox(0.9, 0.62, 0.9, 0.1), stone, { at: [side * reach, 0.28, end * reach] }, g);
      part(sphere(0.36, 22), stone, { at: [side * reach, 0.88, end * reach] }, g);
    }
  }
  const out = EDGE + wide + 0.62;
  const far = hedge(rng, EDGE * 2 - 0.4, 0.85);
  far.position.z = -out;
  g.add(far);
  for (const side of [-1, 1]) {
    const run = hedge(rng, EDGE * 2 - 0.4, 0.7);
    run.rotation.y = Math.PI / 2;
    run.position.x = side * out;
    g.add(run);
  }
  const bed = flowerBed(rng, EDGE * 2 - 0.4);
  bed.position.z = out;
  g.add(bed);
  return bake(g);
}

function fountain() {
  const g = new Group();
  const still = new Group();
  part(cylinder(2.75, 2.9, 0.3, 40), stone, { at: [0, 0.12, 0] }, still);
  part(new RingGeometry(2.05, 2.55, 48), stone, { at: [0, 0.86, 0], turn: [-Math.PI / 2, 0, 0] }, still);
  part(torus(2.3, 0.26), stone, { at: [0, 0.78, 0], turn: [Math.PI / 2, 0, 0] }, still);
  part(cylinder(2.42, 2.55, 0.62, 40), stone, { at: [0, 0.42, 0] }, still);
  part(cylinder(0.3, 0.5, 1.5, 20), stone, { at: [0, 1.3, 0] }, still);
  part(cylinder(1.05, 0.35, 0.36, 30), stone, { at: [0, 2.1, 0] }, still);
  part(torus(1, 0.1), stone, { at: [0, 2.28, 0], turn: [Math.PI / 2, 0, 0] }, still);
  part(cylinder(0.12, 0.2, 0.5, 14), stone, { at: [0, 2.5, 0] }, still);
  g.add(bake(still));

  const flow = uniform(0);
  const water = ownClay('#FFFFFF', { rough: 0.12 });
  const ripple = mx_noise_float(vec3(positionWorld.x.mul(1.7), positionWorld.z.mul(1.7), flow));
  water.colorNode = mix(color('#3FA9C9'), color('#A9E6EE'), smoothstep(-0.1, 0.55, ripple));
  part(cylinder(2.12, 2.12, 0.04, 36), water, { at: [0, 0.8, 0], shadow: false }, g);
  part(cylinder(0.94, 0.94, 0.04, 28), water, { at: [0, 2.3, 0], shadow: false }, g);

  const drops = new InstancedMesh(sphere(0.1, 8), clay('#E4FAFF', { rough: 0.1 }), JETS * DROPS);
  drops.instanceMatrix.setUsage(DynamicDrawUsage);
  drops.frustumCulled = false;
  g.add(drops);
  const matrix = new Matrix4();
  let time = 0;
  const pour = (dt: number) => {
    if (!reducedMotion()) time += dt;
    flow.value = time * 0.7;
    for (let i = 0; i < JETS * DROPS; i++) {
      const angle = (Math.floor(i / DROPS) / JETS) * TAU;
      const t = ((i % DROPS) / DROPS + time * 0.85) % 1;
      const r = 0.12 + t * 1.5;
      const size = 1.1 - t * 0.45;
      matrix
        .makeScale(size, size, size)
        .setPosition(Math.cos(angle) * r, 2.75 + t * 1.9 - t * t * 3.8, Math.sin(angle) * r);
      drops.setMatrixAt(i, matrix);
    }
    drops.instanceMatrix.needsUpdate = true;
  };
  pour(0);
  return { model: g, pour };
}

/** The dodo who keeps the garden, with a straw hat and a watering can. */
function gardener(): Dodo {
  const dodo = new Dodo();
  const straw = clay('#EBC77A', { rough: 0.95 });
  const hat = group([0.13, 1.56, 0], dodo);
  hat.rotation.z = 0.32;
  part(cylinder(0.4, 0.43, 0.05, 30), straw, {}, hat);
  part(cylinder(0.2, 0.26, 0.22, 26), straw, { at: [0, 0.12, 0] }, hat);
  part(cylinder(0.265, 0.27, 0.07, 26), clay('#FF6F8E', { rough: 0.8 }), { at: [0, 0.06, 0] }, hat);
  const can = group([0.42, 0, 0.72], dodo);
  const tin = clay('#4DA3FF', { rough: 0.35, metal: 0.35 });
  part(cylinder(0.24, 0.28, 0.42, 22), tin, { at: [0, 0.21, 0] }, can);
  part(cylinder(0.05, 0.07, 0.5, 12), tin, { at: [0.36, 0.33, 0], turn: [0, 0, -0.9] }, can);
  part(cylinder(0.12, 0.06, 0.1, 14), tin, { at: [0.57, 0.5, 0], turn: [0, 0, -0.9] }, can);
  part(torus(0.2, 0.035), tin, { at: [-0.12, 0.42, 0] }, can);
  return dodo;
}

function butterfly(tone: string) {
  const g = new Group();
  const wings: Group[] = [];
  for (const side of [-1, 1]) {
    const wing = group([0, 0, side * 0.03], g);
    part(
      sphere(0.2, 12),
      clay(tone, { rough: 0.7 }),
      { at: [0.06, 0, side * 0.19], scale: [1, 0.08, 1] },
      wing,
    );
    part(
      sphere(0.14, 12),
      clay(tone, { rough: 0.7 }),
      { at: [-0.12, 0, side * 0.15], scale: [1, 0.08, 1] },
      wing,
    );
    wings.push(wing);
  }
  part(capsule(0.03, 0.26), clay(INK), { turn: [0, 0, Math.PI / 2] }, g);
  return { model: g, wings };
}

export function createGarden() {
  const world = new Group();
  world.add(paving(), border());
  const rng = createRng(5);
  const { model: spring, pour } = fountain();
  const dodo = gardener();
  dodo.scale.setScalar(1.8);
  const seat = bench();
  const shade = tree(rng);
  world.add(spring, dodo, seat, shade);

  const kinds: Plant[] = [
    'cypress',
    'ball',
    'flowers',
    'lemon',
    'flowers',
    'ball',
    'lemon',
    'cypress',
    'flowers',
    'cypress',
  ];
  const pots = kinds.map((kind) => {
    const model = pot(rng, kind);
    world.add(model);
    return model;
  });
  const visitors = ['#FFC94D', '#FFFFFF', '#FF8FA3'].map((tone) => {
    const visitor = butterfly(tone);
    world.add(visitor.model);
    return visitor;
  });
  let homes: [number, number][] = [];
  let time = 0;

  const put = (thing: Group, x: number, z: number, turn = 0) => {
    thing.position.set(x, 0, z);
    thing.rotation.y = turn;
  };

  return {
    group: world,
    dodo,

    /** Wide screens show the courtyard left and right of the grid, tall ones above and below it. */
    arrange(tall: boolean) {
      if (tall) {
        put(spring, 0, -17.2);
        put(dodo, 4.6, -14, -2.1);
        put(seat, -6.6, -14.8, 0.25);
        put(shade, 9.4, -19);
        homes = [
          [-4.5, -15],
          [6, 14],
          [-7, 15],
        ];
      } else {
        put(spring, 16.4, -4.6);
        put(dodo, 14.4, 1.2, -2.35);
        put(seat, -15.8, -2.4, Math.PI / 2);
        put(shade, -18.6, -9.6);
        homes = [
          [14.5, 5.5],
          [-14.5, 3],
          [-15.5, -6],
        ];
      }
      const spots: [number, number][] = tall
        ? [
            [-9.6, -13.6],
            [9.4, -13.6],
            [-3.6, -13.2],
            [-9.8, -18],
            [9.6, 13.4],
            [-9.6, 13.6],
            [6.8, 14.2],
            [-9.4, 17.4],
            [-7, 13.6],
            [9.4, 17.2],
          ]
        : [
            [13.6, -9.6],
            [15.8, 5.4],
            [13.8, 7.2],
            [17.8, 7.6],
            [-13.9, 1.4],
            [-14.2, 4.6],
            [-16.6, 6.4],
            [-13.8, -9.2],
            [-14.1, 7.8],
            [-17.6, 2.6],
          ];
      pots.forEach((model, i) => {
        const [x, z] = spots[i] ?? [0, -30];
        put(model, x, z, i);
      });
    },

    update(dt: number) {
      pour(dt);
      dodo.update(dt);
      if (!reducedMotion()) time += dt;
      visitors.forEach(({ model, wings }, i) => {
        const [x, z] = homes[i] ?? [0, 0];
        const t = time * 0.55 + i * 2.1;
        const dx = Math.cos(t) * 1.5 + Math.cos(t * 2.7) * 0.5;
        const dz = Math.sin(t * 1.3) * 1.6;
        model.position.set(x + dx, 2.1 + Math.sin(time * 2.3 + i) * 0.4, z + dz);
        model.rotation.y = -t - 1.4;
        const flap = 0.25 + Math.abs(Math.sin(time * 11 + i)) * 1.05;
        for (const [k, wing] of wings.entries()) wing.rotation.x = k === 0 ? flap : -flap;
      });
    },
  };
}
