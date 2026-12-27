import { float, normalView, positionViewDirection, uniform } from 'three/tsl';
import {
  type BufferGeometry,
  Color,
  Group,
  IcosahedronGeometry,
  type Material,
  Mesh,
  type MeshStandardNodeMaterial,
  type Object3D,
  Vector3,
} from 'three/webgpu';
import { labelTexture } from '../../engine/labels.ts';
import { clay, INK, LIME, ownClay } from '../../engine/materials.ts';
import { approach } from '../../engine/math.ts';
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
import { createRng, range } from '../../engine/rng.ts';
import type { Enemy, EnemyKind } from './sim.ts';

const WHITE_HOT = clay('#FFFFFF', { glow: '#FFFFFF', glowStrength: 0.55 });

/** Returns a switch that turns a whole model white, for the blink after a hit. */
export function blinker(model: Object3D): (on: boolean) => void {
  const skins: [Mesh, Material | Material[]][] = [];
  model.traverse((node) => {
    if (node instanceof Mesh) skins.push([node, node.material]);
  });
  let lit = false;
  return (on) => {
    if (on === lit) return;
    lit = on;
    for (const [mesh, skin] of skins) mesh.material = on ? WHITE_HOT : skin;
  };
}

/** A lumpy ball with flat faces. Corners that share a spot move together, so it stays closed. */
export function boulder(seed: number, detail = 1, rough = 0.2): BufferGeometry {
  const geometry = new IcosahedronGeometry(1, detail);
  const position = geometry.getAttribute('position');
  const v = new Vector3();
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i);
    const key = Math.round(v.x * 97) * 7 + Math.round(v.y * 89) * 131 + Math.round(v.z * 83) * 1009 + seed;
    v.multiplyScalar(1 + range(createRng(key), -rough, rough));
    position.setXYZ(i, v.x, v.y, v.z);
  }
  geometry.computeVertexNormals();
  return geometry;
}

const WING: [number, number][] = [
  [0.2, 0],
  [-0.02, 0.46],
  [-0.24, 0.5],
  [-0.22, 0],
];
const FIN: [number, number][] = [
  [0.16, 0],
  [-0.14, 0.34],
  [-0.28, 0.36],
  [-0.2, 0],
];

/** The merchant's courier ship, about 1.2 long, nose along +x, with the dodo in an open cockpit. */
export class Ship extends Group {
  readonly pilot = new Dodo();
  private readonly frame = new Group();
  private readonly flames: Mesh[] = [];
  private readonly pods: Group[] = [];
  private readonly scarf: Mesh[] = [];
  private burn = 1;

