import { Group, type Mesh, Vector3 } from 'three/webgpu';
import { labelTexture } from '../../engine/labels.ts';
import { clay, INK, LIME, ownClay } from '../../engine/materials.ts';
import { approach } from '../../engine/math.ts';
import {
  bake,
  capsule,
  cone,
  cylinder,
  group,
  part,
  roundedBox,
  sphere,
  torus,
} from '../../engine/models/shapes.ts';
import { reducedMotion } from '../../engine/motion.ts';
import type { Plane } from './plane.ts';
import { FIELD, RULES } from './sim.ts';

const HULL = clay('#E8ECF6', { rough: 0.42 });
const TRIM = clay('#3A4A86', { rough: 0.5 });
const WINDOW = clay('#FFE2A8', { glow: '#FFC46B', glowStrength: 0.9 });
const GATES = [-3.4, -1.7, 0, 1.7, 3.4].map((x) => x * 2);

/** One arch of the gateway. The first child is the light inside it, which goes out with a lost life. */
function gate(): { root: Group; light: Mesh; cap: Mesh } {
  const root = new Group();
  const frame = new Group();
  for (const side of [-1, 1]) {
    part(roundedBox(0.3, 1.1, 0.6, 0.1), HULL, { at: [side * 0.72, 0.1, 0] }, frame);
    part(roundedBox(0.34, 0.24, 0.66, 0.08), TRIM, { at: [side * 0.72, -0.32, 0] }, frame);
  }
  part(torus(0.72, 0.17, Math.PI), HULL, { at: [0, 0.62, 0], scale: [1, 0.72, 1.7] }, frame);
  root.add(bake(frame));
  const light = part(
    cylinder(0.56, 0.56, 0.1, 32),
    clay(LIME),
    { at: [0, 0.5, 0], turn: [Math.PI / 2, 0, 0], scale: [1, 1, 1.15], shadow: false },
    root,
  );
  const cap = part(roundedBox(0.72, 0.14, 0.42, 0.06), clay(LIME), { at: [0, 1.2, 0] }, root);
  return { root, light, cap };
}

function hull(): Group {
  const g = new Group();
  part(roundedBox(17.4, 0.6, 1.3, 0.26, 4), HULL, { at: [0, -0.6, 0] }, g);
  part(roundedBox(17.7, 0.16, 1.42, 0.07), TRIM, { at: [0, -0.62, 0] }, g);
  for (let i = 0; i < GATES.length - 1; i++) {
    const x = ((GATES[i] ?? 0) + (GATES[i + 1] ?? 0)) / 2;
    part(capsule(0.34, 0.7), HULL, { at: [x, -0.18, 0], turn: [0, 0, Math.PI / 2] }, g);
    part(cylinder(0.36, 0.36, 0.14, 24), TRIM, { at: [x, -0.18, 0], turn: [0, 0, Math.PI / 2] }, g);
    for (const w of [-0.36, 0.36]) {
      part(roundedBox(0.2, 0.15, 0.05, 0.03), WINDOW, { at: [x + w, -0.12, 0.33], shadow: false }, g);
    }
  }
  for (const side of [-1, 1]) {
    part(cylinder(0.09, 0.09, 2, 12), TRIM, { at: [side * 9.4, -0.6, 0], turn: [0, 0, Math.PI / 2] }, g);
    for (const k of [0, 1]) {
      const x = side * (10.9 + k * 2.5);
      part(
        roundedBox(2.3, 0.08, 2.7, 0.03),
        clay('#E8B64C', { rough: 0.3, metal: 0.6 }),
        { at: [x, -0.62, 0], turn: [0.32, 0, 0] },
        g,
      );
      for (let c = 0; c < 6; c++) {
        const at = new Vector3(((c % 3) - 1) * 0.72, 0.05, (c < 3 ? -1 : 1) * 0.64);
        at.applyAxisAngle(new Vector3(1, 0, 0), 0.32);
        part(
          roundedBox(0.66, 0.05, 1.18, 0.02),
          clay('#274C9E', { rough: 0.22, metal: 0.35 }),
          { at: [x + at.x, -0.62 + at.y, at.z], turn: [0.32, 0, 0] },
          g,
        );
      }
    }
  }
  const sign = clay('#FFFFFF', {
    rough: 0.6,
    map: labelTexture('Secured by DodoPay', {
      color: LIME,
      background: INK,
      width: 1024,
      height: 128,
      size: 84,
    }),
  });
  part(roundedBox(4.4, 0.5, 0.04, 0.015, 1), sign, { at: [0, -0.62, 0.72], shadow: false }, g);
  return bake(g);
}

