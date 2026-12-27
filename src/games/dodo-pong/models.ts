import { CatmullRomCurve3, Group, type Mesh, PlaneGeometry, TubeGeometry, Vector3 } from 'three/webgpu';
import { drawnTexture, FONT } from '../../engine/labels.ts';
import { clay, INK, LIME, ownClay } from '../../engine/materials.ts';
import { approach, clamp, TAU } from '../../engine/math.ts';
import {
  cone,
  cylinder,
  extruded,
  group,
  part,
  roundedBox,
  sphere,
  torus,
} from '../../engine/models/shapes.ts';
import { SCALE } from './hall.ts';
import { PADDLE_W, type PowerUp } from './sim.ts';

export const POWER_COLORS: Record<PowerUp, string> = {
  multiball: LIME,
  extend: '#4DA3FF',
  curve: '#FF5C8A',
};
export const GOLD = '#FFC53D';
const WOOD = '#D9A25F';
/** Height at which bats meet the ball. */
export const HIT_H = 0.42;
export const BALL_SIZE = 0.2;

/** A wide, flat oval, the outline of a stretched table-tennis blade. */
function oval(halfWidth: number, halfHeight: number): [number, number][] {
  return Array.from({ length: 44 }, (_, i) => {
    const angle = (i / 44) * TAU;
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    return [
      Math.sign(c) * Math.abs(c) ** 0.72 * halfWidth,
      Math.sign(s) * Math.abs(s) ** 0.72 * halfHeight,
    ] as [number, number];
  });
}

/** A bat whose blade is as wide as the paddle in the rules. The handle points to whoever holds it (+z). */
export class Bat extends Group {
  /** How quickly the blade takes on a new width, per second. */
  static readonly GROWTH = 14;
  /** Drawn width. It eases towards the real one, so Limit Increase is seen growing. */
  width = PADDLE_W * SCALE;
  private readonly blade = group([0, HIT_H, 0], this);
  private readonly rim = ownClay(WOOD, { rough: 0.55 });
  private swing = 0;

  private readonly tilt: number;

  /** `tilt` leans the blade, so its broad side faces the camera from either end of the table. */
  constructor(rubber: string, tilt: number) {
    super();
    this.tilt = tilt;
    const wood = clay(WOOD, { rough: 0.55 });
    part(extruded('bat-core', oval(0.465, 0.3), 0.1, 0.03), this.rim, {}, this.blade);
    part(extruded('bat-face', oval(0.44, 0.275), 0.2, 0.015), clay(rubber, { rough: 0.5 }), {}, this.blade);
    const grip = group([0, HIT_H - 0.22, 0.05], this);
    grip.rotation.x = -1.02;
    part(cylinder(0.09, 0.12, 0.8, 16), wood, { at: [0, -0.36, 0] }, grip);
    part(cylinder(0.125, 0.125, 0.09, 16), clay(rubber, { rough: 0.5 }), { at: [0, -0.66, 0] }, grip);
  }

  hit(): void {
    this.swing = 1;
  }

  /** Limit Increase colours the edge as well as widening the blade. */
  boost(on: boolean): void {
    this.rim.color.set(on ? POWER_COLORS.extend : WOOD);
  }

  update(width: number, dt: number): void {
    this.swing = approach(this.swing, 0, 9, dt);
    this.width = approach(this.width, width, Bat.GROWTH, dt);
    this.blade.scale.set(this.width * (1 + this.swing * 0.05), 1 - this.swing * 0.08, 1);
    this.blade.rotation.x = this.tilt - this.swing * 0.7;
    this.blade.position.z = this.swing * -0.22;
  }
}

export type Mood = 'idle' | 'glad' | 'cross' | 'beaten';

/** The opponent: a card machine on a trolley, all greys, with a face where the screen is. It looks down +z. */
export class Processor extends Group {
  mood: Mood = 'idle';
  private readonly body = group([0, 1.05, 0], this);
  private readonly eyes: Mesh[] = [];
  private readonly mouth: Mesh;
  private readonly bars: Mesh[] = [];
  private readonly slip: Mesh;
  private readonly face = ownClay('#FFFFFF', { glow: '#DCE9FF', glowStrength: 0.9 });
  private busy = 0;
  private time = 0;
  private blinkIn = 2;

