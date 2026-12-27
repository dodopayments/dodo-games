import { Color, Group, type Mesh, type MeshStandardNodeMaterial } from 'three/webgpu';
import { clay, INK, ownClay } from '../../engine/materials.ts';
import { approach, clamp, easeOutBack } from '../../engine/math.ts';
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
import { dress, type Look, VIP_GOLD } from './looks.ts';
import type { Payment } from './sim.ts';
import { TENDER_REACH, tenderSet } from './tender.ts';

/** `arriving` is on the way to the queue, with the payment still in a pocket. */
export type Mood = 'arriving' | 'waiting' | 'served' | 'settled' | 'lost';

export interface Pose {
  mood: Mood;
  pays: Payment;
  /** 1 calm to 0 gone. */
  patience: number;
  /** First in line: the payment goes up high and grows. */
  front: boolean;
  /** Ground speed in units per second. */
  speed: number;
  /** Since they left the queue. */
  seconds: number;
}

/** Same thresholds as the faces of the original. */
const CALM = 0.6;
const CROSS = 0.3;
const BAR = { calm: '#2FBF6B', uneasy: '#FFB020', cross: '#FF4757' } as const;
const FURIOUS = new Color('#E8301F');
const HELD = { waiting: 0.76, front: 1.12 } as const;

/** Low-poly shopper about 1.75 units tall, feet at y = 0, facing +z, holding a payment overhead. */
export class Person extends Group {
  readonly vip: boolean;
  private readonly figure = group([0, 0, 0], this);
  private readonly torso = group([0, 0.86, 0], this.figure);
  private readonly head = group([0, 0.6, 0.02], this.torso);
  private readonly arms: Group[] = [];
  private readonly legs: Group[] = [];
  private readonly shoes: Mesh[] = [];
  private readonly brows: Mesh[] = [];
  private readonly mouth: Mesh;
  private readonly bag: Group;
  private readonly held = group([0, 0, 0], this);
  private readonly tender = tenderSet();
  private readonly meter = group([0, 0, 0], this);
  private readonly fill: Mesh;
  private readonly skin: MeshStandardNodeMaterial;
  private readonly natural: Color;
  private readonly tall: number;
  private readonly barColors: Record<keyof typeof BAR, MeshStandardNodeMaterial>;
  private stride = 0;
  private time = Math.random() * 10;
  /** 0 arms down, 1 holding the payment up. */
  private raised = 0;
  private grown: number = HELD.waiting;
  private flinch = 0;

