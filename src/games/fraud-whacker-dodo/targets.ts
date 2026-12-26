import { Group, type Mesh } from 'three/webgpu';
import { clay } from '../../engine/materials.ts';
import { clamp, easeOutBack, smoothstep, TAU } from '../../engine/math.ts';
import { bake, group, part } from '../../engine/models/shapes.ts';
import { reducedMotion } from '../../engine/motion.ts';
import { Bomb } from './bomb.ts';
import { fraudBot, glint, goldenFraud, legitPayment } from './models.ts';
import type { Kind, Target } from './sim.ts';

/** How far down a target waits, in world units. */
const HIDDEN = -1.6;
const RISE = 0.3;
/** Seconds the mallet needs to come down, so the squash waits for it. */
export const IMPACT = 0.05;

const BUILD = { fraud: fraudBot, golden: goldenFraud, legit: legitPayment };
const baked = new Map<Kind, Group>();

function body(kind: Exclude<Kind, 'decoy'>): Group {
  const model = baked.get(kind) ?? bake(BUILD[kind]());
  baked.set(kind, model);
  return model.clone();
}

/** One target on its piston. `pose` is all the view has to call each frame. */
export class TargetModel extends Group {
  readonly bomb: Bomb | null;
  private readonly rig = group([0, 0, 0], this);
  private readonly glints: Mesh[] = [];

  constructor(kind: Kind) {
    super();
    if (kind === 'decoy') {
      this.bomb = new Bomb();
      this.rig.add(this.bomb);
      return;
    }
    this.bomb = null;
    this.rig.add(body(kind));
    if (kind !== 'golden') return;
    const shine = clay('#FFF6D0', { glow: '#FFE9A0', glowStrength: 1.6 });
    for (let i = 0; i < 3; i++) this.glints.push(part(glint(), shine, { shadow: false }, this.rig));
  }

  /** `age` is blended between steps. `time` drives idle motion. */
  pose(target: Target, age: number, time: number): void {
    const { rig } = this;
    rig.rotation.set(0, 0, 0);
    rig.scale.setScalar(1);
    switch (target.pose) {
      case 'hit': {
        const t = clamp((age - IMPACT) / 0.19, 0, 1);
        const flat = Math.sin(Math.min(1, t * 2.2) * (TAU / 4));
        rig.scale.set(1 + flat * 0.3, 1 - flat * 0.66, 1 + flat * 0.3);
        rig.position.y = -smoothstep(0.45, 1, t) * 0.9;
        break;
      }
      case 'blown':
        this.bomb?.explode(age);
        break;
      case 'left':
        rig.position.y = HIDDEN * smoothstep(0, 0.18, age);
        break;
      case 'up':
        this.stand(target, age, reducedMotion() ? null : time);
        break;
    }
  }

  /** Without a `time` the target only rises and burns, for players who asked for less motion. */
  private stand(target: Target, age: number, time: number | null): void {
    const { rig } = this;
    const rise = clamp(age / RISE, 0, 1);
    const used = age / target.life;
    if (time === null) {
      rig.position.y = HIDDEN * (1 - smoothstep(0, 0.5, rise));
      this.bomb?.burn(used, 0, 0);
      return;
    }
    rig.position.y = HIDDEN * (1 - easeOutBack(rise, 1.9));
    // Stretches on the way up, settles with a wobble, then ducks a little before leaving.
    const stretch = Math.sin(rise * Math.PI) * 0.16;
    const settle = Math.sin(age * 26) * Math.exp(-age * 7) * 0.1;
    const duck = smoothstep(0.22, 0.02, target.life - age) * 0.14;
    const tall = 1 + stretch + settle - duck;
    rig.scale.set(1 - (tall - 1) * 0.5, tall, 1 - (tall - 1) * 0.5);
    rig.rotation.z = Math.sin(time * 5 + target.id * 1.7) * (target.kind === 'legit' ? 0.1 : 0.05);
    rig.rotation.y = Math.sin(time * 3.1 + target.id) * 0.12;
    this.glints.forEach((star, i) => {
      const angle = time * 2.2 + (i / 3) * TAU;
      star.position.set(
        Math.cos(angle) * 0.68,
        0.6 + Math.sin(time * 3 + i * 2) * 0.35,
        Math.sin(angle) * 0.6,
      );
      star.rotation.z = time * 2 + i;
      star.scale.setScalar(0.6 + Math.sin(time * 9 + i * 2.1) * 0.45);
    });
    const urgency = smoothstep(0.55, 1, used);
    this.bomb?.burn(used, urgency * (0.5 + Math.sin(age * (22 + urgency * 26)) * 0.5), time);
  }
}
