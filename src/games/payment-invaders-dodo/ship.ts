import { dot, float, normalView, positionViewDirection, pow, color as tint, uniform } from 'three/tsl';
import { AdditiveBlending, Group, type Mesh, MeshBasicNodeMaterial } from 'three/webgpu';
import { clay, LIME, ownClay } from '../../engine/materials.ts';
import { approach, clamp, easeOutBack, lerp, TAU } from '../../engine/math.ts';
import { Dodo } from '../../engine/models/dodo.ts';
import {
  bake,
  capsule,
  cone,
  cylinder,
  extruded,
  group,
  part,
  roundedBox,
  sphere,
  torus,
} from '../../engine/models/shapes.ts';
import { reducedMotion } from '../../engine/motion.ts';
import { RULES, type State } from './sim.ts';

export const SPREAD_COLOR = '#FF8A1F';
export const SHIELD_COLOR = '#5FF0B8';
const WHITE = '#F7F7F2';
const DARK = '#2A3150';

const STAR: [number, number][] = Array.from({ length: 10 }, (_, i) => {
  const r = i % 2 ? 0.46 : 1;
  return [Math.sin((i / 10) * TAU) * r, Math.cos((i / 10) * TAU) * r];
});
export const star = () => extruded('star', STAR, 0.3, 0.1);

function hull(): Group {
  const g = new Group();
  const lime = clay(LIME, { rough: 0.42 });
  const white = clay(WHITE, { rough: 0.4 });
  const dark = clay(DARK, { rough: 0.4 });
  part(sphere(0.5, 36), white, { at: [0, 0, 0], scale: [0.78, 0.56, 1.5] }, g);
  part(sphere(0.5, 32), lime, { at: [0, -0.02, -0.44], scale: [0.62, 0.47, 0.8] }, g);
  part(cylinder(0.07, 0.09, 0.42, 16), dark, { at: [0, 0.03, -0.82], turn: [Math.PI / 2, 0, 0] }, g);
  part(torus(0.085, 0.03), lime, { at: [0, 0.03, -1.02] }, g);
  for (const side of [-1, 1]) {
    part(
      roundedBox(0.86, 0.11, 0.56, 0.05),
      lime,
      { at: [side * 0.56, -0.03, 0.2], turn: [0, side * -0.42, side * -0.1] },
      g,
    );
    part(
      roundedBox(0.2, 0.15, 0.66, 0.06),
      white,
      { at: [side * 0.92, -0.06, 0.33], turn: [0, side * -0.12, 0] },
      g,
    );
    part(capsule(0.13, 0.36), white, { at: [side * 0.3, 0.02, 0.56], turn: [Math.PI / 2, 0, 0] }, g);
    part(
      cylinder(0.12, 0.15, 0.14, 20),
      dark,
      { at: [side * 0.3, 0.02, 0.84], turn: [-Math.PI / 2, 0, 0] },
      g,
    );
    part(
      roundedBox(0.07, 0.4, 0.34, 0.03),
      lime,
      { at: [side * 0.36, 0.27, 0.56], turn: [0.45, 0, side * -0.3] },
      g,
    );
    for (const k of [0, 1]) {
      part(
        cylinder(0.075, 0.075, 0.42, 14),
        dark,
        { at: [side * (0.52 + k * 0.2), 0.06 - k * 0.02, 0.04 + k * 0.1], turn: [Math.PI / 2, 0, 0] },
        g,
      );
    }
  }
  part(cylinder(0.4, 0.44, 0.1, 32), clay('#4C78EE', { rough: 0.5 }), { at: [0, 0.2, 0.03] }, g);
  return bake(g);
}

/** See-through ball with a bright edge. `wave` runs a ripple over it when it stops a shot. */
function bubble() {
  const strength = uniform(0);
  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    fog: false,
  });
  const edge = pow(float(1).sub(dot(normalView, positionViewDirection).abs()), 1.7);
  material.colorNode = tint(SHIELD_COLOR).mul(edge.mul(1.15).add(0.16)).mul(strength);
  return { mesh: part(sphere(1.16, 40), material, { shadow: false }), strength };
}

/** The player: a lime runabout with the dodo at the stick. Faces away from the camera. */
export class Ship extends Group {
  boost = 1;
  private readonly body = group([0, 0.5, 0], this);
  private readonly frame = group([0, 0, 0], this.body);
  private readonly pilot = new Dodo();
  private readonly seat = group([0, 0, 0], this.body);
  private readonly flames: Mesh[] = [];
  private readonly cells: Mesh[] = [];
  private readonly emitters: Mesh[] = [];
  private readonly stars: Mesh[] = [];
  private readonly shield = bubble();
  private readonly glow = {
    cell: clay(SPREAD_COLOR, { glow: SPREAD_COLOR, glowStrength: 1.1 }),
    ready: clay(SHIELD_COLOR, { glow: SHIELD_COLOR, glowStrength: 1.1 }),
    off: clay('#4A5273', { rough: 0.6 }),
  };
  private recoil = 0;
  private roll = 0;
  private gaze = 0.75;
  private ripple = 0;
  private ejected = 0;
  private raised = 0;

