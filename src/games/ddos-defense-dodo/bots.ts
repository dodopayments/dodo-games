import { Group, InstancedMesh, type Material, Matrix4, Mesh, type Object3D } from 'three/webgpu';
import { labelTexture } from '../../engine/labels.ts';
import { clay } from '../../engine/materials.ts';
import { TAU } from '../../engine/math.ts';
import { bot as botHead } from '../../engine/models/props.ts';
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
} from '../../engine/models/shapes.ts';
import { BOTS, type BotKind, contactAt, UNIT } from './sim.ts';

export const BOT_COLORS: Record<BotKind, string> = {
  basic: '#FF4757',
  fast: '#FF9A1F',
  tank: '#8B45FF',
  swarm: '#F2559B',
  boss: '#E0163C',
};

const dark = clay('#20232E', { rough: 0.45 });
const eye = clay('#FFFFFF', { glow: '#FFF3B0', glowStrength: 1.5 });
const pip = clay('#FFFFFF', { glow: '#FFFFFF', glowStrength: 0.9 });
const flashWhite = clay('#FFFFFF', { glow: '#FFFFFF', glowStrength: 0.7 });

interface Parts {
  /** Rocks and squashes with the gait. */
  body: Group;
  /** Two sets of legs that step in turn. */
  feet?: [Group, Group];
  /** Turns about its own x axis at the speed of travel. */
  rollers?: Group[];
  /** Armour. As many plates are left as the bot has hits. */
  plates?: Group[];
  /** Sign that keeps facing the player whichever way the bot walks. */
  sign?: Group;
  /** Where each hit-point light sits. */
  lights?: [number, number, number][];
  /** World size of one model unit. */
  scale: number;
}

function legs(places: [number, number][], build: (x: number, z: number) => Object3D): Group {
  const set = new Group();
  for (const [x, z] of places) set.add(build(x, z));
  return bake(set);
}

/** Script-kiddie bot: a boxy head on four stubby legs. It waddles. */
function basic(): Parts {
  const body = new Group();
  const head = botHead(BOT_COLORS.basic);
  head.position.y = 0.66;
  body.add(head);
  const leg = (x: number, z: number) => {
    const g = group([x, 0, z]);
    part(roundedBox(0.15, 0.34, 0.17, 0.05), dark, { at: [0, 0.2, 0] }, g);
    part(roundedBox(0.24, 0.11, 0.3, 0.045), dark, { at: [0, 0.055, 0.04] }, g);
    return g;
  };
  return {
    body: bake(body),
    feet: [
      legs(
        [
          [-0.27, 0.22],
          [0.27, -0.22],
        ],
        leg,
      ),
      legs(
        [
          [0.27, 0.22],
          [-0.27, -0.22],
        ],
        leg,
      ),
    ],
    scale: 1.5,
  };
}

/** Flooder: a low wedge on wheels with its tail in the air. */
function fast(): Parts {
  const body = new Group();
  const paint = clay(BOT_COLORS.fast, { rough: 0.35 });
  const wedge: [number, number][] = [
    [-0.5, 0.16],
    [0.72, 0.16],
    [0.76, 0.24],
    [0.1, 0.56],
    [-0.52, 0.66],
  ];
  part(extruded('flooder', wedge, 0.46, 0.05), paint, { turn: [0, -Math.PI / 2, 0] }, body);
  part(roundedBox(0.44, 0.05, 0.34, 0.02), dark, { at: [0, 0.44, 0.38], turn: [0.46, 0, 0] }, body);
  for (const x of [-0.11, 0.11]) {
    part(
      roundedBox(0.12, 0.05, 0.2, 0.02),
      eye,
      { at: [x, 0.465, 0.38], turn: [0.46, 0, 0], shadow: false },
      body,
    );
    part(cylinder(0.075, 0.09, 0.24, 14), dark, { at: [x, 0.42, -0.6], turn: [Math.PI / 2, 0, 0] }, body);
  }
  part(roundedBox(0.86, 0.05, 0.22, 0.02), paint, { at: [0, 0.94, -0.46], turn: [-0.2, 0, 0] }, body);
  for (const x of [-0.2, 0.2]) part(roundedBox(0.05, 0.3, 0.12, 0.02), dark, { at: [x, 0.78, -0.44] }, body);

  const axle = (radius: number, x: number, at: [number, number, number]) => {
    const g = new Group();
    for (const side of [-1, 1]) {
      part(cylinder(radius, radius, 0.17, 22), dark, { at: [side * x, 0, 0], turn: [0, 0, Math.PI / 2] }, g);
      part(
        roundedBox(0.04, radius * 1.25, radius * 0.36, 0.015),
        paint,
        { at: [side * (x + 0.08), 0, 0] },
        g,
      );
    }
    const turning = bake(g);
    turning.position.set(...at);
    return turning;
  };
  return {
    body: bake(body),
    rollers: [axle(0.29, 0.4, [0, 0.29, -0.3]), axle(0.18, 0.35, [0, 0.18, 0.42])],
    scale: 1.36,
  };
}

