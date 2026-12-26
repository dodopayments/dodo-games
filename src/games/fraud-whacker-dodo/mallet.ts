import { Group, Vector3 } from 'three/webgpu';
import { clay, INK, LIME } from '../../engine/materials.ts';
import { approach, clamp, easeOutBack, lerp, TAU } from '../../engine/math.ts';
import { bake, capsule, cylinder, group, part, torus } from '../../engine/models/shapes.ts';
import { IMPACT } from './targets.ts';

/** Hand to head, in world units. */
const REACH = 2;
/** Tilt of the handle: raised and ready, and flat on the target. */
const READY = 0.88;
const STRUCK = 0.06;
const HOLD = 0.05;
const LIFT = 0.3;

/** Head at the origin with the handle along +z. The faces that hit point up and down. */
function model(): Group {
  const g = new Group();
  const ink = clay(INK, { rough: 0.45 });
  const lime = clay(LIME, { rough: 0.5 });
  part(cylinder(0.4, 0.4, 0.72, 36), lime, {}, g);
  for (const y of [-0.38, 0.38]) {
    part(cylinder(0.44, 0.44, 0.16, 36), ink, { at: [0, y, 0] }, g);
    part(cylinder(0.3, 0.3, 0.02, 32), lime, { at: [0, y * 1.22, 0] }, g);
    part(
      torus(0.42, 0.035),
      clay('#FBFAF4', { rough: 0.5 }),
      { at: [0, y * 0.72, 0], turn: [TAU / 4, 0, 0] },
      g,
    );
  }
  part(capsule(0.085, 1.75), clay('#B4763C', { rough: 0.65 }), { at: [0, 0, 1.1], turn: [TAU / 4, 0, 0] }, g);
  part(capsule(0.115, 0.5), ink, { at: [0, 0, 1.85], turn: [TAU / 4, 0, 0] }, g);
  return bake(g);
}

/**
 * The player's mallet. The hand moves and the head swings around it, so a whack is one short arc. Positions
 * are in the space of the deck.
 */
export class Mallet extends Group {
  private readonly head = group([0, 0, -REACH], this);
  /** Where the head hovers between whacks. */
  private readonly rest = new Vector3(2, 1.5, 1);
  private readonly target = new Vector3();
  private readonly hand = new Vector3();
  private from = READY;
  private since = 9;

  constructor() {
    super();
    this.rotation.order = 'YXZ';
    this.head.add(model());
    this.rotation.set(READY, 0.4, 0);
    this.handFor(this.rest, READY, this.position);
  }

  hover(at: Vector3): void {
    this.rest.copy(at);
  }

  swing(at: Vector3): void {
    // A second whack straight after the first still needs a visible lift.
    this.from = Math.max(this.rotation.x, 0.6);
    this.since = 0;
    this.target.copy(at);
  }

  /** Where the hand has to be for the head to sit at `head` with the handle tilted by `tilt`. */
  private handFor(head: Vector3, tilt: number, out: Vector3): Vector3 {
    const flat = Math.cos(tilt) * REACH;
    const yaw = this.rotation.y;
    return out.set(
      head.x + Math.sin(yaw) * flat,
      head.y - Math.sin(tilt) * REACH,
      head.z + Math.cos(yaw) * flat,
    );
  }

  update(dt: number): void {
    this.since += dt;
    const { since } = this;
    const striking = since < IMPACT + HOLD;
    if (striking) {
      this.rotation.x = lerp(this.from, STRUCK, clamp(since / IMPACT, 0, 1) ** 2);
      this.handFor(this.target, STRUCK, this.hand);
      this.position.lerp(this.hand, since < IMPACT ? clamp((dt / IMPACT) * 1.6, 0, 1) : 1);
    } else {
      const back = clamp((since - IMPACT - HOLD) / LIFT, 0, 1);
      this.rotation.x = lerp(STRUCK, READY, easeOutBack(back, 1.5));
      this.handFor(this.rest, READY, this.hand);
      const rate = back < 1 ? 11 : 24;
      this.position.set(
        approach(this.position.x, this.hand.x, rate, dt),
        approach(this.position.y, this.hand.y, rate, dt),
        approach(this.position.z, this.hand.z, rate, dt),
      );
    }
    // The rubber head flattens as it lands.
    const squash = since < IMPACT ? 0 : Math.exp(-(since - IMPACT) * 22);
    this.head.scale.set(1 + squash * 0.22, 1 - squash * 0.34, 1 + squash * 0.22);
  }
}