  constructor() {
    super();
    const shell = clay('#A3A9B5', { rough: 0.42, metal: 0.15 });
    const dark = clay('#3A404D', { rough: 0.5 });
    const screen = clay('#10141D', { rough: 0.2 });
    part(roundedBox(1.9, 0.5, 1.3, 0.2), dark, { at: [0, 0.3, 0] }, this);
    part(cylinder(0.32, 0.42, 0.9, 20), dark, { at: [0, 0.8, 0] }, this);
    part(roundedBox(2.5, 2.9, 1.15, 0.34, 5), shell, { at: [0, 1.55, 0] }, this.body);
    part(roundedBox(2.02, 1.24, 0.12, 0.055), screen, { at: [0, 2.05, 0.56] }, this.body);
    for (const x of [-0.46, 0.46]) {
      const at: [number, number, number] = [x, 2.16, 0.64];
      this.eyes.push(part(roundedBox(0.32, 0.44, 0.06, 0.028), this.face, { at, shadow: false }, this.body));
    }
    const mouthAt: [number, number, number] = [0, 1.68, 0.64];
    const lip = roundedBox(0.5, 0.09, 0.05, 0.022);
    this.mouth = part(lip, this.face, { at: mouthAt, shadow: false }, this.body);
    const keys = clay('#D5DAE3', { rough: 0.5 });
    for (let i = 0; i < 9; i++) {
      const at: [number, number, number] = [((i % 3) - 1) * 0.42, 1.12 - Math.floor(i / 3) * 0.3, 0.6];
      const key = part(roundedBox(0.3, 0.2, 0.1, 0.04), i === 8 ? this.face : keys, { at }, this.body);
      if (i === 8) this.bars.push(key);
    }
    for (const x of [-1.4, 1.4]) part(sphere(0.32, 18), dark, { at: [x, 1.35, 0.1] }, this.body);
    part(roundedBox(1.5, 0.12, 0.3, 0.05), dark, { at: [0, 3.02, -0.1] }, this.body);
    const paper = clay('#F4F6FA', { rough: 0.9 });
    this.slip = part(roundedBox(1.15, 1, 0.05, 0.02, 1), paper, { at: [0, 3, -0.1] }, this.body);
  }

  /** World position the arm is bolted to. */
  shoulder(out: Vector3): Vector3 {
    return this.body.localToWorld(out.set(1.4, 1.35, 0.1));
  }

  think(): void {
    this.busy = 1;
  }

  /** `look` is how far to its right the ball is, -1 to 1. `score` feeds the receipt. */
  update(look: number, score: number, dt: number): void {
    this.time += dt;
    this.busy = approach(this.busy, 0, 5, dt);
    const { mood, body, time } = this;
    const glad = mood === 'glad';
    const down = mood === 'beaten';
    body.position.y = 1.05 + Math.sin(time * 2.1) * 0.03 + (glad ? Math.abs(Math.sin(time * 9)) * 0.3 : 0);
    body.rotation.x = approach(body.rotation.x, down ? 0.34 : mood === 'cross' ? -0.08 : 0.06, 8, dt);
    body.rotation.z = approach(body.rotation.z, glad ? Math.sin(time * 9) * 0.07 : -look * 0.05, 12, dt);
    this.blinkIn -= dt;
    if (this.blinkIn < -0.1) this.blinkIn = 2.4 + (time % 1.7);
    const open = this.blinkIn < 0 ? 0.12 : glad ? 0.5 : down ? 0.22 : mood === 'cross' ? 0.62 : 1;
    this.eyes.forEach((eye, i) => {
      eye.scale.y = approach(eye.scale.y, open, 24, dt);
      eye.position.x = (i ? 0.46 : -0.46) + clamp(look, -1, 1) * 0.16;
      eye.rotation.z = approach(eye.rotation.z, mood === 'cross' ? (i ? 0.4 : -0.4) : 0, 14, dt);
    });
    this.mouth.scale.x = approach(this.mouth.scale.x, glad ? 1.9 : 1 - this.busy * 0.5, 14, dt);
    this.mouth.scale.y = approach(this.mouth.scale.y, glad ? 2.4 : 1 + this.busy * 1.6, 14, dt);
    this.face.emissiveIntensity = down ? 0.25 : 0.9 + this.busy * 0.5;
    const length = 0.12 + Math.min(score, 12) * 0.085;
    this.slip.scale.y = approach(this.slip.scale.y, length, 5, dt);
    this.slip.position.y = 3.02 + this.slip.scale.y / 2;
  }
}

/** A rod between two points, for the processor's arm. */
export class Rod extends Group {
  constructor(color: string, thickness: number) {
    super();
    part(cylinder(thickness, thickness, 1, 14), clay(color, { rough: 0.4 }), { turn: [TAU / 4, 0, 0] }, this);
  }