/** Botnet node: a stomping dome that sheds one armour plate per hit. */
function tank(): Parts {
  const violet = clay(BOT_COLORS.tank, { rough: 0.4 });
  const plateColor = clay('#C7A6FF', { rough: 0.3, metal: 0.25 });
  const body = new Group();
  part(cylinder(0.6, 0.5, 0.26, 24), dark, { at: [0, 0.44, 0] }, body);
  part(sphere(0.6, 26), violet, { at: [0, 0.62, 0], scale: [1, 0.86, 1] }, body);
  part(roundedBox(0.62, 0.2, 0.2, 0.08), dark, { at: [0, 0.66, 0.5] }, body);
  part(roundedBox(0.44, 0.09, 0.05, 0.02), eye, { at: [0, 0.67, 0.61], shadow: false }, body);
  part(cylinder(0.34, 0.4, 0.14, 6), dark, { at: [0, 1.12, 0] }, body);

  const plates = [0.95, -0.95, Math.PI].map((angle) => {
    const g = new Group();
    const turned = group([0, 0, 0], g);
    turned.rotation.y = angle;
    part(roundedBox(0.74, 0.66, 0.15, 0.07), plateColor, { at: [0, 0.68, 0.66], turn: [-0.3, 0, 0] }, turned);
    part(roundedBox(0.4, 0.1, 0.05, 0.02), violet, { at: [0, 0.74, 0.735], turn: [-0.3, 0, 0] }, turned);
    return bake(g);
  });
  const leg = (x: number, z: number) => {
    const g = group([x, 0, z]);
    part(cylinder(0.13, 0.15, 0.36, 14), dark, { at: [0, 0.26, 0] }, g);
    part(cylinder(0.17, 0.23, 0.14, 14), violet, { at: [0, 0.07, 0] }, g);
    return g;
  };
  return {
    body: bake(body),
    feet: [
      legs(
        [
          [-0.42, 0.34],
          [0.42, -0.34],
        ],
        leg,
      ),
      legs(
        [
          [0.42, 0.34],
          [-0.42, -0.34],
        ],
        leg,
      ),
    ],
    plates,
    lights: [-1, 0, 1].map((i) => [i * 0.2, 1.24, 0.1]),
    scale: 1.42,
  };
}

/** Micro bot: a spiked ball that bounces along. */
function swarmBall(): Group {
  const g = new Group();
  const skin = clay(BOT_COLORS.swarm, { rough: 0.4 });
  const spike = clay('#8E1C57', { rough: 0.5 });
  part(sphere(0.34, 20), skin, {}, g);
  for (let i = 0; i < 12; i++) {
    const y = 1 - ((i + 0.5) / 12) * 2;
    const flat = Math.sqrt(1 - y * y);
    const turn = i * 2.4;
    const thorn = part(cone(0.08, 0.24, 8), spike, {}, g);
    thorn.position.set(Math.cos(turn) * flat, y, Math.sin(turn) * flat);
    thorn.quaternion.setFromUnitVectors(thorn.up, thorn.position);
    thorn.position.multiplyScalar(0.42);
  }
  return bake(g);
}

function swarm(): Parts {
  const ball = swarmBall();
  ball.position.y = 0.4;
  return { body: new Group(), rollers: [ball], scale: 1.36 };
}

