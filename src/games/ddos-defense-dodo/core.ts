import {
  ExtrudeGeometry,
  Group,
  type Material,
  type Mesh,
  PlaneGeometry,
  Shape,
  type Vector3,
} from 'three/webgpu';
import { drawnTexture } from '../../engine/labels.ts';
import { clay, LIME, ownClay } from '../../engine/materials.ts';
import { approach, clamp, TAU } from '../../engine/math.ts';
import { Dodo } from '../../engine/models/dodo.ts';
import { bake, cylinder, extruded, group, part, roundedBox, torus } from '../../engine/models/shapes.ts';
import { reducedMotion } from '../../engine/motion.ts';
import { damageStage, type State, shieldMax } from './sim.ts';

type Mood = 'happy' | 'calm' | 'worried' | 'critical' | 'hurt' | 'cheer' | 'blink';

const MOODS: Mood[] = ['happy', 'calm', 'worried', 'critical'];
const FACE_W = 640;
const FACE_H = 352;

/** The core's screen. Cracks spread over it as damage builds up. */
function faceTexture(mood: Mood, cracks: number) {
  return drawnTexture(`core-${mood}-${cracks}`, FACE_W, FACE_H, (ctx, w, h) => {
    ctx.fillStyle = mood === 'hurt' ? '#4A0F1B' : '#131A28';
    ctx.fillRect(0, 0, w, h);
    const ink = mood === 'hurt' || mood === 'critical' ? '#FF5B69' : mood === 'worried' ? '#FFC043' : LIME;
    ctx.strokeStyle = ctx.fillStyle = ink;
    ctx.lineWidth = 26;
    ctx.lineCap = ctx.lineJoin = 'round';
    const line = (...points: [number, number][]) => {
      ctx.beginPath();
      for (const [x, y] of points) ctx.lineTo(x, y);
      ctx.stroke();
    };
    const arc = (x: number, y: number, r: number, from: number, to: number) => {
      ctx.beginPath();
      ctx.arc(x, y, r, from, to);
      ctx.stroke();
    };
    const eyes = h * 0.42;
    for (const side of [-1, 1]) {
      const x = w / 2 + side * w * 0.21;
      if (mood === 'hurt') {
        line([x - 34, eyes - 34], [x + 34, eyes + 34]);
        line([x + 34, eyes - 34], [x - 34, eyes + 34]);
      } else if (mood === 'cheer') {
        arc(x, eyes + 18, 40, Math.PI * 1.1, Math.PI * 1.9);
      } else if (mood === 'blink') {
        line([x - 34, eyes + 6], [x + 34, eyes + 6]);
      } else {
        const tall = mood === 'critical' ? 62 : 104;
        ctx.beginPath();
        ctx.roundRect(x - 33, eyes - tall / 2, 66, tall, 30);
        ctx.fill();
        if (mood === 'worried' || mood === 'critical') {
          line([x - side * 42, eyes - 92], [x + side * 44, eyes - 68]);
        }
      }
    }
    const mouth = h * 0.76;
    if (mood === 'happy' || mood === 'blink') arc(w / 2, mouth - 44, 62, Math.PI * 0.2, Math.PI * 0.8);
    else if (mood === 'cheer') {
      ctx.beginPath();
      ctx.arc(w / 2, mouth - 28, 56, 0, Math.PI);
      ctx.fill();
    } else if (mood === 'calm') line([w / 2 - 42, mouth], [w / 2 + 42, mouth]);
    else if (mood === 'worried') arc(w / 2, mouth + 48, 54, Math.PI * 1.25, Math.PI * 1.75);
    else
      line(
        [w / 2 - 84, mouth + 14],
        [w / 2 - 42, mouth - 14],
        [w / 2, mouth + 14],
        [w / 2 + 42, mouth - 14],
        [w / 2 + 84, mouth + 14],
      );

    ctx.strokeStyle = '#DCE8F5';
    ctx.lineWidth = 6;
    const splits: [number, number][][] = [
      [
        [0, 60],
        [70, 96],
        [104, 60],
        [168, 112],
        [196, 176],
      ],
      [
        [w, 250],
        [w - 84, 214],
        [w - 120, 262],
        [w - 206, 226],
        [w - 236, 150],
        [w - 190, 96],
      ],
      [
        [210, h],
        [250, 262],
        [216, 214],
        [300, 150],
        [356, 120],
        [372, 0],
      ],
    ];
    for (const points of splits.slice(0, cracks)) {
      line(...points);
      const [x, y] = points[2] ?? [0, 0];
      line([x, y], [x + 46, y - 38]);
    }
  });
}

