import { Group, type Object3D } from 'three/webgpu';
import { labelTexture } from '../../engine/labels.ts';
import { clay, INK, ownClay } from '../../engine/materials.ts';
import { TAU } from '../../engine/math.ts';
import {
  bake,
  capsule,
  cone,
  cylinder,
  group,
  part,
  roundedBox,
  sphere,
  torus,
} from '../../engine/models/shapes.ts';
import { chance, pick, type Rng, range } from '../../engine/rng.ts';
import { boulder } from './models.ts';

const HULL = '#CFC8E2';
const PANEL = '#5D6C96';
const lit = () => clay('#FFE3A3', { glow: '#FFC861', glowStrength: 0.85 });

/** A drum of a building with a band of lit windows. */
function floorOf(rng: Rng, radius: number, height: number, color: string, y: number, parent: Object3D): void {
  part(
    cylinder(radius, radius, height, 16),
    clay(color, { rough: 0.55 }),
    { at: [0, y, 0], shadow: false },
    parent,
  );
  part(
    cylinder(radius * 1.05, radius * 1.05, height * 0.12, 16),
    clay(PANEL, { rough: 0.6 }),
    { at: [0, y + height / 2, 0], shadow: false },
    parent,
  );
  for (let i = 0; i < 16; i++) {
    if (chance(rng, 0.3)) continue;
    const angle = ((i + 0.5) / 16) * TAU;
    part(
      roundedBox(0.24, 0.3, 0.06, 0.02, 1),
      lit(),
      {
        at: [Math.sin(angle) * radius * 0.985, y, Math.cos(angle) * radius * 0.985],
        turn: [0, angle, 0],
        scale: [radius * 0.9, height * 0.95, 1],
        shadow: false,
      },
      parent,
    );
  }
}

export function sign(text: string, color: string, ink: string, width: number): Group {
  const g = new Group();
  const height = width * 0.3;
  part(roundedBox(width + 0.16, height + 0.16, 0.14, 0.06, 2), clay(INK), { shadow: false }, g);
  const face = ownClay('#FFFFFF', {
    map: labelTexture(text, { color: ink, background: color, width: 512, height: 154, size: 104 }),
    glow: color,
    glowStrength: 0.12,
  });
  part(roundedBox(width, height, 0.04, 0.012, 1), face, { at: [0, 0, 0.08], shadow: false }, g);
  return g;
}

function container(color: string): Object3D {
  return part(roundedBox(1.5, 0.66, 0.66, 0.06, 2), clay(color, { rough: 0.7 }), { shadow: false });
}
const CARGO = ['#D9806F', '#3E9FA3', '#D9B055', '#7C66C2', '#CFC8E2'];

/** Trading post: stacked shops, a landing pier and a sign. */
export function market(rng: Rng): Group {
  const g = new Group();
  floorOf(rng, 1.5, 1.1, HULL, -1.3, g);
  floorOf(rng, 1.15, 1, '#F0866F', -0.1, g);
  floorOf(rng, 1.35, 1, HULL, 1.05, g);
  part(
    sphere(1.05, 20),
    clay('#3FB6B2', { rough: 0.3 }),
    { at: [0, 1.6, 0], scale: [1, 0.72, 1], shadow: false },
    g,
  );
  part(cylinder(0.05, 0.05, 1.7, 8), clay(PANEL), { at: [0, 3, 0], shadow: false }, g);
  part(sphere(0.13, 10), lit(), { at: [0, 3.9, 0], shadow: false }, g);
  part(
    cone(1.35, 1.6, 16),
    clay(PANEL, { rough: 0.6 }),
    { at: [0, -2.6, 0], turn: [Math.PI, 0, 0], shadow: false },
    g,
  );
  part(
    roundedBox(4.2, 0.22, 1, 0.08),
    clay(PANEL, { rough: 0.6 }),
    { at: [2.7, -1.5, 0.2], shadow: false },
    g,
  );
  for (let i = 0; i < 4; i++) {
    const box = container(pick(rng, CARGO));
    box.position.set(1.95 + (i % 2) * 1.65, -1.05 + Math.floor(i / 2) * 0.68, 0.2);
    g.add(box);
  }
  const board = sign('OPEN', '#3FB6B2', INK, 2.3);
  board.position.set(0, 0.45, 1.5);
  g.add(board);
  return g;
}

