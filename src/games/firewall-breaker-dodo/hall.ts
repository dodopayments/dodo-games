import { color, float, mix, mx_noise_float, positionWorld, smoothstep, vec3 } from 'three/tsl';
import {
  BoxGeometry,
  ExtrudeGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Path,
  Quaternion,
  Shape,
  ShapeGeometry,
  Vector3,
} from 'three/webgpu';
import { clay, ownClay } from '../../engine/materials.ts';
import { approach, TAU } from '../../engine/math.ts';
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
import { createRng, random, range } from '../../engine/rng.ts';
import { COURT } from './sim.ts';

/** Middle of the vault door, which is also the middle of the court. */
const MID = COURT.h / 2;
const DOOR_R = 8.7;
const WALL_Z = -1.5;
export const FRAME = { x: COURT.w / 2 + 0.42, top: COURT.h + 0.55, bottom: -1.05 };

const steel = clay('#6F8291', { rough: 0.5, metal: 0.35 });
const dark = clay('#2C3743', { rough: 0.5, metal: 0.4 });
const brass = clay('#D9A648', { rough: 0.32, metal: 0.7 });
const paint = clay('#6E8794', { rough: 0.8 });

const opening = () => {
  const hole = new Path();
  const { x, top, bottom } = FRAME;
  hole.moveTo(-x, bottom).lineTo(x, bottom).lineTo(x, top).lineTo(-x, top).closePath();
  return hole;
};

/** Flat ring with the court cut out of it. */
function plate(radius: number, inner: Path, depth: number): ExtrudeGeometry {
  const shape = new Shape();
  shape.absarc(0, MID, radius, 0, TAU, false);
  shape.holes.push(inner);
  return new ExtrudeGeometry(shape, {
    depth,
    curveSegments: 72,
    bevelSize: 0.06,
    bevelThickness: 0.06,
    bevelSegments: 2,
  });
}

const ringHole = (radius: number) => {
  const hole = new Path();
  hole.absarc(0, MID, radius, 0, TAU, true);
  return hole;
};

/** Painted concrete with panel joints, lit in pools under the lamps. */
function backWall(): ReturnType<typeof part> {
  const material = ownClay('#FFFFFF', { rough: 0.95 });
  const { x, y } = positionWorld;
  const grain = mx_noise_float(vec3(x.mul(0.5), y.mul(0.5), 0))
    .mul(0.5)
    .add(0.5);
  const joint = (v: typeof x, size: number) => {
    const edge = v.div(size).fract().sub(0.5).abs().mul(size);
    return smoothstep(float(size / 2 - 0.07), float(size / 2 - 0.02), edge);
  };
  const seams = joint(x, 4).max(joint(y.add(1), 3.2));
  const pool = LAMPS.map(([lx, ly]) => {
    const dx = x.sub(lx).mul(0.42);
    const dy = y.sub(ly - 1.4).mul(0.3);
    return dx.mul(dx).add(dy.mul(dy)).negate().exp();
  }).reduce((sum, light) => sum.add(light));
  const base = mix(color('#48626F'), color('#5B7885'), grain);
  material.colorNode = mix(base, color('#F3D9A8'), pool.mul(0.55).min(0.8)).mul(seams.mul(0.32).oneMinus());
  const shape = new Shape();
  shape.moveTo(-45, -40).lineTo(45, -40).lineTo(45, 50).lineTo(-45, 50).closePath();
  shape.holes.push(opening());
  const wall = part(new ShapeGeometry(shape), material, { at: [0, 0, WALL_Z] });
  wall.castShadow = false;
  return wall;
}

const LAMPS: [number, number][] = [
  [-11.2, 10.6],
  [11.2, 10.6],
  [-11.2, 2.2],
  [11.2, 2.2],
  [-3, 18.4],
  [3, 18.4],
];

function lamps(): Group {
  const g = new Group();
  const bulb = clay('#FFF1CC', { glow: '#FFD48A', glowStrength: 1.1 });
  for (const [x, y] of LAMPS) {
    const lamp = group([x, y, WALL_Z + 0.35], g);
    part(cylinder(0.2, 0.62, 0.42, 24), brass, {}, lamp);
    part(sphere(0.34, 18), bulb, { at: [0, -0.2, 0], shadow: false }, lamp);
    part(roundedBox(0.24, 0.3, 0.5, 0.06), dark, { at: [0, 0.24, -0.2] }, lamp);
  }
  return g;
}