  constructor() {
    super();
    const hull = clay('#F6F4EE', { rough: 0.32 });
    const lime = clay(LIME, { rough: 0.42 });
    const dark = clay('#22242C', { rough: 0.4 });
    const brass = clay('#FFB648', { rough: 0.35, metal: 0.3 });
    const body = new Group();
    const along: [number, number, number] = [0, 0, Math.PI / 2];
    part(capsule(0.2, 0.52), hull, { turn: along, scale: [1, 1, 1.08] }, body);
    part(sphere(0.17, 24), lime, { at: [0.43, -0.005, 0], scale: [1.45, 1, 1.06] }, body);
    part(
      torus(0.18, 0.022),
      dark,
      { at: [0.31, 0, 0], turn: [0, Math.PI / 2, 0], scale: [1.06, 1, 1] },
      body,
    );
    part(roundedBox(0.66, 0.1, 0.3, 0.045), lime, { at: [-0.04, -0.17, 0] }, body);
    part(
      torus(0.165, 0.035),
      dark,
      { at: [0.08, 0.17, 0], turn: [Math.PI / 2, 0, 0], scale: [1.1, 1, 1] },
      body,
    );
    for (const side of [1, -1]) {
      const turn: [number, number, number] = [side * (Math.PI / 2 + 0.16), 0, 0];
      part(extruded('hero-wing', WING, 0.035, 0.014), lime, { at: [-0.1, -0.06, side * 0.17], turn }, body);
      part(capsule(0.075, 0.26), hull, { at: [-0.28, -0.08, side * 0.33], turn: along }, body);
      part(cylinder(0.05, 0.075, 0.09, 18), dark, { at: [-0.5, -0.08, side * 0.33], turn: along }, body);
    }
    part(extruded('hero-fin', FIN, 0.035, 0.014), lime, { at: [-0.24, 0.14, 0] }, body);
    const badge = clay('#FFFFFF', { map: labelTexture('d', { color: LIME, background: INK }) });
    part(
      cylinder(0.085, 0.085, 0.07, 24),
      [dark, badge, badge],
      {
        at: [-0.4, 0.32, 0],
        turn: [Math.PI / 2, Math.PI / 2, 0],
      },
      body,
    );
    part(roundedBox(0.17, 0.15, 0.19, 0.025), brass, { at: [-0.16, 0.24, 0] }, body);
    part(roundedBox(0.04, 0.16, 0.2, 0.012, 1), dark, { at: [-0.16, 0.24, 0] }, body);
    part(cylinder(0.13, 0.1, 0.1, 22), dark, { at: [-0.49, 0.01, 0], turn: along }, body);
    this.frame.add(bake(body));
    this.add(this.frame);

    const fire = ownClay('#7CC4FF', { glow: '#3C9BFF', glowStrength: 1.7, opacity: 0.85 });
    const core = clay('#FFFFFF', { glow: '#D8F0FF', glowStrength: 1.6 });
    const jet = cone(0.1, 1, 18).clone().translate(0, 0.5, 0);
    for (const [y, z, size] of [
      [0.01, 0, 1],
      [-0.08, 0.33, 0.62],
      [-0.08, -0.33, 0.62],
    ] as const) {
      const flame = part(jet, fire, { at: [-0.52, y, z], turn: along, shadow: false }, this.frame);
      part(jet, core, { scale: [0.55, 0.6, 0.55], shadow: false }, flame);
      flame.userData.size = size;
      this.flames.push(flame);
    }

    this.pilot.scale.setScalar(0.37);
    this.pilot.position.set(0.06, -0.06, 0);
    this.frame.add(this.pilot);
    const cloth = clay('#FF6B4A', { rough: 0.8 });
    part(
      torus(0.098, 0.034),
      cloth,
      { at: [0.115, 0.335, 0], turn: [Math.PI / 2 - 0.1, 0.25, 0] },
      this.frame,
    );
    let hang: Object3D = group([0.02, 0.34, 0.03], this.frame);
    for (let i = 0; i < 4; i++) {
      const piece = part(
        roundedBox(0.11, 0.075 - i * 0.008, 0.022, 0.009, 1),
        cloth,
        { at: [i ? -0.09 : -0.04, 0, 0] },
        hang,
      );
      this.scarf.push(piece);
      hang = piece;
    }

    for (let i = 0; i < 6; i++) {
      const side = i % 2 ? -1 : 1;
      const step = Math.floor(i / 2);
      const pod = group([0.03 - step * 0.09, -0.12 - step * 0.012, side * (0.22 + step * 0.13)], this.frame);
      part(cylinder(0.026, 0.032, 0.26, 12), dark, { turn: along }, pod);
      part(torus(0.028, 0.012), brass, { at: [0.13, 0, 0], turn: [0, Math.PI / 2, 0], shadow: false }, pod);
      this.pods.push(pod);
    }
  }

  /** `thrust` runs from -1 to 1. One gun pod shows for every extra bolt. */
  update(dt: number, time: number, thrust: number, spread: number): void {
    this.burn = approach(this.burn, 1 + thrust * 0.55, 9, dt);
    const calm = reducedMotion();
    this.flames.forEach((flame, i) => {
      const flicker = calm ? 0 : Math.sin(time * 47 + i * 2.1) * 0.12 + Math.sin(time * 31 + i) * 0.08;
      const size: number = flame.userData.size;
      flame.scale.set(size, size * 0.52 * (this.burn + flicker), size);
    });
    this.pods.forEach((pod, i) => {
      pod.visible = i < spread;
    });
    this.scarf.forEach((piece, i) => {
      piece.rotation.z = calm ? 0.12 : Math.sin(time * 9 - i * 1.1) * 0.3 + 0.08;
      piece.rotation.y = calm ? 0 : Math.sin(time * 6 - i) * 0.18;
    });
    this.pilot.update(dt);
  }
}