/** A gantry stacked with containers. */
export function depot(rng: Rng): Group {
  const g = new Group();
  const frame = clay(PANEL, { rough: 0.6 });
  for (const y of [-1.6, 1.75])
    part(roundedBox(7.4, 0.2, 0.9, 0.07), frame, { at: [0, y, 0], shadow: false }, g);
  for (const x of [-3.6, 0, 3.6])
    part(roundedBox(0.2, 3.5, 0.9, 0.07), frame, { at: [x, 0.05, 0], shadow: false }, g);
  for (let i = 0; i < 16; i++) {
    if (chance(rng, 0.2)) continue;
    const box = container(pick(rng, CARGO));
    const column = i % 4;
    box.position.set(-2.65 + column * 1.6 + (column > 1 ? 0.5 : 0), -1.14 + Math.floor(i / 4) * 0.7, 0);
    g.add(box);
  }
  floorOf(rng, 0.7, 0.8, HULL, 2.35, g);
  for (const x of [-3.6, 3.6]) part(sphere(0.12, 10), lit(), { at: [x, 2, 0.3], shadow: false }, g);
  return g;
}

/** A tug pulling a string of containers. Flies the same way as the player. */
export function freighter(rng: Rng): Group {
  const g = new Group();
  const hull = clay(HULL, { rough: 0.5 });
  part(capsule(0.62, 1.1), hull, { at: [4.6, 0, 0], turn: [0, 0, Math.PI / 2], shadow: false }, g);
  part(
    sphere(0.42, 16),
    clay('#2E3A63', { rough: 0.2 }),
    { at: [5.3, 0.3, 0], scale: [1.2, 0.7, 1], shadow: false },
    g,
  );
  for (let i = 0; i < 4; i++) {
    for (const y of [-0.36, 0.36]) {
      const box = container(pick(rng, CARGO));
      box.position.set(2.8 - i * 1.65, y, 0);
      g.add(box);
    }
  }
  part(roundedBox(7, 0.14, 0.2, 0.05), clay(PANEL), { at: [0.6, 0, 0], shadow: false }, g);
  part(
    cylinder(0.5, 0.34, 0.5, 16),
    clay(PANEL),
    { at: [-3.2, 0, 0], turn: [0, 0, Math.PI / 2], shadow: false },
    g,
  );
  part(
    sphere(0.4, 14),
    clay('#BFE4FF', { glow: '#6CB8FF', glowStrength: 1.1 }),
    { at: [-3.5, 0, 0], scale: [0.5, 1, 1], shadow: false },
    g,
  );
  return g;
}

/** A town under glass on a big rock. */
export function colony(rng: Rng, seed: number): Group {
  const g = new Group();
  const stone = clay('#635C98', { rough: 0.95, flat: true });
  part(boulder(seed, 2, 0.13), stone, { scale: [4, 2.5, 3], shadow: false }, g);
  for (let i = 0; i < 7; i++) {
    const tower = group([range(rng, -2, 2), 1.9, range(rng, 0.2, 1.7)], g);
    const height = range(rng, 0.7, 1.9);
    part(
      roundedBox(0.56, height, 0.5, 0.06, 2),
      clay(pick(rng, [HULL, '#F2C14E', '#3FB6B2'])),
      { at: [0, height / 2, 0], shadow: false },
      tower,
    );
    for (let y = 0.25; y < height - 0.1; y += 0.3) {
      if (chance(rng, 0.25)) continue;
      part(roundedBox(0.34, 0.13, 0.04, 0.012, 1), lit(), { at: [0, y, 0.25], shadow: false }, tower);
    }
  }
  return g;
}

/** Wheel station. Kept apart from the baked scenery because it turns. */
export function wheel(rng: Rng): Group {
  const g = new Group();
  const hull = clay(HULL, { rough: 0.5 });
  part(torus(3, 0.46), hull, { shadow: false }, g);
  part(torus(3, 0.2), clay('#F0866F', { rough: 0.5 }), { at: [0, 0, 0.34], shadow: false }, g);
  part(cylinder(0.85, 0.85, 1.5, 20), hull, { turn: [Math.PI / 2, 0, 0], shadow: false }, g);
  part(sphere(0.6, 18), clay('#3FB6B2', { rough: 0.3 }), { at: [0, 0, 0.75], shadow: false }, g);
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * TAU;
    part(
      cylinder(0.13, 0.13, 2.4, 8),
      clay(PANEL),
      {
        at: [Math.cos(angle) * 1.8, Math.sin(angle) * 1.8, 0],
        turn: [0, 0, angle - Math.PI / 2],
        shadow: false,
      },
      g,
    );
  }
  for (let i = 0; i < 40; i++) {
    if (chance(rng, 0.25)) continue;
    const angle = (i / 40) * TAU;
    const at: [number, number, number] = [Math.cos(angle) * 3.34, Math.sin(angle) * 3.34, 0.3];
    part(roundedBox(0.16, 0.22, 0.06, 0.02, 1), lit(), { at, turn: [0, 0, angle], shadow: false }, g);
  }
  return bake(g);
}
