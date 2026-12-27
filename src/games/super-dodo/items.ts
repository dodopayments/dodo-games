import { Color, Group, InstancedMesh, Matrix4, Mesh, Vector3 } from 'three/webgpu';
import { drawnTexture, FONT, labelTexture } from '../../engine/labels.ts';
import { clay, INK, LIME, ownClay } from '../../engine/materials.ts';
import { approach, clamp, easeOutBack, lerp } from '../../engine/math.ts';
import { shield } from '../../engine/models/props.ts';
import {
  bake,
  cone,
  cylinder,
  extruded,
  group,
  part,
  roundedBox,
  sphere,
  torus,
} from '../../engine/models/shapes.ts';
import type { Laser, Point, Power } from './levels.ts';
import { board, type Sight } from './scenery.ts';
import { laserAt } from './sim.ts';

const MAX_COINS = 90;

/** Every coin of a level in two draw calls, one for the metal and one for the faces. */
export class Coins extends Group {
  private readonly parts: InstancedMesh[] = [];
  private readonly placed = new Matrix4();
  private readonly size = new Vector3();
  /** Seconds since each coin was picked up. */
  private gone: number[] = [];

  constructor() {
    super();
    const model = new Group();
    const gold = clay('#FFB92E', { rough: 0.26, metal: 0.5 });
    const upright: [number, number, number] = [Math.PI / 2, 0, 0];
    part(cylinder(0.3, 0.3, 0.1, 26), gold, { turn: upright }, model);
    const map = labelTexture('$', { color: '#8A5200', background: '#FFDB78', size: 190 });
    const face = clay('#FFFFFF', { rough: 0.35, metal: 0.15, map, glow: '#FFB92E', glowStrength: 0.12 });
    for (const side of [1, -1]) {
      const at: [number, number, number] = [0, 0, side * 0.047];
      const turn: [number, number, number] = [Math.PI / 2, (side * Math.PI) / 2, 0];
      part(cylinder(0.23, 0.23, 0.02, 24), [gold, face, face], { at, turn, shadow: false }, model);
    }
    for (const child of bake(model).children) {
      if (!(child instanceof Mesh)) continue;
      const mesh = new InstancedMesh(child.geometry, child.material, MAX_COINS);
      mesh.frustumCulled = false;
      mesh.castShadow = child.castShadow;
      this.parts.push(mesh);
      this.add(mesh);
    }
  }

  reset(): void {
    this.gone = [];
  }