/** Shield bubble, one unit in radius: clear in the middle, bright along its edge. */
export function bubble(): { mesh: Mesh; strength: { value: number } } {
  const strength = uniform(1);
  const material: MeshStandardNodeMaterial = ownClay('#4DA3FF', { rough: 0.15, opacity: 0.5, flat: true });
  const edge = float(1).sub(normalView.dot(positionViewDirection).abs());
  material.opacityNode = edge.pow(1.8).mul(0.9).add(0.07).mul(strength);
  const glow = uniform(new Color('#7CC8FF'));
  material.emissiveNode = glow.mul(edge.pow(2.4).mul(1.6).add(0.05)).mul(strength);
  const mesh = part(new IcosahedronGeometry(1, 2), material, { shadow: false });
  return { mesh, strength };
}

/** Anything that flies at the player. One unit is the width of its hit box. Faces -x, turned a little to the camera. */
export class Foe extends Group {
  readonly blink: (on: boolean) => void;
  readonly animate: (time: number, enemy: Enemy) => void;

  constructor(parts: Object3D[], animate: (time: number, enemy: Enemy) => void) {
    super();
    this.add(...parts);
    this.blink = blinker(this);
    this.animate = animate;
  }
}

function cometParts() {
  const rock = new Group();
  const skin = clay('#E23B4E', { rough: 0.8, flat: true });
  const ember = clay('#FFC857', { glow: '#FF8A2B', glowStrength: 1.1 });
  part(boulder(11), skin, { scale: 0.56 }, rock);
  for (const [x, y, z, size] of [
    [-0.36, 0.2, 0.3, 0.14],
    [0.12, -0.34, 0.36, 0.12],
    [0.22, 0.42, 0.18, 0.1],
    [-0.2, -0.3, -0.38, 0.14],
    [0.42, 0.02, -0.3, 0.12],
    [-0.3, 0.38, -0.24, 0.1],
  ] as const) {
    part(sphere(size, 8), ember, { at: [x, y, z], shadow: false }, rock);
  }
  const tail = new Group();
  const outer = clay('#FF6A3D', { glow: '#FF4A2A', glowStrength: 0.9, opacity: 0.6 });
  const inner = clay('#FFD36A', { glow: '#FFB02E', glowStrength: 1.2, opacity: 0.9 });
  const back: [number, number, number] = [0, 0, -Math.PI / 2];
  part(cone(0.5, 1.9, 9), outer, { at: [1.02, 0, 0], turn: back, shadow: false }, tail);
  part(cone(0.32, 1.25, 9), inner, { at: [0.72, 0, 0], turn: back, shadow: false }, tail);
  return { rock: bake(rock), tail };
}

function phantomParts() {
  const cloak = clay('#A63DF5', { rough: 0.5, glow: '#7A1FE0', glowStrength: 0.16 });
  const deep = clay('#6A1FB8', { rough: 0.6 });
  const dark = clay('#160A24', { rough: 0.3 });
  const eye = clay('#FFF6C9', { glow: '#FFE45C', glowStrength: 1.7 });
  const claw = clay('#F1E6FF', { rough: 0.35 });
  const body = new Group();
  part(sphere(0.52, 26), cloak, { scale: [1, 1.12, 0.92] }, body);
  part(cone(0.3, 0.85, 18), cloak, { at: [0.34, 0.52, 0], turn: [0, 0, -0.95] }, body);
  part(sphere(0.4, 24), dark, { at: [-0.2, 0.02, 0], scale: [0.95, 0.98, 0.95] }, body);
  part(torus(0.4, 0.07), deep, { at: [-0.2, 0.03, 0], turn: [0, Math.PI / 2, 0], scale: [1, 1.12, 1] }, body);
  for (const side of [1, -1]) {
    part(
      roundedBox(0.07, 0.13, 0.2, 0.03),
      eye,
      { at: [-0.54, 0.08, side * 0.16], turn: [side * 0.55, 0, 0], shadow: false },
      body,
    );
    const turn: [number, number, number] = [0, 0, Math.PI / 2 + 0.3];
    part(capsule(0.09, 0.3), deep, { at: [-0.1, -0.4, side * 0.48], turn: [0, 0, Math.PI / 2 + 0.5] }, body);
    for (const spread of [-0.13, 0, 0.13]) {
      part(cone(0.045, 0.4, 8), claw, { at: [-0.5, -0.5 + spread, side * 0.48], turn }, body);
    }
  }
  const ribbons = new Group();
  for (const [y, z, size] of [
    [0.06, 0, 1],
    [-0.24, 0.24, 0.85],
    [-0.3, -0.22, 0.8],
  ] as const) {
    const pivot = group([0.2, y, z], ribbons);
    part(cone(0.26, 1.25, 12), z ? deep : cloak, { at: [0.55, 0, 0], turn: [0, 0, -Math.PI / 2] }, pivot);
    pivot.scale.setScalar(size);
  }
  return { body: bake(body), ribbons };
}

