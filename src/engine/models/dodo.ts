import { type BufferGeometry, Group, type Mesh, SphereGeometry, Vector3 } from 'three/webgpu';
import { clay, INK, LIME } from '../materials.ts';
import { approach, clamp } from '../math.ts';
import { cylinder, group, part, roundedBox, sphere } from './shapes.ts';

export type DodoPose = 'idle' | 'run' | 'fly' | 'duck' | 'hit' | 'cheer';

let beak: BufferGeometry | null = null;

/** The hooked beak: a stretched sphere whose front end curls down and narrows. */
function beakGeometry(): BufferGeometry {
  if (beak) return beak;
  const geometry = new SphereGeometry(0.2, 28, 20);
  const position = geometry.getAttribute('position');
  const v = new Vector3();
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i);
    const along = clamp((v.x + 0.2) / 0.4, 0, 1);
    const narrow = 1 - 0.55 * along ** 1.4;
    v.x *= 1.9;
    v.y = v.y * narrow * 1.05 - 0.2 * along ** 2.6;
    v.z *= narrow * 0.82;
    position.setXYZ(i, v.x, v.y, v.z);
  }
  geometry.computeVertexNormals();
  beak = geometry;
  return geometry;
}

/**
 * The Dodo mascot. About 1.6 units tall, feet at y = 0, facing +x. Lime body, ink beak and feet, matching
 * the logo. Animate it by setting `pose` and calling `update` every frame.
 */
export class Dodo extends Group {
  pose: DodoPose = 'idle';
  /** Steps per second while running, wing beats while flying. */
  pace = 2.4;
  private phase = 0;
  private readonly rig = group();
  /** Clothes go on these two, so that they move along. */
  readonly body = group([0, 0.62, 0]);
  readonly head = group([0.24, 0.5, 0]);
  private readonly wings: [Group, Group];
  private readonly legs: [Group, Group];
  private readonly eyes: Mesh[] = [];
  private readonly lids: Mesh[] = [];
  private squash = 0;
  private blinkIn = 2;

  constructor(options: { body?: string; belly?: string } = {}) {
    super();
    const skin = clay(options.body ?? LIME, { rough: 0.55 });
    const belly = clay(options.belly ?? '#EDFFB8', { rough: 0.65 });
    const ink = clay(INK, { rough: 0.38 });
    const white = clay('#FFFFFF', { rough: 0.25 });

    this.add(this.rig);
    this.rig.add(this.body);
    part(sphere(0.48, 32), skin, { scale: [1.12, 0.98, 0.94] }, this.body);
    part(sphere(0.42, 28), belly, { at: [0.13, -0.09, 0], scale: [1.02, 0.9, 0.88] }, this.body);

    const tail = group([-0.5, 0.16, 0], this.body);
    for (const [y, z, size] of [
      [0.1, 0, 0.15],
      [0, 0.11, 0.12],
      [0, -0.11, 0.12],
    ] as const) {
      part(sphere(size, 16), belly, { at: [0, y, z] }, tail);
    }

    this.body.add(this.head);
    part(sphere(0.33, 28), skin, { at: [0, 0.14, 0], scale: [1, 1.02, 0.96] }, this.head);
    part(cylinder(0.25, 0.34, 0.3), skin, { at: [-0.05, -0.06, 0], turn: [0, 0, -0.25] }, this.head);
    part(beakGeometry(), ink, { at: [0.38, 0.1, 0] }, this.head);
    for (const side of [1, -1]) {
      const eye = part(sphere(0.092, 18), white, { at: [0.2, 0.27, side * 0.2] }, this.head);
      part(sphere(0.05, 14), ink, { at: [0.055, 0.005, side * 0.028] }, eye);
      part(sphere(0.016, 8), white, { at: [0.095, 0.03, side * 0.03], shadow: false }, eye);
      const lid = part(sphere(0.1, 16), skin, { at: [0.2, 0.27, side * 0.2] }, this.head);
      lid.visible = false;
      this.eyes.push(eye);
      this.lids.push(lid);
    }
    for (const [y, x, tilt] of [
      [0.5, -0.02, 0.2],
      [0.48, -0.1, 0.65],
    ] as const) {
      part(roundedBox(0.06, 0.2, 0.06, 0.028), skin, { at: [x, y, 0], turn: [0, 0, tilt] }, this.head);
    }

    const wing = (side: 1 | -1) => {
      const pivot = group([-0.02, 0.1, side * 0.42], this.body);
      part(sphere(0.26, 20), skin, { at: [-0.1, -0.14, side * 0.04], scale: [1.05, 0.82, 0.26] }, pivot);
      part(sphere(0.12, 14), belly, { at: [-0.32, -0.2, side * 0.05], scale: [1.1, 0.6, 0.3] }, pivot);
      return pivot;
    };
    this.wings = [wing(1), wing(-1)];

    const leg = (side: 1 | -1) => {
      const pivot = group([0, 0.3, side * 0.17], this.rig);
      part(cylinder(0.055, 0.05, 0.28, 12), ink, { at: [0, -0.13, 0] }, pivot);
      part(roundedBox(0.28, 0.07, 0.19, 0.034), ink, { at: [0.07, -0.265, 0] }, pivot);
      return pivot;
    };
    this.legs = [leg(1), leg(-1)];
  }

