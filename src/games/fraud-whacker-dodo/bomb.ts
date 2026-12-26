import { CatmullRomCurve3, Group, TubeGeometry, Vector3 } from 'three/webgpu';
import { drawnTexture } from '../../engine/labels.ts';
import { clay, INK, ownClay } from '../../engine/materials.ts';
import { clamp, TAU } from '../../engine/math.ts';
import { bake, cylinder, group, part, sphere } from '../../engine/models/shapes.ts';
import { reducedMotion } from '../../engine/motion.ts';
import { glint, LOOK_UP, onPiston, steel } from './models.ts';
import { RULES } from './sim.ts';

/** The arrow that turns back on itself: money going the wrong way. */
const chargebackBadge = () =>
  drawnTexture('fw-chargeback', 256, 256, (ctx, w) => {
    ctx.fillStyle = '#FF9F1C';
    ctx.fillRect(0, 0, w, w);
    ctx.strokeStyle = ctx.fillStyle = INK;
    ctx.lineWidth = 40;
    ctx.beginPath();
    ctx.arc(w / 2 + 6, w / 2 + 8, 68, -2, 2.5);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(24, 96);
    ctx.lineTo(136, 108);
    ctx.lineTo(92, 8);
    ctx.fill();
  });

const FUSE = new CatmullRomCurve3([
  new Vector3(0, 0, 0),
  new Vector3(0.02, 0.2, 0.02),
  new Vector3(0.2, 0.36, 0.05),
  new Vector3(0.46, 0.26, 0.08),
  new Vector3(0.62, 0, 0.1),
  new Vector3(0.78, -0.12, 0.12),
  new Vector3(0.94, 0.02, 0.14),
]);
const FUSE_STEPS = 48;
const FUSE_SIDES = 8;
const FUSE_AT = new Vector3(-0.08, 0.98, 0);

function casing(): Group {
  const { whole, head } = onPiston('#C96A00');
  const band = clay('#FF9F1C', { rough: 0.45 });
  part(cylinder(0.17, 0.19, 0.16, 20), steel, { at: [0, 0.93, 0] }, head);
  const badge = clay('#FFFFFF', { map: chargebackBadge(), rough: 0.5 });
  const disc = part(cylinder(0.32, 0.34, 0.05, 32), [band, badge, band], { at: [0, 0.42, 0.45] }, head);
  disc.rotation.set(TAU / 4, TAU / 4, 0);
  return bake(whole);
}

let shared: Group | null = null;

/** The chargeback: a bomb whose fuse gets shorter as its time runs out. */
export class Bomb extends Group {
  private readonly shell = ownClay('#2B2D38', { rough: 0.32, glow: '#FF3B1F', glowStrength: 0 });
  private readonly fuse = new TubeGeometry(FUSE, FUSE_STEPS, 0.055, FUSE_SIDES);
  private readonly spark = new Group();
  private readonly whole = group([0, 0, 0], this);
  private readonly fireball = [
    part(sphere(1, 24), clay('#FF7A1F', { glow: '#FF5A00', glowStrength: 0.9 }), { shadow: false }, this),
    part(sphere(0.72, 24), clay('#FFE27A', { glow: '#FFD23F', glowStrength: 1.4 }), { shadow: false }, this),
  ];

  constructor() {
    super();
    shared ??= casing();
    this.whole.add(shared.clone());
    const head = group([0, 0.06, 0], this.whole);
    head.rotation.x = -LOOK_UP;
    part(sphere(0.48, 32), this.shell, { at: [0, 0.44, 0] }, head);
    part(this.fuse, clay('#F2E2BE', { rough: 0.9 }), {}, head).position.copy(FUSE_AT);
    const flame = clay('#FFC400', { glow: '#FFB000', glowStrength: 1.1 });
    part(sphere(0.085, 12), flame, { shadow: false }, this.spark);
    for (const turn of [0, 0.8]) {
      part(glint(), flame, { turn: [0, 0, turn], scale: 1.35, shadow: false }, this.spark);
    }
    head.add(this.spark);
  }

  /** `burnt` from 0 to 1 eats the fuse from its loose end down to the bomb. `alarm` heats up the shell. */
  burn(burnt: number, alarm: number, time: number): void {
    this.whole.visible = true;
    for (const ball of this.fireball) ball.visible = false;
    // The last step is hidden in the neck. Drawing none at all makes WebGPU complain.
    const steps = Math.max(1, Math.round(FUSE_STEPS * (1 - burnt)));
    this.fuse.setDrawRange(0, steps * FUSE_SIDES * 6);
    this.shell.emissiveIntensity = alarm * 0.9;
    FUSE.getPoint(steps / FUSE_STEPS, this.spark.position).add(FUSE_AT);
    this.spark.scale.setScalar(1 + Math.sin(time * 47) * 0.2);
    this.spark.rotation.z = time * 9;
  }

  /** The bomb is gone and a fireball swells and collapses in its place. */
  explode(age: number): void {
    this.whole.visible = false;
    const size = Math.sin(clamp(age / RULES.leaveCooldown, 0, 1) ** 0.6 * Math.PI) * 1.25;
    this.fireball.forEach((ball, i) => {
      ball.visible = !reducedMotion();
      ball.position.set(0, 0.5 + i * 0.35, i * 0.4);
      ball.scale.setScalar(Math.max(0.001, size));
    });
  }

  /** World position of the burning end. */
  sparkAt(out: Vector3): Vector3 {
    return this.spark.getWorldPosition(out);
  }
}