function droneParts() {
  const shell = clay('#FFC22E', { rough: 0.4, glow: '#FF9A1E', glowStrength: 0.45 });
  const dark = clay('#2A2C36', { rough: 0.4 });
  const eye = clay('#FF5A4D', { glow: '#FF3B2E', glowStrength: 1.8 });
  const body = new Group();
  part(sphere(0.42, 24), shell, { scale: [1.05, 0.82, 1] }, body);
  part(sphere(0.4, 24), dark, { at: [0, -0.09, 0], scale: [1.02, 0.78, 0.98] }, body);
  part(cylinder(0.2, 0.2, 0.12, 22), dark, { at: [-0.38, 0.04, 0], turn: [0, 0, Math.PI / 2] }, body);
  part(sphere(0.15, 18), eye, { at: [-0.42, 0.04, 0], shadow: false }, body);
  part(roundedBox(1.35, 0.09, 0.13, 0.04), dark, { at: [0, 0.34, 0] }, body);
  part(cone(0.07, 0.34, 10), dark, { at: [0.12, -0.5, 0], turn: [0, 0, Math.PI - 0.4] }, body);
  for (const x of [-0.62, 0.62]) {
    part(cylinder(0.09, 0.11, 0.2, 14), shell, { at: [x, 0.4, 0] }, body);
  }
  const rotor = new Group();
  const blade = clay('#EDEFF6', { rough: 0.4 });
  part(roundedBox(0.92, 0.03, 0.1, 0.012, 1), blade, { turn: [0.25, 0, 0] }, rotor);
  part(cylinder(0.05, 0.05, 0.07, 10), dark, {}, rotor);
  return { body: bake(body), rotor };
}

/** Builds enemies on demand. The heavy shapes are made once and shared. */
export function foeMaker(): (kind: EnemyKind) => Foe {
  const comet = cometParts();
  const phantom = phantomParts();
  const drone = droneParts();
  const pip = clay('#FFFFFF', { glow: '#E9C9FF', glowStrength: 0.7 });

  return (kind) => {
    if (kind === 'comet') {
      const rock = comet.rock.clone();
      const tail = comet.tail.clone();
      return new Foe([rock, tail], (time, enemy) => {
        rock.rotation.set(enemy.age * 1.3 + enemy.id, enemy.id * 1.7, enemy.age * 3.1);
        if (!reducedMotion()) tail.scale.set(1 + Math.sin(time * 38 + enemy.id) * 0.1, 1, 1);
      });
    }
    if (kind === 'drone') {
      const pivot = new Group();
      const rotors = [-0.62, 0.62].map((x) => {
        const rotor = drone.rotor.clone();
        rotor.position.set(x, 0.52, 0);
        return rotor;
      });
      pivot.add(drone.body.clone(), ...rotors);
      return new Foe([pivot], (time, enemy) => {
        pivot.rotation.set(0, 0.55, 0.16 + Math.sin(time * 5 + enemy.id) * 0.1);
        rotors.forEach((rotor, i) => {
          rotor.rotation.y = reducedMotion() ? i : (i ? -1 : 1) * time * 26 + enemy.id;
        });
      });
    }
    const pivot = new Group();
    const ribbons = phantom.ribbons.clone();
    pivot.add(phantom.body.clone(), ribbons);
    const pips = [-1, 0, 1].map((i) =>
      part(roundedBox(0.24, 0.1, 0.06, 0.03, 1), pip, { at: [i * 0.3, 1.02, 0], shadow: false }),
    );
    return new Foe([pivot, ...pips], (time, enemy) => {
      pivot.rotation.set(0, 0.5, Math.sin(time * 2.2 + enemy.id) * 0.1);
      ribbons.children.forEach((ribbon, i) => {
        ribbon.rotation.z = Math.sin(time * 5 - i * 1.7 + enemy.id) * 0.24;
        ribbon.rotation.y = Math.cos(time * 4 + i * 2.1 + enemy.id) * 0.16;
      });
      pips.forEach((mesh, i) => {
        mesh.visible = i < enemy.hp;
      });
    });
  };
}