/** The round door the firewall is built into, its bolts, and the machinery that works them. */
function door(): Group {
  const g = new Group();
  part(plate(DOOR_R, opening(), 0.42), steel, { at: [0, 0, WALL_Z + 0.35] }, g);
  part(plate(DOOR_R + 0.9, ringHole(DOOR_R + 0.06), 0.62), dark, { at: [0, 0, WALL_Z] }, g);
  part(plate(DOOR_R - 0.35, ringHole(DOOR_R - 0.75), 0.12), dark, { at: [0, 0, WALL_Z + 0.75] }, g);
  for (let i = 0; i < 36; i++) {
    const angle = (i / 36) * TAU;
    const [x, y] = [Math.cos(angle) * (DOOR_R - 0.55), MID + Math.sin(angle) * (DOOR_R - 0.55)];
    part(sphere(0.13, 12), brass, { at: [x, y, WALL_Z + 0.9], scale: [1, 1, 0.6] }, g);
  }
  for (let i = 0; i < 12; i++) {
    const angle = ((i + 0.5) / 12) * TAU;
    const bolt = group([Math.cos(angle) * (DOOR_R + 0.1), MID + Math.sin(angle) * (DOOR_R + 0.1), 0], g);
    bolt.position.z = WALL_Z + 0.85;
    bolt.rotation.z = angle;
    part(capsule(0.24, 1.5), brass, { turn: [0, 0, TAU / 4] }, bolt);
    part(roundedBox(0.5, 0.92, 0.5, 0.1), dark, { at: [0.75, 0, -0.1] }, bolt);
    part(roundedBox(0.4, 0.8, 0.46, 0.1), dark, { at: [-0.75, 0, -0.1] }, bolt);
  }
  return g;
}

/** Pipes and pilasters either side of the door. */
function plant(): Group {
  const g = new Group();
  for (const side of [-1, 1]) {
    part(roundedBox(1.5, 60, 0.8, 0.12, 2), paint, { at: [side * 14.6, MID, WALL_Z + 0.3] }, g);
    part(roundedBox(1.9, 0.5, 1.1, 0.12), dark, { at: [side * 14.6, 13.6, WALL_Z + 0.4] }, g);
    for (const [k, color] of ['#C8553D', '#E9E4D6'].entries()) {
      const pipe = clay(color, { rough: 0.45 });
      const x = side * (12.9 + k * 0.62);
      part(cylinder(0.22, 0.22, 60, 18), pipe, { at: [x, MID, WALL_Z + 0.35] }, g);
      for (const y of [-7, -2, 4, 9, 15]) {
        part(cylinder(0.3, 0.3, 0.3, 18), steel, { at: [x, y + k * 0.7, WALL_Z + 0.35] }, g);
      }
    }
  }
  return g;
}

/** What the firewall was guarding. Only seen once the last layer is gone. */
function treasure(): Group {
  const g = new Group();
  const gold = clay('#FFC53D', { rough: 0.25, metal: 0.5 });
  const glow = clay('#FFE2A0', { rough: 0.9, glow: '#FFB938', glowStrength: 0.35 });
  const lining = clay('#8A5A2B', { rough: 0.7 });
  const { x, top, bottom } = FRAME;
  const box = (w: number, h: number, d: number, at: [number, number, number], material = lining) =>
    part(new BoxGeometry(w, h, d), material, { at, shadow: false }, g);
  const back = -7;
  box(x * 2 + 4, top - bottom + 4, 0.2, [0, MID, back], glow);
  box(0.2, top - bottom, 6, [-x - 0.1, MID, back / 2 - 0.8]);
  box(0.2, top - bottom, 6, [x + 0.1, MID, back / 2 - 0.8]);
  box(x * 2 + 0.4, 0.2, 6, [0, top + 0.1, back / 2 - 0.8]);

  const rng = createRng(12);
  const coins = new InstancedMesh(cylinder(0.36, 0.36, 0.1, 22), gold, 620);
  const matrix = new Matrix4();
  const turn = new Quaternion();
  const at = new Vector3();
  const size = new Vector3(1, 1, 1);
  const axis = new Vector3();
  for (let i = 0; i < coins.count; i++) {
    const px = range(rng, -x, x);
    const pz = range(rng, back + 0.6, -1.7);
    const heap = 5.4 - Math.abs(px) * 0.55 - Math.abs(pz + 5) * 0.75;
    at.set(px, Math.max(0.1, heap) * Math.sqrt(random(rng)), pz);
    axis.set(range(rng, -1, 1), range(rng, 0, 1), range(rng, -1, 1)).normalize();
    turn.setFromAxisAngle(axis, range(rng, -0.8, 0.8) + (i % 3 ? 0 : TAU / 4));
    coins.setMatrixAt(i, matrix.compose(at, turn, size));
  }
  coins.frustumCulled = false;
  g.add(coins);
  return g;
}