/** BOTNET-infinity: a walking server drum with its brood riding on top and one light per hit left. */
function boss(): Parts {
  const crimson = clay(BOT_COLORS.boss, { rough: 0.38 });
  const deep = clay('#8C0E2B', { rough: 0.45 });
  const body = new Group();
  part(cylinder(0.98, 1.08, 0.62, 6), crimson, { at: [0, 0.98, 0], turn: [0, Math.PI / 6, 0] }, body);
  part(cylinder(1.1, 0.8, 0.3, 6), dark, { at: [0, 0.56, 0], turn: [0, Math.PI / 6, 0] }, body);
  part(cylinder(0.88, 0.98, 0.12, 6), dark, { at: [0, 1.34, 0], turn: [0, Math.PI / 6, 0] }, body);
  part(roundedBox(1.02, 0.34, 0.14, 0.07), dark, { at: [0, 1, 0.94], turn: [-0.08, 0, 0] }, body);
  for (const x of [-0.3, 0, 0.3]) {
    part(
      roundedBox(0.19, x === 0 ? 0.22 : 0.15, 0.06, 0.03),
      eye,
      { at: [x, 1, 1.02], turn: [-0.08, 0, x * -0.5], shadow: false },
      body,
    );
  }
  for (const side of [-1, 1]) {
    part(cone(0.13, 0.5, 10), deep, { at: [side * 0.78, 1.55, 0.42], turn: [0.3, 0, -side * 0.5] }, body);
  }
  const sign = clay('#FFFFFF', {
    map: labelTexture('\u221E', { color: '#FFFFFF', background: '#8C0E2B', size: 230 }),
  });
  part(cylinder(0.44, 0.48, 0.12, 6), deep, { at: [0, 1.44, 0.1], turn: [0, Math.PI / 6, 0] }, body);
  const label = new Group();
  part(roundedBox(0.56, 0.02, 0.56, 0.008, 1), sign, { shadow: false }, label);
  const plate = bake(label);
  plate.position.set(0, 1.505, 0.1);
  const ball = swarmBall();
  for (const [x, z] of [
    [-0.5, -0.42],
    [0, -0.6],
    [0.5, -0.42],
  ] as const) {
    const rider = ball.clone();
    rider.position.set(x, 1.6, z);
    rider.scale.setScalar(0.6);
    body.add(rider);
  }

  const leg = (x: number, z: number) => {
    const g = new Group();
    g.rotation.y = Math.atan2(x, z);
    part(capsule(0.1, 0.62), deep, { at: [0, 0.82, 1.2], turn: [1.15, 0, 0] }, g);
    part(capsule(0.08, 0.72), dark, { at: [0, 0.46, 1.62], turn: [-0.22, 0, 0] }, g);
    part(sphere(0.13, 12), crimson, { at: [0, 0.95, 1.52] }, g);
    return g;
  };
  const around = (offset: number): [number, number][] =>
    [0, 1, 2, 3].map((i) => {
      const angle = (i / 4) * TAU + offset;
      return [Math.sin(angle), Math.cos(angle)];
    });
  return {
    body: bake(body),
    feet: [legs(around(0.42), leg), legs(around(1.2), leg)],
    sign: plate,
    lights: Array.from({ length: BOTS.boss.hp }, (_, i) => {
      const angle = (i / BOTS.boss.hp) * TAU + 0.16;
      return [Math.sin(angle) * 0.8, 1.42, Math.cos(angle) * 0.8];
    }),
    scale: 1.32,
  };
}

const BUILD: Record<BotKind, () => Parts> = { basic, fast, tank, swarm, boss };
const built = new Map<BotKind, Parts>();

function partsOf(kind: BotKind): Parts {
  let parts = built.get(kind);
  if (!parts) {
    parts = BUILD[kind]();
    built.set(kind, parts);
  }
  return parts;
}

const LIGHT = { basic: 0, fast: 0, swarm: 0, tank: 0.13, boss: 0.15 } as const;
const spot = new Matrix4();

/** One bot on the plate. Faces +z, feet at y = 0. */
export class BotModel extends Group {
  readonly kind: BotKind;
  private readonly size: number;
  private readonly body: Group;
  private readonly feet: Group[];
  private readonly rollers: Group[];
  private readonly plates: Group[];
  private readonly sign: Group | null = null;
  private readonly lights: InstancedMesh | null = null;
  private readonly skins: { mesh: Mesh; material: Material | Material[] }[] = [];
  private stride = Math.random() * TAU;
  private flash = 0;
  private squash = 0;

  constructor(kind: BotKind) {
    super();
    const parts = partsOf(kind);
    this.kind = kind;
    this.size = parts.scale;
    this.body = parts.body.clone();
    this.feet = (parts.feet ?? []).map((set) => set.clone());
    this.rollers = (parts.rollers ?? []).map((roller) => roller.clone());
    this.plates = (parts.plates ?? []).map((plate) => plate.clone());
    for (const plate of this.plates) this.body.add(plate);
    this.add(this.body, ...this.feet, ...this.rollers);
    if (parts.sign) {
      this.sign = parts.sign.clone();
      this.body.add(this.sign);
    }
    this.traverse((node) => {
      if (node instanceof Mesh) this.skins.push({ mesh: node, material: node.material });
    });
    if (parts.lights) {
      const size = LIGHT[kind];
      this.lights = new InstancedMesh(
        roundedBox(size, size * 0.7, size, size * 0.2, 2),
        pip,
        parts.lights.length,
      );
      parts.lights.forEach(([x, y, z], i) => {
        this.lights?.setMatrixAt(i, spot.makeTranslation(x, y, z));
      });
      this.body.add(this.lights);
    }
  }