const navy = clay('#2A3653', { rough: 0.42 });
const white = clay('#F6F9FC', { rough: 0.45 });
const slate = clay('#151C2B', { rough: 0.55 });
const lime = clay(LIME, { rough: 0.45 });
const alarm = clay('#FF4757', { rough: 0.5, glow: '#FF4757', glowStrength: 0.8 });
const LAMPS = {
  on: clay(LIME, { glow: LIME, glowStrength: 1.1 }),
  low: clay('#FF8A3D', { glow: '#FF8A3D', glowStrength: 1.2 }),
  off: clay('#4A1B24', { rough: 0.9 }),
};

const TOP = 1.8;
const TOP_Z = -0.18;
const SHIELD_R = 1.78;
const SHIELD_H = 0.78;
/** Distance from the middle at which bots run into the cabinet, and into the shield. */
const CABINET_FRONT = 1.3;
const SHIELD_FRONT = SHIELD_R + 0.1;

/** An upright piece of a ring, `share` of the full circle long and centred on +z. */
function arcPanel(radius: number, thick: number, tall: number, share: number) {
  const half = share * Math.PI;
  const shape = new Shape();
  shape.absarc(0, 0, radius, -Math.PI / 2 - half, -Math.PI / 2 + half, false);
  shape.absarc(0, 0, radius - thick, -Math.PI / 2 + half, -Math.PI / 2 - half, true);
  shape.closePath();
  const geometry = new ExtrudeGeometry(shape, { depth: tall, bevelEnabled: false, curveSegments: 14 });
  return geometry.rotateX(-Math.PI / 2);
}

interface Slot {
  panel: Group;
  angle: number;
  up: boolean;
  /** 0 sunk, 1 standing. */
  rise: number;
}

/** The server core with its operator, turret and CDN shield. */
export class Core extends Group {
  /** Distance from the middle at which bots run into something right now. */
  front = CABINET_FRONT;
  private readonly cabinet = group();
  private readonly shellMesh: Mesh;
  private readonly face: Mesh;
  private readonly lamps: Mesh[] = [];
  private readonly wounds: Group[] = [];
  private readonly gunner = group([0, TOP, TOP_Z]);
  private readonly dodo = new Dodo();
  private readonly gun = group([0, 0.32, 0.56]);
  private readonly barrels: Mesh[] = [];
  private readonly ring: Mesh;
  private readonly screens = new Map<string, Material>();
  private readonly shield = new Group();
  private slots: Slot[] = [];
  private readonly glass = ownClay('#4FA6FF', {
    rough: 0.12,
    opacity: 0.66,
    glow: '#4DA3FF',
    glowStrength: 0.22,
  });
  private time = 0;
  private yaw = 0;
  private aim = 0;
  private attention = 0;
  private hurtFor = 0;
  private cheerFor = 0;
  private recoil = 0;
  private readonly shove = { x: 0, z: 0 };