  show(coins: readonly Point[], taken: boolean[], { x, half, time }: Sight, dt: number): void {
    let count = 0;
    for (const [i, [cx, cy]] of coins.entries()) {
      if (Math.abs(cx - x) > half + 3 || count >= MAX_COINS) continue;
      let size = 1;
      let lift = 0;
      if (taken[i]) {
        const since = (this.gone[i] ?? 0) + dt;
        this.gone[i] = since;
        if (since > 0.22) continue;
        size = 1 - since / 0.22;
        lift = since * 4;
      }
      this.placed.makeRotationY(time * 2.8 - cx * 0.35).scale(this.size.setScalar(size));
      this.placed.setPosition(cx, cy + lift + Math.sin(time * 3 + cx * 0.6) * 0.05, 0);
      for (const mesh of this.parts) mesh.setMatrixAt(count, this.placed);
      count++;
    }
    for (const mesh of this.parts) {
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}

const printed = () =>
  drawnTexture('super-receipt', 128, 224, (ctx, w, h) => {
    ctx.fillStyle = '#FFE08A';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#7A4B00';
    ctx.textAlign = 'center';
    ctx.font = `900 36px ${FONT}`;
    ctx.fillText('PAID', w / 2, 48);
    for (let y = 72; y < 160; y += 19) {
      ctx.fillRect(18, y, 46 + ((y * 7) % 20), 7);
      ctx.fillRect(w - 38, y, 20, 7);
    }
    ctx.font = `900 40px ${FONT}`;
    ctx.fillText('$$$', w / 2, 204);
  });

/** A strip of till paper in gold, with the torn edge at the bottom. */
export function receipt(): Group {
  const g = new Group();
  const gold = clay('#FFC53D', { rough: 0.25, metal: 0.55, glow: '#FFB020', glowStrength: 0.25 });
  const teeth: [number, number][] = [
    [0.3, 0.52],
    [0.3, -0.5],
  ];
  for (let i = 0; i < 6; i++) teeth.push([0.25 - i * 0.1, i % 2 ? -0.5 : -0.6]);
  teeth.push([-0.3, -0.5], [-0.3, 0.52]);
  part(extruded('super-receipt', teeth, 0.05, 0.02), gold, {}, g);
  const print = clay('#FFFFFF', { rough: 0.45, map: printed(), glow: '#FFB020', glowStrength: 0.16 });
  for (const side of [1, -1]) {
    part(roundedBox(0.54, 0.96, 0.02, 0.008, 1), print, { at: [0, 0, side * 0.045], shadow: false }, g);
  }
  part(cylinder(0.09, 0.09, 0.64, 16), gold, { at: [0, 0.56, 0], turn: [0, 0, Math.PI / 2] }, g);
  return bake(g);
}

const BOLT: [number, number][] = [
  [0.1, 0.5],
  [-0.32, -0.08],
  [-0.04, -0.08],
  [-0.12, -0.52],
  [0.32, 0.1],
  [0.04, 0.1],
];

/** A power-up afloat in a bubble. */
export function bubble(power: Power): Group {
  const g = new Group();
  const inner = group([0, 0, 0], g);
  if (power === 'shield') inner.add(bake(shield('#2F8DF5')));
  else
    part(
      extruded('super-bolt', BOLT, 0.16, 0.04),
      clay(LIME, { rough: 0.35, glow: LIME, glowStrength: 0.5 }),
      {},
      inner,
    );
  inner.scale.setScalar(0.92);
  g.add(film(0.82, power === 'shield' ? '#BFE2FF' : '#EAFFA8'));
  return g;
}

/** A thin see-through ball with a bright rim, for bubbles and for the shield around the dodo. */
export function film(radius: number, tint: string, opacity = 0.26): Group {
  const g = new Group();
  part(
    sphere(radius, 28),
    ownClay(tint, { rough: 0.08, opacity, glow: tint, glowStrength: 0.12 }),
    { shadow: false },
    g,
  );
  part(torus(radius, 0.025), clay('#FFFFFF', { glow: tint, glowStrength: 0.5 }), { shadow: false }, g);
  part(
    sphere(radius * 0.12, 12),
    clay('#FFFFFF', { glow: '#FFFFFF', glowStrength: 0.4 }),
    { at: [-radius * 0.48, radius * 0.56, radius * 0.6], shadow: false },
    g,
  );
  return g;
}

const screen = (on: boolean) =>
  drawnTexture(`super-atm-${on}`, 256, 176, (ctx, w, h) => {
    ctx.fillStyle = on ? '#16220A' : '#26303B';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = on ? LIME : '#7C8894';
    ctx.textAlign = 'center';
    ctx.font = `900 ${on ? 58 : 40}px ${FONT}`;
    ctx.fillText(on ? 'SAVED' : 'STANDBY', w / 2, 82, w - 30);
    ctx.fillRect(40, 108, (w - 80) * (on ? 1 : 0.3), 20);
  });

/** The checkpoint: a cash machine that wakes up when the dodo passes. Stands on y = 0 behind the lane. */
export class CashMachine extends Group {
  private readonly glass = ownClay('#FFFFFF', {
    rough: 0.3,
    map: screen(false),
    glow: LIME,
    glowStrength: 0,
  });
  private readonly lamp = ownClay('#5D6672', { rough: 0.3, glow: LIME, glowStrength: 0 });
  private readonly note: Mesh;
  private on = false;
  private lit = 0;

  constructor() {
    super();
    const body = new Group();
    const shell = clay('#F7F7F2', { rough: 0.45 });
    const ink = clay(INK, { rough: 0.5 });
    part(roundedBox(1.5, 2.3, 0.9, 0.14, 3), shell, { at: [0, 1.15, 0] }, body);
    part(roundedBox(1.52, 0.34, 0.92, 0.1, 2), ink, { at: [0, 0.17, 0] }, body);
    part(roundedBox(1.2, 0.92, 0.1, 0.05, 2), ink, { at: [0, 1.62, 0.43] }, body);
    part(roundedBox(1.2, 0.12, 0.42, 0.04, 2), shell, { at: [0, 0.98, 0.56], turn: [0.3, 0, 0] }, body);
    for (let i = 0; i < 6; i++) {
      part(
        roundedBox(0.1, 0.05, 0.07, 0.015, 1),
        ink,
        {
          at: [((i % 3) - 1) * 0.15 - 0.3, 1.05 - Math.floor(i / 3) * 0.045, 0.53 + Math.floor(i / 3) * 0.11],
          turn: [0.3, 0, 0],
          shadow: false,
        },
        body,
      );
    }
    part(roundedBox(0.72, 0.09, 0.08, 0.03, 1), ink, { at: [0.12, 0.7, 0.45] }, body);
    this.add(bake(body));
    part(roundedBox(1.04, 0.74, 0.03, 0.01, 1), this.glass, { at: [0, 1.62, 0.485], shadow: false }, this);
    const sign = board('CASH POINT', 1.5, 0.32, INK, LIME);
    sign.position.set(0, 2.62, 0.05);
    this.add(bake(sign));
    part(sphere(0.14, 18), this.lamp, { at: [0, 2.96, 0.05], shadow: false }, this);
    this.note = part(
      roundedBox(0.6, 0.34, 0.02, 0.008, 1),
      clay('#9BE37A', { rough: 0.7 }),
      { at: [0.12, 0.7, 0.4] },
      this,
    );
  }

  update(on: boolean, time: number, dt: number): void {
    if (on !== this.on) {
      this.on = on;
      this.glass.map = this.glass.emissiveMap = screen(on);
      this.glass.needsUpdate = true;
    }
    this.lit = approach(this.lit, on ? 1 : 0, 6, dt);
    this.glass.emissiveIntensity = this.lit * 0.9;
    this.lamp.emissiveIntensity = this.lit * (1.5 + Math.sin(time * 4) * 0.35);
    this.note.position.y = 0.7 - this.lit * 0.22;
    this.note.position.z = 0.4 + this.lit * 0.14;
  }
}

/** The end of a level: a night safe in the wall of the bank that swallows the payments. Its left edge is x = 0. */
export class DepositBox extends Group {
  readonly mouth = { x: 1.25, y: 1.5 };
  private readonly rig = group([1.25, 0, 0]);
  private readonly hatch = group([0, 1.02, 0.62]);
  private readonly inside = ownClay('#101708', { glow: LIME, glowStrength: 0 });
  private readonly arrow = ownClay(LIME, { glow: LIME, glowStrength: 0.6 });
  private readonly bag: Group;
  private open = 0;
  private gulp = 0;
  private full = false;

  constructor(bag: Group) {
    super();
    this.add(this.rig);
    const body = new Group();
    const steel = clay('#C9D1DC', { rough: 0.32, metal: 0.45 });
    const dark = clay('#2A303A', { rough: 0.45, metal: 0.2 });
    part(roundedBox(2.4, 0.3, 1.5, 0.08, 2), dark, { at: [0, 0.15, 0] }, body);
    for (const x of [-0.98, 0.98]) part(roundedBox(0.44, 2.3, 1.3, 0.1, 3), steel, { at: [x, 1.4, 0] }, body);
    part(roundedBox(2.4, 0.62, 1.3, 0.12, 3), steel, { at: [0, 2.32, 0] }, body);
    part(roundedBox(2.4, 0.72, 1.3, 0.1, 3), steel, { at: [0, 0.62, 0] }, body);
    part(roundedBox(1.7, 1.3, 0.2, 0.05, 1), dark, { at: [0, 1.5, -0.5] }, body);
    for (const x of [-1, 1]) {
      for (const y of [0.55, 1, 1.5, 2, 2.42])
        part(sphere(0.055, 10), dark, { at: [x, y, 0.65], shadow: false }, body);
    }
    this.rig.add(bake(body));
    part(roundedBox(1.5, 1.05, 0.06, 0.02, 1), this.inside, { at: [0, 1.5, -0.36], shadow: false }, this.rig);
    const door = new Group();
    part(roundedBox(1.52, 1.02, 0.14, 0.06, 2), clay(LIME, { rough: 0.4 }), { at: [0, 0.5, 0] }, door);
    part(roundedBox(0.7, 0.12, 0.16, 0.05, 2), dark, { at: [0, 0.76, 0.12] }, door);
    this.hatch.add(bake(door));
    this.rig.add(this.hatch);
    const sign = board('DEPOSIT', 1.9, 0.42, LIME, INK);
    sign.position.set(0, 2.94, 0.3);
    this.rig.add(bake(sign));
    const pointer = part(
      cone(0.3, 0.42, 4),
      this.arrow,
      { at: [0, 3.75, 0.2], turn: [Math.PI, Math.PI / 4, 0], shadow: false },
      this.rig,
    );
    pointer.scale.z = 0.6;
    this.bag = bag;
    this.bag.visible = false;
    this.bag.scale.setScalar(0.9);
    this.add(this.bag);
  }

  /** `since` counts the seconds from when the dodo arrived, below zero before. `from` is where the bag flies from. */
  update(since: number, from: { x: number; y: number }, time: number, dt: number): void {
    const arrived = since >= 0;
    this.open = approach(this.open, arrived && since < 1.02 ? 1 : 0, arrived && since > 1 ? 22 : 11, dt);
    this.hatch.rotation.x = this.open * 1.75;
    const flight = clamp((since - 0.3) / 0.62, 0, 1);
    this.bag.visible = arrived && since > 0.3 && flight < 1;
    if (this.bag.visible) {
      const { x, y } = this.mouth;
      const arch = 6 * flight * (1 - flight);
      this.bag.position.set(
        lerp(from.x, x, flight),
        lerp(from.y, y, flight) + arch - 0.4,
        0.7 - flight * 0.95,
      );
      this.bag.rotation.z = -flight * 5;
    }
    if (arrived && since > 1.02 && !this.full) this.gulp = 1;
    this.full = arrived && since > 1.02;
    this.gulp = approach(this.gulp, 0, 5, dt);
    const squash = this.gulp * Math.cos(this.gulp * 14) * 0.16;
    this.rig.scale.set(1 + squash, 1 - squash, 1 + squash * 0.5);
    this.inside.emissiveIntensity = 0.25 + this.open * 1.3;
    this.arrow.emissiveIntensity = arrived ? 1.6 : 0.6 + Math.sin(time * 5) * 0.3;
    const pointer = this.rig.children.at(-1);
    if (pointer) pointer.position.y = 3.75 + (arrived ? 0 : Math.abs(Math.sin(time * 3)) * 0.22);
  }
}

const HOT = new Color('#FF2E45');
const WARM = new Color('#FF9A3D');

/** A laser gate: two lenses and the beam between them. The lenses glow brighter just before the beam is back. */
export class LaserGate extends Group {
  private readonly beam: Mesh;
  private readonly lens = ownClay('#40121A', { glow: HOT, glowStrength: 0 });
  private readonly laser: Laser;

  constructor(laser: Laser) {
    super();
    this.laser = laser;
    const { h } = laser;
    this.position.set(laser.x, laser.y, 0);
    const base = new Group();
    const steel = clay('#39424F', { rough: 0.4, metal: 0.4 });
    for (const [y, up] of [
      [0.05, 1],
      [h - 0.05, -1],
    ] as const) {
      part(cylinder(0.3, 0.42, 0.16, 20), steel, { at: [0, y, 0], turn: [up > 0 ? 0 : Math.PI, 0, 0] }, base);
      part(sphere(0.15, 16), this.lens, { at: [0, y + up * 0.08, 0], shadow: false }, this);
    }
    this.add(bake(base));
    const light = clay('#FFE3E6', { glow: HOT, glowStrength: 2.4 });
    this.beam = part(cylinder(0.055, 0.055, 1, 12), light, { at: [0, h / 2, 0], shadow: false }, this);
    const halo = ownClay(HOT, { opacity: 0.28, glow: HOT, glowStrength: 0.9 });
    part(cylinder(0.17, 0.17, 1, 14), halo, { shadow: false }, this.beam);
  }

  update(tick: number, time: number): void {
    const { on, left } = laserAt(this.laser, tick);
    this.beam.visible = on;
    const width = on ? 1 + Math.sin(time * 40) * 0.12 : 1;
    this.beam.scale.set(width, this.laser.h - 0.1, width);
    const soon = on ? 1 : clamp(1 - left / 0.55, 0, 1);
    this.lens.emissive.lerpColors(WARM, HOT, on ? 1 : 0);
    this.lens.emissiveIntensity = on ? 2 : soon * (0.6 + 0.6 * Math.sin(time * 36));
  }
}

/** Scale of something that has just been picked up: a last swell, then gone. */
export const pop = (since: number) =>
  since > 0.25 ? 0 : (1 - since / 0.25) * easeOutBack(clamp(since * 8 + 0.4, 0, 1));
