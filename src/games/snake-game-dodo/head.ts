import { Group, type Mesh } from 'three/webgpu';
import { clay, INK, LIME } from '../../engine/materials.ts';
import { approach, clamp, damp } from '../../engine/math.ts';
import { bake, capsule, group, part, roundedBox, sphere } from '../../engine/models/shapes.ts';
import { reducedMotion } from '../../engine/motion.ts';

/** The snake's head, about one cell long and facing +x. Big features, because it is only 20 pixels wide on a phone. */
export class Head extends Group {
  dizzy = false;
  private readonly rig = group();
  private readonly pupils: Mesh[] = [];
  private readonly lids: Mesh[] = [];
  private readonly crosses: Group[] = [];
  private readonly tongue = group([0.5, 0.02, 0]);
  private time = 0;
  private squash = 0;
  private gaze = 0;

  constructor() {
    super();
    const skin = clay(LIME, { rough: 0.42 });
    const shade = clay('#7FB40B', { rough: 0.5 });
    const white = clay('#FFFFFF', { rough: 0.2 });
    const ink = clay(INK, { rough: 0.3 });
    this.add(this.rig);

    const skull = new Group();
    part(sphere(0.5, 32), skin, { at: [0, 0.06, 0], scale: [1.06, 0.78, 1.02] }, skull);
    part(sphere(0.36, 28), skin, { at: [0.34, 0, 0], scale: [1, 0.72, 1.12] }, skull);
    part(sphere(0.46, 28), shade, { at: [0.06, -0.09, 0], scale: [1.3, 0.6, 1.06] }, skull);
    for (const z of [-0.12, 0.12])
      part(sphere(0.042, 10), ink, { at: [0.62, 0.13, z], shadow: false }, skull);
    for (const [x, size] of [
      [-0.12, 0.13],
      [-0.33, 0.1],
    ] as const) {
      part(sphere(size, 14), shade, { at: [x, x < -0.2 ? 0.31 : 0.4, 0], scale: [1, 0.5, 1] }, skull);
    }
    this.rig.add(bake(skull));

    for (const side of [-1, 1]) {
      const eye = group([0.13, 0.33, side * 0.27], this.rig);
      part(sphere(0.2, 22), white, {}, eye);
      this.pupils.push(part(sphere(0.115, 16), ink, { shadow: false }, eye));
      this.lids.push(part(sphere(0.212, 18), skin, {}, eye));
      const cross = group([0.05, 0.17, 0.05], eye);
      for (const lean of [-1, 1])
        part(roundedBox(0.3, 0.06, 0.085, 0.025, 1), ink, { turn: [0, (lean * Math.PI) / 4, 0] }, cross);
      this.crosses.push(cross);
    }

    const red = clay('#FF4757', { rough: 0.5 });
    part(capsule(0.05, 0.3), red, { at: [0.2, 0, 0], turn: [0, 0, Math.PI / 2] }, this.tongue);
    for (const side of [-1, 1])
      part(
        capsule(0.038, 0.14),
        red,
        { at: [0.42, 0, side * 0.06], turn: [0, side * -0.6, Math.PI / 2] },
        this.tongue,
      );
    this.rig.add(this.tongue);
  }

  /** Flattens for a moment, for a gulp or a knock. */
  gulp(amount: number): void {
    this.squash = amount;
  }

  /** `gaze` is where the eyes point, as an angle around y in the head's own space. */
  update(dt: number, gaze: number): void {
    const still = reducedMotion();
    this.time += dt;
    this.squash = approach(this.squash, 0, 10, dt);
    const s = still ? 0 : this.squash;
    this.rig.scale.set(1 - s * 0.16, 1 + s * 0.22, 1 + s * 0.3);

    this.gaze += Math.atan2(Math.sin(gaze - this.gaze), Math.cos(gaze - this.gaze)) * damp(12, dt);
    const blink = !still && !this.dizzy && this.time % 3.1 > 2.98;
    for (const pupil of this.pupils) {
      pupil.visible = !this.dizzy;
      pupil.position.set(Math.cos(this.gaze) * 0.09, 0.115, -Math.sin(this.gaze) * 0.09);
    }
    for (const lid of this.lids) lid.visible = blink;
    for (const cross of this.crosses) cross.visible = this.dizzy;

    const flick = still ? 0 : clamp(Math.sin(this.time * 2.3) * 5 - 3.8, 0, 1);
    this.tongue.visible = this.dizzy || flick > 0.02;
    this.tongue.scale.set(this.dizzy ? 1 : flick, 1, 1);
    this.tongue.rotation.y = still ? 0 : Math.sin(this.time * 34) * 0.18 * flick;
  }
}