  constructor() {
    super();
    this.frame.add(hull());
    this.pilot.scale.setScalar(0.56);
    this.seat.add(this.pilot);
    const glass = ownClay('#9FD8FF', { rough: 0.05, opacity: 0.16 });
    part(sphere(0.41, 28), glass, { at: [0, 0.34, 0.02], scale: [1, 1.15, 1.05], shadow: false }, this.frame);
    const fire = clay('#FFD27A', { glow: '#FF9A3D', glowStrength: 1.8 });
    for (const side of [-1, 1]) {
      const flame = part(cone(0.1, 0.6, 14), fire, { turn: [Math.PI / 2, 0, 0], shadow: false }, this.frame);
      flame.position.set(side * 0.3, 0.02, 0.9);
      this.flames.push(flame);
      const emitter = part(sphere(0.1, 16), this.glow.ready, { at: [side * 0.96, 0.05, 0.02] }, this.frame);
      this.emitters.push(emitter);
    }
    for (const x of [0.52, -0.52, 0.72, -0.72]) {
      const k = Math.abs(x) > 0.6 ? 1 : 0;
      const at: [number, number, number] = [x, 0.08 - k * 0.02, -0.16 + k * 0.1];
      this.cells.push(part(sphere(0.095, 16), this.glow.cell, { at }, this.frame));
    }
    const gold = clay('#FFC53D', { rough: 0.3, metal: 0.4, glow: '#FFB020', glowStrength: 0.35 });
    for (let i = 0; i < 4; i++) {
      this.stars.push(part(star(), gold, { scale: 0.13, turn: [-0.6, 0, 0], shadow: false }, this.body));
    }
    this.body.add(this.shield.mesh);
  }

  fired(kick: number): void {
    this.recoil = kick;
  }

  absorbed(): void {
    this.ripple = 1;
  }

  /** The pilot leaves, the rest is debris. */
  wreck(): void {
    this.frame.visible = false;
    this.ejected = 0.0001;
  }

  reset(): void {
    this.frame.visible = true;
    this.ejected = this.raised = this.ripple = this.recoil = 0;
  }

  /** `speed` is sideways, -1 to 1. */
  render(state: State, speed: number, time: number, dt: number): void {
    const calm = reducedMotion();
    const alive = state.phase === 'play';
    this.recoil = approach(this.recoil, 0, 16, dt);
    this.roll = approach(this.roll, speed, 10, dt);
    this.scale.setScalar(this.boost);
    this.body.position.set(0, 0.5 + (calm ? 0 : Math.sin(time * 2.1) * 0.045), this.recoil * 0.2);
    this.body.rotation.set(this.recoil * -0.12, this.roll * -0.18, this.roll * -0.42);

    const blink = alive && state.ship.safe > 0 && !calm && Math.floor(state.ship.safe / 5) % 2 === 0;
    this.body.visible = !blink;

    if (Math.abs(speed) > 0.3) this.gaze = speed > 0 ? -0.75 : 0.75;
    this.flyPilot(alive, dt);

    const long = 0.75 + (state.combo - 1) * 0.16;
    this.flames.forEach((flame, i) => {
      const flicker = calm ? 1 : 1 + Math.sin(time * 41 + i * 2) * 0.12 + Math.sin(time * 67) * 0.08;
      flame.scale.set(1, long * flicker, 1);
      flame.position.z = 0.88 + 0.3 * long * flicker;
    });
    this.cells.forEach((cell, i) => {
      const charged = state.spreadEnergy >= (i + 1) * RULES.spreadCost;
      cell.material = charged ? this.glow.cell : this.glow.off;
      cell.scale.setScalar(approach(cell.scale.x, charged ? 1 : 0.72, 12, dt));
    });
    const ready = state.shieldEnergy >= RULES.shieldCost || state.shieldLeft > 0;
    for (const emitter of this.emitters) emitter.material = ready ? this.glow.ready : this.glow.off;
    const rank = alive ? Math.floor(state.combo + 0.001) - 1 : 0;
    this.stars.forEach((mark, i) => {
      const shown = i < rank;
      const size = approach(mark.scale.x, shown ? 0.14 : 0, 12, dt);
      mark.scale.setScalar(Math.max(0.0001, size));
      mark.visible = size > 0.01;
      mark.position.set((i - (rank - 1) / 2) * 0.36, 0.12, 1.42);
      mark.rotation.y = calm ? 0 : Math.sin(time * 2 + i) * 0.5;
    });
    this.drawShield(state, time, dt);
  }

  private flyPilot(alive: boolean, dt: number): void {
    const { pilot, seat } = this;
    seat.rotation.y = approach(seat.rotation.y, Math.PI / 2 + (alive ? this.gaze : 0), 6, dt);
    if (this.ejected > 0) {
      this.ejected += dt;
      const t = this.ejected;
      const far = 1 - Math.exp(-t * 1.4);
      seat.position.set(-far * 0.8, far * 2.6, far * 1.1);
      seat.scale.setScalar(1 + far * 0.7);
      if (!reducedMotion()) seat.rotation.z = Math.sin(t * 1.7) * 0.6;
      pilot.pose = 'hit';
    } else {
      seat.position.set(0, -0.12, 0.05);
      seat.scale.setScalar(1);
      seat.rotation.z = 0;
      pilot.pose = 'idle';
    }
    pilot.update(dt);
  }

  private drawShield(state: State, time: number, dt: number): void {
    const up = state.shieldLeft > 0 && state.phase === 'play';
    this.raised = clamp(this.raised + (up ? dt * 5 : -dt * 7), 0, 1);
    this.ripple = approach(this.ripple, 0, 6, dt);
    const { mesh, strength } = this.shield;
    mesh.visible = this.raised > 0;
    const ending = up && state.shieldLeft < 45 && !reducedMotion() && Math.sin(time * 38) > 0.1;
    strength.value = this.raised * (ending ? 0.35 : 1) + this.ripple * 1.6;
    mesh.scale.setScalar(lerp(0.4, 1, easeOutBack(this.raised)) + this.ripple * 0.1);
  }
}
