import { Group, PlaneGeometry } from 'three/webgpu';
import { labelTexture } from '../../engine/labels.ts';
import { clay, INK, LIME } from '../../engine/materials.ts';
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
import { reducedMotion } from '../../engine/motion.ts';
import { createRng, range } from '../../engine/rng.ts';

/** The desk everything happens on. `top` is the height of its surface. */
export const DESK = { top: 1.9, front: 1.25, back: -0.35 } as const;

/** How far the desk reaches below the picture's zero, behind the keypad of a tall phone. */
const FOOT = 22;
const FLIGHT = { every: 19, from: 24, to: -26 } as const;

function plane(): Group {
  const g = new Group();
  const white = clay('#F7F7F2', { rough: 0.5 });
  const tail = clay(LIME, { rough: 0.5 });
  part(capsule(0.34, 3), white, { turn: [0, 0, Math.PI / 2] }, g);
  part(roundedBox(0.7, 0.07, 4.2, 0.03, 1), white, { at: [0.15, -0.06, 0] }, g);
  part(roundedBox(0.55, 0.95, 0.09, 0.03, 1), tail, { at: [1.6, 0.6, 0], turn: [0, 0, -0.35] }, g);
  part(roundedBox(0.4, 0.06, 1.5, 0.02, 1), tail, { at: [1.65, 0.12, 0] }, g);
  for (const z of [-1, 1]) {
    part(cylinder(0.17, 0.14, 0.6, 14), clay('#8890A6'), { at: [0, -0.26, z], turn: [0, 0, Math.PI / 2] }, g);
  }
  for (let i = 0; i < 8; i++) {
    part(sphere(0.055, 8), clay('#3B4272'), { at: [i * 0.32 - 1.15, 0.1, 0.32], shadow: false }, g);
  }
  return bake(g);
}

/** The big windows, and the runway behind them. */
function terminal(): Group {
  const g = new Group();
  const frame = clay('#38305E', { rough: 0.7 });
  for (let x = -27.5; x <= 27.5; x += 5.5) {
    part(roundedBox(0.3, 15, 0.4, 0.06, 1), frame, { at: [x, 6.5, -4.4] }, g);
  }
  for (const y of [0.9, 11.4]) part(roundedBox(60, 0.36, 0.5, 0.08, 1), frame, { at: [0, y, -4.4] }, g);
  part(
    new PlaneGeometry(160, 60),
    clay('#4B3F74', { rough: 1 }),
    { at: [0, -1, -36], turn: [-Math.PI / 2, 0, 0], shadow: false },
    g,
  );
  const rng = createRng(5);
  const hill = clay('#6B4F86', { rough: 1 });
  for (let x = -60; x <= 60; x += 11) {
    const size = range(rng, 4, 8);
    part(
      sphere(1, 18),
      hill,
      { at: [x + range(rng, -3, 3), -1.4, -58], scale: [size * 2, size, 4], shadow: false },
      g,
    );
  }
  const lamp = clay('#FFE3A1', { glow: '#FFC861', glowStrength: 1.3 });
  for (let x = -30; x <= 30; x += 2.4) {
    part(sphere(0.1, 8), lamp, { at: [x, -0.8, -15], shadow: false }, g);
    part(sphere(0.14, 8), lamp, { at: [x * 1.4, -0.8, -26], shadow: false }, g);
  }
  const tower = group([11.5, -1, -24], g);
  part(cylinder(0.7, 1, 9, 18), clay('#CDBFD8', { rough: 0.8 }), { at: [0, 4.5, 0] }, tower);
  part(cylinder(2, 1.3, 1.7, 18), clay('#3B4272', { rough: 0.3 }), { at: [0, 9.6, 0] }, tower);
  part(cylinder(2.1, 2.1, 0.3, 18), clay('#CDBFD8', { rough: 0.8 }), { at: [0, 10.6, 0] }, tower);
  part(
    sphere(0.2, 10),
    clay('#FF4757', { glow: '#FF4757', glowStrength: 1.6 }),
    { at: [0, 11.3, 0], shadow: false },
    tower,
  );
  return bake(g);
}

function desk(): Group {
  const g = new Group();
  const { top, front, back } = DESK;
  const wide = 40;
  const depth = front - back;
  const middle = (front + back) / 2;
  part(
    roundedBox(wide, top + FOOT, depth - 0.2, 0.05, 2),
    clay('#157A72', { rough: 0.75 }),
    { at: [0, (top - FOOT) / 2 - 0.05, middle] },
    g,
  );
  const ridge = clay('#11685F', { rough: 0.8 });
  for (let x = -18; x <= 18; x += 1.2) {
    part(
      roundedBox(0.09, top + FOOT, 0.06, 0.025, 1),
      ridge,
      { at: [x, (top - FOOT) / 2 - 0.4, front - 0.1] },
      g,
    );
  }
  part(
    roundedBox(wide, 0.16, depth, 0.07, 3),
    clay('#F2DFC0', { rough: 0.5 }),
    { at: [0, top - 0.08, middle] },
    g,
  );
  part(
    roundedBox(wide, 0.1, 0.04, 0.015, 1),
    clay(LIME, { glow: LIME, glowStrength: 0.35 }),
    { at: [0, top - 0.32, front - 0.08], shadow: false },
    g,
  );
  return bake(g);
}