function satellite(): Group {
  const g = new Group();
  part(roundedBox(0.8, 0.7, 0.7, 0.12), clay('#C9D3EA', { rough: 0.4 }), {}, g);
  part(cone(0.42, 0.3, 24), clay('#E8ECF6', { rough: 0.4 }), { at: [0, -0.5, 0] }, g);
  for (const side of [-1, 1]) {
    part(
      roundedBox(1.5, 0.05, 0.66, 0.02),
      clay('#2F5CB8', { rough: 0.25, metal: 0.3 }),
      { at: [side * 1.25, 0, 0], turn: [0.6, 0, 0] },
      g,
    );
  }
  return bake(g);
}

/** The station behind the ship, the lamps that mark the sides of the field, and two satellites beyond them. */
export class Gateway extends Group {
  private readonly station = group([0, 0, 0], this);
  private readonly gates = GATES.map(() => gate());
  private readonly lit = GATES.map(() => ownClay(LIME, { glow: LIME, glowStrength: 0.8 }));
  private readonly lamps: Group[] = [];
  private readonly satellites = [satellite(), satellite()];
  private readonly power = GATES.map(() => 1);

  constructor() {
    super();
    this.station.add(hull());
    this.gates.forEach(({ root, light, cap }, i) => {
      root.position.set(GATES[i] ?? 0, 0, 0);
      const material = this.lit[i];
      if (material) light.material = cap.material = material;
      this.station.add(root);
    });
    const lamp = new Group();
    part(cylinder(0.045, 0.06, 0.5, 14), HULL, { at: [0, -0.1, 0] }, lamp);
    part(sphere(0.12, 16), TRIM, { at: [0, -0.36, 0], scale: [1, 0.6, 1] }, lamp);
    part(
      sphere(0.085, 14),
      clay('#FFE2A8', { glow: '#FFB84D', glowStrength: 1.1 }),
      { at: [0, 0.2, 0], shadow: false },
      lamp,
    );
    const model = bake(lamp);
    for (let i = 0; i < 14; i++) {
      const copy = model.clone();
      this.lamps.push(copy);
      this.add(copy);
    }
    this.add(...this.satellites);
  }

  layout(plane: Plane): void {
    this.station.position.set(0, -0.35, plane.z(FIELD.h) + 0.9);
    this.lamps.forEach((lamp, i) => {
      const row = i >> 1;
      const x = plane.x(i % 2 ? FIELD.w : 0) + (i % 2 ? 0.55 : -0.55);
      lamp.position.set(x, 0, plane.z(20 + row * 90));
    });
  }

  /** World position of the gate that belongs to a life, counted from one. */
  gateAt(life: number, out: Vector3): Vector3 {
    return out.copy(this.station.position).setX(GATES[this.order(life)] ?? 0);
  }

  /** Lives light the middle gate first, then outwards. */
  private order(life: number): number {
    return [2, 1, 3, 0, 4][life - 1] ?? 2;
  }

  render(lives: number, time: number, dt: number): void {
    for (let life = 1; life <= RULES.maxLives; life++) {
      const i = this.order(life);
      const material = this.lit[i];
      const power = approach(this.power[i] ?? 0, life <= lives ? 1 : 0, 6, dt);
      this.power[i] = power;
      if (!material) continue;
      material.emissiveIntensity = power * 0.75;
      material.color.set('#2B3357').lerp(clay(LIME).color, power);
    }
    const moving = reducedMotion() ? 0 : time;
    this.satellites.forEach((model, i) => {
      const side = i ? 1 : -1;
      model.position.set(side * (15.5 + i), Math.sin(moving * 0.4 + i * 2) * 0.35 - 1, i * 7 - 6);
      model.rotation.set(0.3, side * 0.5 + Math.sin(moving * 0.17 + i) * 0.4, side * 0.22);
    });
  }
}