/** A dial on the door. The needle leans over as the combo climbs. */
function gauge(parent: Group, at: [number, number, number]): Group {
  const g = group(at, parent);
  part(cylinder(0.95, 1.02, 0.26, 40), brass, { turn: [TAU / 4, 0, 0] }, g);
  part(cylinder(0.8, 0.8, 0.28, 40), clay('#F6F1E2', { rough: 0.6 }), { turn: [TAU / 4, 0, 0] }, g);
  for (let i = 0; i <= 8; i++) {
    const angle = TAU * (0.625 - (i / 8) * 0.75);
    const hot = i > 5;
    part(
      roundedBox(0.16, hot ? 0.08 : 0.045, 0.02, 0.008, 1),
      clay(hot ? '#FF4757' : '#39424E'),
      { at: [Math.cos(angle) * 0.64, Math.sin(angle) * 0.64, 0.15], turn: [0, 0, angle], shadow: false },
      g,
    );
  }
  const needle = group([0, 0, 0.18], g);
  part(roundedBox(0.62, 0.07, 0.04, 0.015, 1), clay('#FF4757'), { at: [0.24, 0, 0] }, needle);
  part(sphere(0.1, 14), dark, {}, needle);
  return needle;
}

export interface Hall {
  /** `effort` is 0 to 1 and moves the dials. `turns` is how far the door wheel has been wound. */
  update(dt: number, time: number, effort: number, turns: number): void;
  treasure: Group;
}

export function buildHall(scene: Group): Hall {
  const still = new Group();
  still.add(lamps(), door(), plant());
  scene.add(backWall(), bake(still));

  const wheel = group([6.35, MID + 0.2, WALL_Z + 1.05], scene);
  const spokes = new Group();
  part(torus(1.18, 0.13), brass, {}, spokes);
  part(cylinder(0.32, 0.4, 0.4, 24), dark, { turn: [TAU / 4, 0, 0] }, spokes);
  for (let i = 0; i < 5; i++) {
    const arm = group([0, 0, 0], spokes);
    arm.rotation.z = (i / 5) * TAU;
    part(cylinder(0.075, 0.075, 1.2, 12), brass, { at: [0, 0.6, 0] }, arm);
    part(sphere(0.17, 14), clay('#C8553D', { rough: 0.4 }), { at: [0, 1.36, 0] }, arm);
  }
  wheel.add(bake(spokes));

  const needles = [
    gauge(scene, [-6.15, MID + 1.7, WALL_Z + 0.95]),
    gauge(scene, [-6.15, MID - 1.1, WALL_Z + 0.95]),
  ];
  const hoard = treasure();
  hoard.visible = false;
  scene.add(hoard);

  return {
    treasure: hoard,
    update(dt, time, effort, turns) {
      wheel.rotation.z = approach(wheel.rotation.z, -turns * (TAU / 5) * 2, 3, dt);
      needles.forEach((needle, i) => {
        const shiver = reducedMotion() ? 0 : Math.sin(time * (5 + i * 2)) * 0.02;
        const lean = 0.12 + effort * (i ? 0.7 : 0.85) + shiver;
        needle.rotation.z = approach(needle.rotation.z, TAU * (0.625 - lean * 0.75), 6, dt);
      });
    },
  };
}