  constructor(look: Look, vip: boolean) {
    super();
    this.vip = vip;
    const { figure, torso, head } = this;
    this.tall = look.tall;
    figure.scale.set(look.wide * look.tall, look.tall, look.wide * look.tall);
    this.skin = ownClay(look.skin, { rough: 0.7 });
    this.natural = this.skin.color.clone();
    const top = clay(
      look.top,
      vip ? { rough: 0.3, metal: 0.4, glow: look.top, glowStrength: 0.1 } : { rough: 0.85 },
    );
    const legs = clay(look.legs, { rough: 0.85 });
    const shoe = clay(look.shoes, { rough: 0.6 });

    const trunk = dress(look.body);
    part(capsule(0.32, 0.18), top, { scale: [1, 1, 0.92] }, trunk);
    part(cylinder(0.3, 0.27, 0.16, 22), legs, { at: [0, -0.34, 0], scale: [1, 1, 0.92] }, trunk);
    torso.add(bake(trunk));

    part(sphere(0.3, 26), this.skin, { scale: [1, 1.02, 0.97] }, head);
    for (const x of [-1, 1]) part(sphere(0.07, 12), this.skin, { at: [x * 0.295, 0, 0] }, head);
    part(sphere(0.045, 12), this.skin, { at: [0, -0.02, 0.3] }, head);
    const ink = clay(INK, { rough: 0.4 });
    for (const x of [-1, 1]) {
      part(
        sphere(0.036, 12),
        ink,
        { at: [x * 0.105, 0.03, 0.272], scale: [1, 1.35, 0.6], shadow: false },
        head,
      );
      this.brows.push(
        part(
          roundedBox(0.12, 0.032, 0.03, 0.012, 1),
          ink,
          { at: [x * 0.105, 0.125, 0.285], shadow: false },
          head,
        ),
      );
    }
    this.mouth = part(torus(0.075, 0.019, Math.PI), ink, { at: [0, -0.1, 0.27], shadow: false }, head);
    head.add(bake(dress(look.head)));

    for (const x of [-1, 1]) {
      const arm = group([x * 0.33, 0.24, 0], torso);
      part(capsule(0.092, 0.34), top, { at: [0, -0.2, 0] }, arm);
      part(sphere(0.1, 14), this.skin, { at: [0, -0.5, 0] }, arm);
      this.arms.push(arm);
      const leg = group([x * 0.15, 0.48, 0], figure);
      part(capsule(0.11, 0.24), legs, { at: [0, -0.2, 0] }, leg);
      this.shoes.push(part(roundedBox(0.2, 0.13, 0.34, 0.06), shoe, { at: [0, -0.41, 0.06] }, leg));
      this.legs.push(leg);
    }

    this.bag = group([0, -0.72, 0.02], this.arms[0]);
    part(roundedBox(0.34, 0.4, 0.2, 0.025), clay('#C89A66', { rough: 0.9 }), {}, this.bag);
    part(torus(0.08, 0.016, Math.PI), clay('#8C6238'), { at: [0, 0.2, 0] }, this.bag);
    part(
      cylinder(0.08, 0.08, 0.01, 20),
      clay('#C6FE1E'),
      { at: [0, 0, 0.102], turn: [Math.PI / 2, 0, 0] },
      this.bag,
    );

    this.held.add(this.tender.root);
    if (vip) {
      part(
        cylinder(0.62, 0.66, 0.04, 40),
        clay(VIP_GOLD, { glow: VIP_GOLD, glowStrength: 0.7 }),
        { at: [0, 0.02, 0], shadow: false },
        this,
      );
      part(
        cylinder(0.53, 0.53, 0.05, 40),
        clay('#B3202F', { rough: 0.9 }),
        { at: [0, 0.025, 0], shadow: false },
        this,
      );
    }
    part(roundedBox(1.06, 0.2, 0.05, 0.024, 2), clay(INK, { rough: 0.5 }), { shadow: false }, this.meter);
    this.barColors = {
      calm: clay(BAR.calm, { glow: BAR.calm, glowStrength: 0.35 }),
      uneasy: clay(BAR.uneasy, { glow: BAR.uneasy, glowStrength: 0.35 }),
      cross: clay(BAR.cross, { glow: BAR.cross, glowStrength: 0.6 }),
    };
    this.fill = part(
      roundedBox(0.98, 0.12, 0.05, 0.024, 2),
      this.barColors.calm,
      { at: [0, 0, 0.02], shadow: false },
      this.meter,
    );
  }

  /** Ready for someone new to walk in with. */
  reset(): void {
    this.raised = this.flinch = 0;
    this.grown = HELD.waiting;
    this.skin.color.copy(this.natural);
  }

  /** A wrong answer: they recoil and shake the payment at the till. */
  refuse(): void {
    this.flinch = 1;
  }

  /** Height of the payment's middle above the floor. */
  get tenderHeight(): number {
    return this.held.position.y;
  }