/** An enamel sign on the front of the desk. */
function sign(): Group {
  const g = new Group();
  part(roundedBox(5.3, 0.78, 0.1, 0.05, 2), clay(INK), {}, g);
  const map = labelTexture('NO HIDDEN FEES*', {
    color: LIME,
    background: INK,
    width: 1024,
    height: 128,
    size: 100,
    weight: 900,
  });
  part(new PlaneGeometry(5.1, 0.62), clay('#FFFFFF', { map }), { at: [0, 0, 0.056], shadow: false }, g);
  return bake(g);
}

const CITIES = [
  { name: 'SFO', zone: 'America/Los_Angeles' },
  { name: 'LON', zone: 'Europe/London' },
  { name: 'BLR', zone: 'Asia/Kolkata' },
] as const;

/** Three wall clocks that tell the real time. */
function clocks(): Group {
  const g = new Group();
  part(roundedBox(4.1, 1.75, 0.14, 0.1, 3), clay('#0F1015', { rough: 0.5 }), {}, g);
  CITIES.forEach(({ name, zone }, i) => {
    const at = group([(i - 1) * 1.28, 0.2, 0.08], g);
    const facing: [number, number, number] = [Math.PI / 2, 0, 0];
    part(cylinder(0.5, 0.5, 0.08, 32), clay('#F7F7F2', { rough: 0.5 }), { turn: facing }, at);
    part(torus(0.5, 0.04), clay('#E8B64C', { metal: 0.7, rough: 0.3 }), { at: [0, 0, 0.03] }, at);
    const time = new Date().toLocaleTimeString('en-GB', { timeZone: zone });
    const [hours = 0, minutes = 0] = time.split(':').map(Number);
    for (const [share, length, thick] of [
      [hours / 12 + minutes / 720, 0.24, 0.07],
      [minutes / 60, 0.36, 0.045],
    ] as const) {
      const hand = group([0, 0, 0.06], at);
      hand.rotation.z = -share * TAU;
      part(
        roundedBox(thick, length, 0.02, 0.008, 1),
        clay(INK),
        { at: [0, length / 2, 0], shadow: false },
        hand,
      );
    }
    const map = labelTexture(name, {
      color: '#F7F7F2',
      background: '#0F1015',
      width: 256,
      height: 96,
      size: 70,
    });
    part(new PlaneGeometry(0.9, 0.32), clay('#FFFFFF', { map }), { at: [0, -0.77, 0], shadow: false }, at);
  });
  return bake(g);
}

function globe(): { root: Group; ball: Group } {
  const root = new Group();
  const brass = clay('#E8B64C', { metal: 0.7, rough: 0.3 });
  part(cylinder(0.3, 0.38, 0.1, 24), brass, { at: [0, 0.05, 0] }, root);
  part(cylinder(0.05, 0.05, 0.3, 12), brass, { at: [0, 0.22, 0] }, root);
  part(torus(0.62, 0.035, Math.PI), brass, { at: [0, 0.94, 0], turn: [0, 0, Math.PI / 2 + 0.4] }, root);
  const ball = new Group();
  part(sphere(0.55, 28), clay('#3D8BFF', { rough: 0.4 }), {}, ball);
  const land = clay(LIME, { rough: 0.7 });
  const rng = createRng(12);
  for (let i = 0; i < 11; i++) {
    const around = (i / 11) * TAU * 2.6;
    const up = range(rng, -0.8, 0.9);
    const patch = group([0, 0, 0], ball);
    patch.rotation.set(0, around, up, 'YXZ');
    const size = range(rng, 0.14, 0.27);
    part(sphere(size, 12), land, { at: [0.49, 0, 0], scale: [0.35, 1, 1.25], shadow: false }, patch);
  }
  const baked = bake(ball);
  baked.position.y = 0.94;
  baked.rotation.z = 0.4;
  root.add(baked);
  return { root, ball: baked };
}

/** Everything around the board and the dodo. */
export class Airport extends Group {
  readonly clocks = clocks();
  readonly sign = sign();
  readonly globe: Group;
  private readonly ball: Group;
  private readonly plane = plane();
  private time = 8;

  constructor() {
    super();
    const { root, ball } = globe();
    this.globe = root;
    this.ball = ball;
    this.add(terminal(), desk(), this.clocks, this.sign, root, this.plane);
    // A few cones on the apron, because every airport has them.
    const orange = clay('#FF8A3D', { rough: 0.7 });
    for (const x of [-9, -7.6, 6.4]) part(cone(0.35, 0.9, 14), orange, { at: [x, -0.5, -11] }, this);
  }

  update(dt: number): void {
    if (!reducedMotion()) this.time += dt;
    this.ball.rotation.y = this.time * 0.6;
    const along = (this.time % FLIGHT.every) / FLIGHT.every;
    this.plane.position.set(FLIGHT.from + (FLIGHT.to - FLIGHT.from) * along, 1.5 + along ** 2 * 14, -17);
    this.plane.rotation.z = -0.05 - along * 0.42;
  }
}