  /** Clears what the last bot that used this model left behind. */
  reset(): void {
    this.squash = 0;
    this.setFlash(0);
  }

  hurt(): void {
    this.setFlash(0.09);
    this.squash = 1;
  }

  private setFlash(seconds: number): void {
    const was = this.flash > 0;
    this.flash = seconds;
    if (was === seconds > 0) return;
    for (const { mesh, material } of this.skins) mesh.material = seconds > 0 ? flashWhite : material;
  }

  /** `travel` is how far it walked since the last frame, in world units. `grow` scales it in and out. */
  update(hp: number, travel: number, dt: number, grow = 1): void {
    if (this.flash > 0) this.setFlash(Math.max(0, this.flash - dt));
    this.squash = Math.max(0, this.squash - dt * 5);
    this.stride += (travel / this.size) * (this.kind === 'boss' ? 2.6 : this.kind === 'tank' ? 4.4 : 7);
    const { stride, body } = this;
    const swing = Math.sin(stride);
    const punch = Math.sin(this.squash * Math.PI) * 0.22;

    this.feet.forEach((set, i) => {
      const phase = stride + i * Math.PI;
      set.position.z = Math.sin(phase) * 0.12;
      set.position.y = Math.max(0, Math.cos(phase)) * (this.kind === 'boss' ? 0.16 : 0.12);
    });
    if (this.kind === 'basic') {
      body.rotation.z = swing * 0.11;
      body.position.y = Math.abs(swing) * 0.05;
    } else if (this.kind === 'fast') {
      // Nose lifts and shivers with speed.
      body.rotation.x = -0.05 + Math.sin(stride * 2.3) * 0.03;
    } else if (this.kind === 'tank') {
      // Drops its weight on every step.
      body.position.y = Math.abs(swing) ** 0.6 * 0.09;
      body.rotation.z = swing * 0.05;
    } else if (this.kind === 'boss') {
      body.position.y = Math.abs(swing) * 0.08;
      body.rotation.z = swing * 0.035;
    }
    for (const roller of this.rollers) {
      roller.rotation.x += travel / (this.kind === 'swarm' ? 0.34 : 0.29) / this.size;
      if (this.kind === 'swarm') roller.position.y = 0.4 + Math.abs(Math.sin(stride * 0.55)) * 0.34;
    }
    this.plates.forEach((plate, i) => {
      plate.visible = i < hp;
    });
    if (this.lights) this.lights.count = Math.max(0, hp);
    if (this.sign) this.sign.rotation.y = -this.rotation.y;
    const wide = this.size * grow;
    this.scale.set(wide * (1 + punch), wide * (1 - punch), wide * (1 + punch));
  }
}

/** Half the width of a bot on screen, for picking: the radius the rules use. */
export const botRadius = (kind: BotKind) => BOTS[kind].r / UNIT;

/** How far a bot reaches ahead of its middle, in world units. */
const NOSE: Record<BotKind, number> = { basic: 0.5, fast: 1, tank: 0.95, swarm: 0.6, boss: 2.1 };
/** Closer to the core than this, bots are drawn further out than the rules have them. */
const CROWDED = 5;

/**
 * Where a bot at `distance` from the core is drawn. By the rules it hits when its middle is almost on the
 * core, which is deep inside the models. The last steps are stretched so that its nose hits what stands
 * `front` from the middle: the cabinet, or the shield around it.
 */
export function drawnDistance(kind: BotKind, distance: number, front: number): number {
  const contact = contactAt(kind) / UNIT;
  const touch = front + NOSE[kind];
  return distance < CROWDED
    ? touch + ((distance - contact) / (CROWDED - contact)) * (CROWDED - touch)
    : distance;
}

/** Height of the middle of a bot above its feet. */
export const botMiddle = (kind: BotKind) =>
  partsOf(kind).scale * (kind === 'boss' ? 0.95 : kind === 'swarm' ? 0.45 : 0.55);