  pose({ mood, pays, patience, front, speed, seconds: leaving }: Pose, dt: number): void {
    this.time += dt;
    const still = reducedMotion();
    const { time, figure, torso, head, held, meter } = this;
    const waiting = mood === 'waiting';
    const happy = mood === 'served' || mood === 'settled';
    const calm = mood === 'lost' ? 0 : happy ? 1 : clamp(patience, 0, 1);
    const anger = clamp((CROSS + 0.12 - calm) / 0.3, 0, 1);
    const unease = clamp((CALM - calm) / 0.35, 0, 1);
    const walk = clamp(speed / 2.4, 0, 1);

    this.flinch = Math.max(0, this.flinch - dt * 2.6);
    this.raised = approach(this.raised, waiting ? 1 : 0, 20, dt);
    this.grown = approach(this.grown, front ? HELD.front : HELD.waiting, 12, dt);
    this.skin.color.copy(this.natural).lerp(FURIOUS, anger * 0.72);

    // Legs: stride while moving, an impatient tap while standing.
    this.stride += dt * (4 + speed * 2.6);
    const swing = Math.sin(this.stride) * walk * 0.85;
    const [left, right] = this.legs;
    if (left && right) {
      left.rotation.x = swing;
      right.rotation.x = -swing;
    }
    const tap = still ? 0 : Math.max(0, Math.sin(time * (7 + anger * 9))) * unease * (1 - walk);
    const [, tapping] = this.shoes;
    if (tapping) tapping.rotation.x = -0.75 * tap;

    // A happy customer jumps before turning for the door.
    const hop = happy && !still ? Math.max(0, Math.sin(clamp(leaving / 0.42, 0, 1) * Math.PI)) * 0.42 : 0;
    const stamp = mood === 'lost' ? Math.abs(swing) * 0.12 : Math.abs(swing) * 0.07;
    const shake = still ? 0 : Math.sin(time * 34) * (anger * 0.022 + this.flinch * 0.06) * (waiting ? 1 : 0);
    figure.position.set(shake, hop + stamp, 0);
    torso.rotation.set(
      walk * 0.14 + anger * 0.1 - this.flinch * 0.25,
      0,
      still ? 0 : Math.sin(time * 1.7) * 0.03,
    );
    torso.scale.y = 1 + (still ? 0 : Math.sin(time * 2.3) * 0.012);
    head.rotation.set(
      anger * 0.12,
      0,
      still ? 0 : Math.sin(time * (1.3 + anger * 9)) * (0.05 + anger * 0.09),
    );

    // Arms: both up with the payment, a fist shaken when lost, a bag carried home when served.
    this.arms.forEach((arm, i) => {
      const side = i ? 1 : -1;
      const fist = mood === 'lost' && i === 1 ? -2.5 + Math.sin(time * 18) * 0.35 : 0;
      const cheer = happy && leaving < 0.5 ? -2.9 : 0;
      const loose = fist || cheer || -swing * side * 0.8;
      arm.rotation.x = loose + (-2.92 - loose) * this.raised;
      arm.rotation.z = side * (0.12 + this.raised * 0.1);
    });
    this.bag.visible = happy && leaving > 0.3;

    // The brows drop and the mouth rolls over from a smile, through a flat line, to a frown.
    this.brows.forEach((brow, i) => {
      brow.rotation.z = (i ? 1 : -1) * (unease * 0.2 + anger * 0.42);
      brow.position.y = 0.135 - anger * 0.035;
    });
    this.mouth.rotation.x = Math.PI * (1 - clamp((1 - calm) * 1.35 - 0.15, 0, 1));

    // The payment rides on the hands. Once accepted it drops into the till, so it shrinks away.
    this.tender.show(pays);
    const paid = happy
      ? 1 - clamp(leaving / 0.16, 0, 1)
      : mood === 'lost'
        ? 1 - clamp(leaving / 0.3, 0, 1)
        : 1;
    held.visible = paid > 0 && mood !== 'arriving';
    const size = this.grown * paid * (waiting ? easeOutBack(clamp(this.raised, 0, 1), 1.2) : 1);
    held.scale.setScalar(Math.max(0.001, size));
    const bob = front && waiting && !still ? Math.sin(time * 5.7) * 0.035 : 0;
    const half = TENDER_REACH[pays];
    held.position.set(shake * 2, 1.86 * this.tall + half * this.grown + bob + hop, 0.12);
    // Always square to the counter, whichever way the person is walking.
    held.rotation.y = meter.rotation.y = -this.rotation.y;
    held.rotation.z = still ? 0 : Math.sin(time * 2.1) * 0.035 + Math.sin(time * 38) * this.flinch * 0.16;

    meter.visible = waiting && this.raised > 0.5;
    meter.scale.setScalar(this.grown);
    meter.position.set(0, held.position.y + (half + 0.2) * this.grown, 0.12);
    this.fill.scale.x = Math.max(0.02, calm);
    this.fill.position.x = -0.49 * (1 - calm);
    this.fill.material = this.barColors[calm > CALM ? 'calm' : calm > CROSS ? 'uneasy' : 'cross'];
  }
}