  constructor() {
    super();
    const base = new Group();
    part(cylinder(1.24, 1.34, 0.14, 6), clay('#8297B2', { rough: 0.6 }), { at: [0, 0.07, 0] }, base);
    part(cylinder(1.14, 1.18, 0.1, 6), slate, { at: [0, 0.16, 0] }, base);
    const machine = group([0, 0, 0], this);
    machine.scale.setScalar(1.16);
    machine.add(bake(base), this.cabinet);

    const profile: [number, number][] = [
      [-0.72, 0.22],
      [0.84, 0.22],
      [0.84, 0.62],
      [0.36, 1.72],
      [-0.72, 1.72],
    ];
    this.shellMesh = part(
      extruded('core', profile, 1.76, 0.07),
      navy,
      { turn: [0, -Math.PI / 2, 0] },
      this.cabinet,
    );
    const trim = new Group();
    for (const x of [-0.97, 0.97]) {
      for (let i = 0; i < 4; i++) {
        part(roundedBox(0.05, 0.08, 0.8, 0.02, 1), slate, { at: [x, 0.5 + i * 0.25, -0.2] }, trim);
      }
    }
    const slant = group([0, 1.17, 0.655], trim);
    slant.rotation.x = -Math.atan2(0.48, 1.1);
    part(roundedBox(1.66, 1, 0.09, 0.09, 4), white, {}, slant);
    this.cabinet.add(bake(trim));
    const screen = group([0, 1.17, 0.655], this.cabinet);
    screen.rotation.x = slant.rotation.x;
    this.face = part(
      new PlaneGeometry(1.5, 0.84),
      this.screen('happy', 0),
      { at: [0, 0, 0.05], shadow: false },
      screen,
    );
    for (let i = 0; i < 4; i++) {
      this.lamps.push(
        part(
          roundedBox(0.34, 0.15, 0.06, 0.025, 2),
          LAMPS.on,
          { at: [(i - 1.5) * 0.42, 0.43, 0.92], shadow: false },
          this.cabinet,
        ),
      );
    }
    this.addWounds();

    this.cabinet.add(this.gunner);
    this.dodo.scale.setScalar(0.72);
    this.dodo.rotation.y = -Math.PI / 2;
    this.gunner.add(this.dodo);
    const headset = group([0.2, 1.3, 0], this.dodo);
    part(torus(0.35, 0.035, Math.PI), slate, { at: [0, 0, 0], turn: [0, Math.PI / 2, 0] }, headset);
    for (const z of [-0.35, 0.35])
      part(cylinder(0.11, 0.11, 0.08, 16), white, { at: [0, -0.02, z], turn: [Math.PI / 2, 0, 0] }, headset);

    this.gunner.add(this.gun);
    part(roundedBox(0.56, 0.3, 0.36, 0.09), white, {}, this.gun);
    part(cylinder(0.07, 0.09, 0.3, 12), slate, { at: [0, -0.18, 0] }, this.gun);
    for (const [x, y] of [
      [0, 0],
      [-0.15, 0],
      [0.15, 0],
      [-0.08, 0.13],
      [0.08, 0.13],
    ] as const) {
      const barrel = part(
        cylinder(0.05, 0.06, 0.4, 12),
        slate,
        { at: [x, y, 0.3], turn: [Math.PI / 2, 0, 0] },
        this.gun,
      );
      part(cylinder(0.068, 0.068, 0.09, 12), lime, { at: [0, 0.17, 0] }, barrel);
      this.barrels.push(barrel);
    }
    this.ring = part(cylinder(0.62, 0.66, 0.07, 28), slate, { at: [0, TOP, TOP_Z] }, this.cabinet);
    this.add(this.shield);
  }