  span(from: Vector3, to: Vector3): void {
    this.position.lerpVectors(from, to, 0.5);
    this.scale.set(1, 1, from.distanceTo(to));
    this.lookAt(to);
  }
}

const patch = new PlaneGeometry(1, 1);

function ballTexture() {
  return drawnTexture('pong-ball', 1024, 512, (ctx, w, h) => {
    ctx.fillStyle = '#FFC83F';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#5B3600';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 250px ${FONT}`;
    for (const x of [0.25, 0.75]) ctx.fillText('$', w * x, h * 0.52);
  });
}

function shadowTexture() {
  return drawnTexture('pong-shadow', 128, 128, (ctx, w, h) => {
    const soft = ctx.createRadialGradient(w / 2, h / 2, w * 0.12, w / 2, h / 2, w / 2);
    soft.addColorStop(0, 'rgb(4 10 28 / 85%)');
    soft.addColorStop(0.55, 'rgb(4 10 28 / 60%)');
    soft.addColorStop(1, 'rgb(4 10 28 / 0%)');
    ctx.fillStyle = soft;
    ctx.fillRect(0, 0, w, h);
  });
}

/** The payment in play. The root sits on the table at the true position, so the shadow never lies. */
export class PayBall extends Group {
  readonly core: Mesh;
  readonly shadow: Mesh;
  /** Where it has just been, newest first. */
  readonly trail = Array.from({ length: 10 }, () => new Vector3());
  /** How far through its flight it was last frame, to notice the bounce. */
  flight = 0;
  squash = 0;

  constructor() {
    super();
    const skin = clay('#FFFFFF', { rough: 0.35, map: ballTexture(), glow: '#6B4300', glowStrength: 0.55 });
    this.core = part(sphere(BALL_SIZE, 26), skin, { shadow: false }, this);
    const dark = clay('#FFFFFF', { rough: 1, map: shadowTexture() });
    dark.transparent = true;
    dark.depthWrite = false;
    this.shadow = part(patch, dark, { at: [0, 0.015, 0], turn: [-TAU / 4, 0, 0], shadow: false }, this);
  }
}

const ARROWS: [number, number][] = [
  [-0.62, 0],
  [-0.3, 0.32],
  [-0.3, 0.13],
  [0.3, 0.13],
  [0.3, 0.32],
  [0.62, 0],
  [0.3, -0.32],
  [0.3, -0.13],
  [-0.3, -0.13],
  [-0.3, -0.32],
];

/** One pickup per power-up, told apart by outline: a cluster of balls, a double arrow, a bending line. */
export function pickupModel(kind: PowerUp, ring: number): { root: Group; icon: Group } {
  const root = new Group();
  const color = POWER_COLORS[kind];
  const skin = clay(color, { rough: 0.4, glow: color, glowStrength: 0.25 });
  part(torus(ring, 0.05), skin, { at: [0, 0.03, 0], turn: [TAU / 4, 0, 0], shadow: false }, root);
  const icon = group([0, 1.02, 0], root);
  // An ink token behind every shape, because the table itself is blue.
  part(cylinder(0.6, 0.6, 0.12, 36), clay(INK, { rough: 0.5 }), { turn: [TAU / 4, 0, 0] }, icon);
  part(torus(0.6, 0.075), skin, {}, icon);
  const front = group([0, 0, 0.12], icon);
  if (kind === 'multiball') {
    const gold = clay(GOLD, { rough: 0.35, glow: GOLD, glowStrength: 0.15 });
    for (let i = 0; i < 3; i++) {
      const angle = (i / 3) * TAU + TAU / 4;
      const at: [number, number, number] = [Math.cos(angle) * 0.24, Math.sin(angle) * 0.24, 0.02];
      part(sphere(0.19, 18), gold, { at }, front);
    }
  } else if (kind === 'extend') {
    part(extruded('widen', ARROWS, 0.08, 0.03), skin, { scale: 0.76 }, front);
  } else {
    const points = [
      [-0.38, -0.14],
      [-0.2, 0.2],
      [0.02, 0.02],
      [0.18, -0.2],
      [0.33, 0.0],
    ].map(([x = 0, y = 0]) => new Vector3(x, y, 0));
    part(new TubeGeometry(new CatmullRomCurve3(points), 40, 0.07, 12), skin, {}, front);
    part(cone(0.16, 0.26), skin, { at: [0.38, 0.12, 0], turn: [0, 0, -0.45] }, front);
  }
  return { root, icon };
}