  /** Quick squash, for landings and hits. Positive flattens, negative stretches. */
  bounce(amount: number): void {
    this.squash = amount;
  }

  update(dt: number): void {
    this.phase += dt * this.pace * Math.PI * 2;
    const { phase, pose } = this;
    const [wingL, wingR] = this.wings;
    const [legL, legR] = this.legs;
    const swing = Math.sin(phase);

    let lean = 0;
    let lift = Math.sin(phase * 0.28) * 0.015;
    let nod = 0;
    let flap = 0.12 + Math.sin(phase * 0.28) * 0.05;
    let stride = 0;
    let height = 1;
    if (pose === 'run') {
      lean = -0.12;
      lift = Math.abs(swing) * 0.09;
      nod = Math.sin(phase * 2) * 0.06;
      flap = 0.35 + Math.sin(phase * 2) * 0.15;
      stride = swing * 0.95;
    } else if (pose === 'duck') {
      lean = -0.3;
      height = 0.58;
      nod = 0.25;
      stride = swing * 0.8;
      flap = 0.15;
    } else if (pose === 'fly') {
      flap = 0.75 + swing * 0.85;
      nod = -0.05;
      stride = 0.7;
    } else if (pose === 'hit') {
      lean = 0.5;
      flap = 1.6;
      nod = 0.3;
      stride = 0.6;
    } else if (pose === 'cheer') {
      lift = Math.abs(swing) * 0.24;
      flap = 1.8 + swing * 0.5;
      nod = 0.2;
    }

    this.squash = approach(this.squash, 0, 11, dt);
    const tall = height * (1 - this.squash * 0.35);
    const wide = 1 + (1 - tall) * 0.45;
    this.rig.scale.y = approach(this.rig.scale.y, tall, 24, dt);
    this.rig.scale.x = this.rig.scale.z = approach(this.rig.scale.x, wide, 24, dt);
    this.rig.position.y = lift;
    this.body.rotation.z = approach(this.body.rotation.z, lean, 14, dt);
    this.head.rotation.z = approach(this.head.rotation.z, nod - lean * 0.6, 14, dt);
    wingL.rotation.x = -flap;
    wingR.rotation.x = flap;
    const together = pose === 'fly' || pose === 'hit';
    legL.rotation.z = together ? -stride : stride;
    legR.rotation.z = -stride;

    this.blinkIn -= dt;
    if (this.blinkIn < -0.12) this.blinkIn = 1.6 + Math.random() * 3;
    const closed = pose === 'hit' || this.blinkIn < 0;
    for (const lid of this.lids) lid.visible = closed;
    for (const eye of this.eyes) eye.visible = !closed;
  }
}
