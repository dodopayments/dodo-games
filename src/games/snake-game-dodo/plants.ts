import { Group, type Object3D } from 'three/webgpu';
import { clay } from '../../engine/materials.ts';
import { TAU } from '../../engine/math.ts';
import {
  bake,
  capsule,
  cone,
  cylinder,
  part,
  roundedBox,
  sphere,
  torus,
} from '../../engine/models/shapes.ts';
import { type Rng, random, range } from '../../engine/rng.ts';

const LEAF = ['#35744A', '#418455', '#549867'] as const;
const leaf = (i: number) => clay(LEAF[i % LEAF.length] ?? LEAF[0], { rough: 0.9, flat: true });
const wood = clay('#8A5A35', { rough: 0.85 });

/** Leafy clumps scattered over a box, for hedges and bushes. */
function foliage(
  rng: Rng,
  parent: Object3D,
  size: [number, number, number],
  count: number,
  clump: number,
): void {
  const [w, h, d] = size;
  for (let i = 0; i < count; i++) {
    const r = clump * range(rng, 0.75, 1.2);
    part(
      sphere(1, 8),
      leaf(i),
      {
        at: [range(rng, -w / 2, w / 2), range(rng, h * 0.45, h), range(rng, -d / 2, d / 2)],
        turn: [random(rng) * TAU, random(rng) * TAU, 0],
        scale: [r, r * 0.8, r],
      },
      parent,
    );
  }
}

/** A clipped hedge along x, standing on y = 0. */
export function hedge(rng: Rng, length: number, height: number): Group {
  const g = new Group();
  part(roundedBox(length, height, 0.9, 0.18), leaf(0), { at: [0, height / 2, 0] }, g);
  foliage(rng, g, [length - 0.5, height, 0.75], Math.round(length * 4), 0.34);
  return bake(g);
}

/** A low bed of flowers along x. */
export function flowerBed(rng: Rng, length: number): Group {
  const g = new Group();
  part(roundedBox(length, 0.16, 1, 0.07), clay('#7A5236', { rough: 1 }), { at: [0, 0.06, 0] }, g);
  foliage(rng, g, [length - 0.6, 0.2, 0.6], Math.round(length * 3), 0.24);
  const petals = ['#FF8FA3', '#FFFFFF', '#FFC94D', '#FF7A54'].map((c) => clay(c, { rough: 0.7 }));
  for (let i = 0; i < length * 3.2; i++) {
    const at: [number, number, number] = [
      range(rng, -length / 2 + 0.3, length / 2 - 0.3),
      range(rng, 0.3, 0.44),
      range(rng, -0.36, 0.36),
    ];
    part(sphere(0.1, 8), petals[i % petals.length] ?? wood, { at, scale: [1, 0.7, 1] }, g);
  }
  return bake(g);
}

export type Plant = 'ball' | 'cypress' | 'lemon' | 'flowers';

export function pot(rng: Rng, plant: Plant): Group {
  const g = new Group();
  const terracotta = clay('#D2703F', { rough: 0.85 });
  part(cylinder(0.62, 0.44, 0.86, 26), terracotta, { at: [0, 0.43, 0] }, g);
  part(torus(0.62, 0.085), terracotta, { at: [0, 0.84, 0], turn: [Math.PI / 2, 0, 0] }, g);
  part(cylinder(0.55, 0.55, 0.04, 22), clay('#4E3423', { rough: 1 }), { at: [0, 0.85, 0] }, g);
  if (plant === 'ball') {
    part(cylinder(0.07, 0.09, 1, 10), wood, { at: [0, 1.3, 0] }, g);
    part(sphere(0.72, 12), leaf(1), { at: [0, 2.2, 0] }, g);
    part(sphere(0.42, 12), leaf(2), { at: [0, 3.05, 0] }, g);
  } else if (plant === 'cypress') {
    part(cone(0.58, 2.7, 9), leaf(0), { at: [0, 2.2, 0] }, g);
    part(cone(0.5, 2.1, 7), leaf(1), { at: [0.05, 2.3, 0.05], turn: [0, 0.4, 0] }, g);
  } else if (plant === 'lemon') {
    part(cylinder(0.08, 0.11, 1.2, 10), wood, { at: [0, 1.4, 0] }, g);
    const crown = new Group();
    crown.position.y = 1.75;
    foliage(rng, crown, [1.1, 1.2, 1.1], 14, 0.52);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * TAU;
      part(
        sphere(0.15, 12),
        clay('#FFD83D', { rough: 0.5 }),
        { at: [Math.cos(a) * 0.86, range(rng, 0.45, 1.2), Math.sin(a) * 0.86], scale: [1, 1.2, 1] },
        crown,
      );
    }
    g.add(crown);
  } else {
    const bush = new Group();
    bush.position.y = 0.72;
    foliage(rng, bush, [0.8, 0.5, 0.8], 9, 0.32);
    for (let i = 0; i < 14; i++) {
      const a = random(rng) * TAU;
      const r = Math.sqrt(random(rng)) * 0.68;
      const color = i % 3 ? '#FF6F8E' : '#FFFFFF';
      part(
        sphere(0.13, 9),
        clay(color, { rough: 0.7 }),
        { at: [Math.cos(a) * r, 0.86 - r * 0.45, Math.sin(a) * r], scale: [1, 0.7, 1] },
        bush,
      );
    }
    g.add(bush);
  }
  return bake(g);
}

export function tree(rng: Rng): Group {
  const g = new Group();
  part(cylinder(0.24, 0.38, 3.4, 10), wood, { at: [0, 1.7, 0] }, g);
  part(capsule(0.13, 1.4), wood, { at: [0.55, 3, 0], turn: [0, 0, -0.8] }, g);
  part(capsule(0.13, 1.3), wood, { at: [-0.5, 3.1, 0.1], turn: [0, 0, 0.75] }, g);
  const crown = new Group();
  crown.position.y = 2.7;
  foliage(rng, crown, [3.4, 2.6, 3.2], 34, 1.05);
  g.add(crown);
  return bake(g);
}

export function bench(): Group {
  const g = new Group();
  const plank = clay('#B9814F', { rough: 0.75 });
  const iron = clay('#3A4148', { rough: 0.4, metal: 0.6 });
  for (const z of [-0.32, 0, 0.32]) part(roundedBox(3.2, 0.12, 0.27, 0.04), plank, { at: [0, 0.75, z] }, g);
  for (const y of [1.15, 1.5]) {
    part(roundedBox(3.2, 0.27, 0.1, 0.04), plank, { at: [0, y, -0.52], turn: [-0.14, 0, 0] }, g);
  }
  for (const x of [-1.3, 1.3]) {
    part(roundedBox(0.12, 0.75, 0.9, 0.04), iron, { at: [x, 0.37, 0] }, g);
    part(roundedBox(0.12, 1, 0.1, 0.04), iron, { at: [x, 1.15, -0.5], turn: [-0.14, 0, 0] }, g);
  }
  part(roundedBox(0.8, 0.26, 0.66, 0.12), clay('#FFC94D', { rough: 0.95 }), { at: [-0.95, 0.94, -0.05] }, g);
  return bake(g);
}