  private addWounds(): void {
    const soot = clay('#0E1119', { rough: 1 });
    const ember = clay('#FF8A3D', { glow: '#FF6A2B', glowStrength: 1.3 });
    const burn = (x: number, z: number, into: Group) => {
      for (const [dx, dz, size] of [
        [0, 0, 0.13],
        [0.13, 0.07, 0.08],
        [-0.09, 0.12, 0.07],
        [0.05, -0.13, 0.06],
      ] as const) {
        part(
          cylinder(size, size, 0.012, 9),
          soot,
          { at: [x + dx, 1.795, z + dz], scale: [1.3, 1, 1], shadow: false },
          into,
        );
      }
    };
    const gash = (x: number, y: number, z: number, turn: number, into: Group) => {
      const g = group([x, y, z], into);
      g.rotation.z = turn;
      part(roundedBox(0.12, 0.62, 0.34, 0.04, 2), soot, {}, g);
      part(roundedBox(0.13, 0.4, 0.12, 0.03, 2), ember, { shadow: false }, g);
    };
    const [light, heavy, dire] = [new Group(), new Group(), new Group()];
    burn(0.72, 0.12, light);
    gash(0.93, 1.3, 0.12, 0.16, light);
    burn(-0.7, -0.5, heavy);
    gash(-0.93, 1.1, 0.1, -0.24, heavy);
    part(roundedBox(0.06, 0.7, 0.8, 0.03), navy, { at: [-1.14, 0.62, -0.32], turn: [0, 0, -0.5] }, heavy);
    burn(-0.62, 0.18, dire);
    burn(0.66, -0.55, dire);
    gash(0.5, 0.5, 0.9, 1.1, dire);
    for (const wound of [light, heavy, dire]) {
      const baked = bake(wound);
      baked.visible = false;
      this.cabinet.add(baked);
      this.wounds.push(baked);
    }
  }

  private screen(mood: Mood, cracks: number): Material {
    const key = `${mood}${cracks}`;
    let material = this.screens.get(key);
    if (!material) {
      material = clay('#FFFFFF', { rough: 0.3, map: faceTexture(mood, cracks) });
      this.screens.set(key, material);
    }
    return material;
  }

  /** Knocked back by a bot that got through, from the direction it came. */
  hit(x: number, z: number): void {
    const length = Math.hypot(x, z) || 1;
    this.shove.x = -x / length;
    this.shove.z = -z / length;
    this.hurtFor = 0.55;
    this.dodo.bounce(1.4);
  }

  /** Drops the standing panel nearest to where the bot hit. Returns its angle. */
  absorb(x: number, z: number): number {
    const angle = Math.atan2(x, z);
    const gap = (slot: Slot) =>
      Math.abs(Math.atan2(Math.sin(slot.angle - angle), Math.cos(slot.angle - angle)));
    const standing = this.slots.filter((slot) => slot.up).sort((a, b) => gap(a) - gap(b))[0];
    if (!standing) return angle;
    standing.up = false;
    return standing.angle;
  }

  /** Turns the operator, and the turret if there is one, towards a spot on the plate. */
  lookAtSpot(x: number, z: number, seconds = 1.1): void {
    this.aim = Math.atan2(x, z - TOP_Z);
    this.attention = seconds;
  }

  fire(x: number, z: number): void {
    this.lookAtSpot(x, z);
    this.recoil = 1;
  }

  cheer(seconds: number): void {
    this.cheerFor = seconds;
  }

  muzzle(out: Vector3): Vector3 {
    return this.gun.getWorldPosition(out);
  }

  /** Lays out one slot per charge the shield can hold. */
  private buildShield(count: number): void {
    this.shield.clear();
    this.slots = [];
    if (count === 0) return;
    const share = 1 / count - 0.012;
    const pane = arcPanel(SHIELD_R, 0.09, SHIELD_H, share);
    const cap = arcPanel(SHIELD_R + 0.03, 0.15, 0.06, share);
    const foot = arcPanel(SHIELD_R + 0.07, 0.23, 0.07, share);
    const socket = clay('#6C83A1', { rough: 0.5 });
    const bright = clay('#D8ECFF', { rough: 0.3 });
    for (let i = 0; i < count; i++) {
      const angle = ((i + 0.5) / count) * TAU;
      const slot = group([0, 0, 0], this.shield);
      slot.rotation.y = angle;
      part(foot, socket, { shadow: false }, slot);
      const panel = group([0, 0, 0], slot);
      part(pane, this.glass, { shadow: false }, panel);
      part(cap, bright, { at: [0, SHIELD_H, 0], shadow: false }, panel);
      this.slots.push({ panel, angle, up: false, rise: 0 });
    }
  }

  private updateShield({ levels, shield }: State, dt: number): void {
    const count = shieldMax(levels.shield);
    if (count !== this.slots.length) this.buildShield(count);
    this.front = approach(this.front, shield > 0 ? SHIELD_FRONT : CABINET_FRONT, 9, dt);
    let standing = this.slots.filter((slot) => slot.up).length;
    for (const slot of this.slots) {
      if (standing < shield && !slot.up) {
        slot.up = true;
        standing++;
      } else if (standing > shield && slot.up) {
        slot.up = false;
        standing--;
      }
      slot.rise = approach(slot.rise, slot.up ? 1 : 0, slot.up ? 9 : 26, dt);
      slot.panel.visible = slot.rise > 0.03;
      slot.panel.scale.y = Math.max(0.02, slot.rise);
    }
  }

  update(state: State, dt: number): void {
    this.time += dt;
    this.hurtFor = Math.max(0, this.hurtFor - dt);
    this.cheerFor = Math.max(0, this.cheerFor - dt);
    this.attention = Math.max(0, this.attention - dt);
    this.recoil = Math.max(0, this.recoil - dt * 6);
    const down = state.phase === 'down';
    const stage = damageStage(state.health);
    const { cabinet, dodo, gunner } = this;

    const blinking = this.time % 3.6 < 0.12;
    const mood: Mood =
      down || this.hurtFor > 0
        ? 'hurt'
        : this.cheerFor > 0
          ? 'cheer'
          : blinking && stage < 2
            ? 'blink'
            : (MOODS[stage] ?? 'calm');
    this.face.material = this.screen(mood, down ? 3 : stage);
    this.shellMesh.material = this.hurtFor > 0.45 ? alarm : navy;
    const low = state.health <= 30;
    this.lamps.forEach((lamp, i) => {
      const dead = i >= 4 - stage || down;
      lamp.material = dead ? LAMPS.off : low ? LAMPS.low : LAMPS.on;
    });
    this.wounds.forEach((wound, i) => {
      wound.visible = stage > i;
    });

    // Knocked away from the hit, then springs back. A dying core also leans.
    const knock = (this.hurtFor / 0.55) ** 2;
    const wobble = reducedMotion() ? 0 : Math.sin(this.time * 42) * knock * 0.05;
    cabinet.position.set(this.shove.x * knock * 0.24 + wobble, 0, this.shove.z * knock * 0.24);
    const lean = down ? 0.24 : stage === 3 ? 0.09 : stage === 2 ? 0.035 : 0;
    cabinet.rotation.z = approach(cabinet.rotation.z, -lean, 6, dt) + wobble * 0.2;
    cabinet.position.y = approach(cabinet.position.y, down ? -0.12 : 0, 6, dt);
    const breath = reducedMotion() || down ? 0 : Math.sin(this.time * 2.2) * 0.008;
    cabinet.scale.set(1 - breath + knock * 0.08, 1 + breath * 2 - knock * 0.14, 1 - breath + knock * 0.08);

    const level = state.levels.firewall;
    this.gun.visible = level > 0;
    this.ring.visible = level > 0;
    this.barrels.forEach((barrel, i) => {
      barrel.visible = i < level;
      barrel.position.z = 0.3 - this.recoil * 0.14;
    });
    const goal = this.attention > 0 ? this.aim : 0;
    const turn = Math.atan2(Math.sin(goal - this.yaw), Math.cos(goal - this.yaw));
    this.yaw += clamp(turn, -14 * dt, 14 * dt);
    gunner.rotation.y = this.yaw;
    dodo.pose = down || this.hurtFor > 0.15 ? 'hit' : this.cheerFor > 0 ? 'cheer' : 'idle';
    dodo.pace = dodo.pose === 'cheer' ? 2.4 : 1.2;
    dodo.position.z = level > 0 ? -0.14 : 0;
    dodo.update(dt);
    this.updateShield(state, dt);
  }

  /** Forgets the last run's reactions. */
  reset(): void {
    this.hurtFor = this.cheerFor = this.attention = this.recoil = this.yaw = 0;
    for (const slot of this.slots) slot.up = false;
  }
}
