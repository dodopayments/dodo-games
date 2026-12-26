import { color, fract, mix, mx_noise_float, positionWorld, smoothstep, step, vec3 } from 'three/tsl';
import {
  Group,
  InstancedMesh,
  Matrix4,
  type Object3D,
  PlaneGeometry,
  Quaternion,
  Vector3,
} from 'three/webgpu';
import { clay, ownClay } from '../../engine/materials.ts';
import { TAU } from '../../engine/math.ts';
import { bake, cylinder, group, part, roundedBox, sphere } from '../../engine/models/shapes.ts';
import { reducedMotion } from '../../engine/motion.ts';
import { createRng, type Rng, random, range } from '../../engine/rng.ts';
import type { Ground } from './plate.ts';

const CLOUD_TOP = -9;

/** Office tower walls: rows of glass that fade out towards the clouds. */
function towerMaterial(wall: string, glass: string) {
  const material = ownClay('#FFFFFF', { rough: 0.7 });
  const { x, y, z } = positionWorld;
  const rows = step(0.42, fract(y.mul(0.62)));
  const columns = step(0.2, fract(x.add(z).mul(0.45)));
  material.colorNode = mix(color(wall), color(glass), rows.mul(columns));
  return material;
}

const wall = clay('#C9D6E4', { rough: 0.8 });
const shade = clay('#8FA3BB', { rough: 0.8 });
const metal = clay('#E6EDF4', { rough: 0.45, metal: 0.15 });
const steel = clay('#6E829B', { rough: 0.5 });

interface Fan {
  blades: Object3D;
  pace: number;
}

/** Cooling unit with a fan on top. The blades stay a separate object so they can turn. */
function cooler(size: number, fans: Fan[], pace: number): Group {
  const g = new Group();
  const still = new Group();
  part(roundedBox(2, 1.3, 2, 0.16), metal, { at: [0, 0.65, 0] }, still);
  for (let i = 0; i < 4; i++) {
    part(roundedBox(1.7, 0.1, 0.06, 0.02, 1), steel, { at: [0, 0.3 + i * 0.24, 1], shadow: false }, still);
  }
  part(cylinder(0.86, 0.9, 0.24, 30), wall, { at: [0, 1.4, 0] }, still);
  part(cylinder(0.74, 0.74, 0.02, 30), clay('#3D4C61', { rough: 0.9 }), { at: [0, 1.525, 0] }, still);
  g.add(bake(still));
  const blades = new Group();
  for (let i = 0; i < 5; i++) {
    const arm = group([0, 0, 0], blades);
    arm.rotation.y = (i / 5) * TAU;
    part(
      roundedBox(0.6, 0.04, 0.2, 0.015, 1),
      metal,
      { at: [0.36, 0, 0], turn: [0.5, 0, 0], shadow: false },
      arm,
    );
  }
  part(cylinder(0.13, 0.13, 0.1, 14), steel, { shadow: false }, blades);
  const turning = bake(blades);
  turning.position.y = 1.58;
  g.add(turning);
  fans.push({ blades: turning, pace });
  g.scale.setScalar(size);
  return g;
}

function dish(): Group {
  const g = new Group();
  part(cylinder(0.12, 0.2, 1.5, 12), steel, { at: [0, 0.75, 0] }, g);
  const bowl = group([0, 1.7, 0], g);
  bowl.rotation.set(-0.7, 0.5, 0);
  part(sphere(1, 24), metal, { scale: [1.15, 1.15, 0.28] }, bowl);
  part(sphere(1, 24), wall, { at: [0, 0, 0.09], scale: [1, 1, 0.24] }, bowl);
  part(cylinder(0.03, 0.03, 1, 8), steel, { at: [0, 0, 0.75], turn: [Math.PI / 2, 0, 0] }, bowl);
  part(sphere(0.12, 12), shade, { at: [0, 0, 1.25] }, bowl);
  return bake(g);
}

function mast(height: number): Group {
  const g = new Group();
  part(cylinder(0.08, 0.2, height, 10), steel, { at: [0, height / 2, 0] }, g);
  for (let i = 1; i < 4; i++) {
    part(
      roundedBox(1.7 - i * 0.35, 0.08, 0.08, 0.03, 1),
      metal,
      { at: [0, height * (0.4 + i * 0.14), 0] },
      g,
    );
  }
  return bake(g);
}

/** The neighbouring towers and the sea of cloud they stand in. */
function city(rng: Rng): Group {
  const g = new Group();
  const skins = [towerMaterial('#C6D3E1', '#93A9C2'), towerMaterial('#D5DFE9', '#A5B8CD')];
  for (let i = 0; i < 26; i++) {
    const angle = (i / 26) * TAU + range(rng, -0.08, 0.08);
    const far = range(rng, 42, 96);
    const w = range(rng, 6, 12);
    const d = range(rng, 6, 12);
    const top = CLOUD_TOP + range(rng, 1, 7) + (Math.sin(angle) < -0.4 ? far * 0.09 : 0);
    const tower = group([Math.cos(angle) * far, 0, Math.sin(angle) * far], g);
    tower.rotation.y = range(rng, -0.3, 0.3);
    part(
      roundedBox(1, 1, 1, 0.03, 2),
      skins[i % 2] ?? wall,
      { at: [0, top - 10, 0], scale: [w, 20, d], shadow: false },
      tower,
    );
    part(
      roundedBox(1, 1, 1, 0.1, 2),
      wall,
      { at: [0, top + 0.2, 0], scale: [w * 0.7, 1.2, d * 0.6], shadow: false },
      tower,
    );
    if (random(rng) < 0.5)
      part(cylinder(0.08, 0.14, 4, 8), steel, { at: [w * 0.2, top + 2.4, 0], shadow: false }, tower);
  }
  return bake(g);
}

function clouds(rng: Rng): Group {
  const g = new Group();
  const puff = ownClay('#FFFFFF', { rough: 1 });
  // Tops catch the morning sun, hollows stay blue.
  puff.colorNode = mix(
    color('#C4D5E8'),
    color('#FFFFFF'),
    smoothstep(CLOUD_TOP - 3, CLOUD_TOP + 1.6, positionWorld.y),
  );
  const PUFFS = 9;
  const mesh = new InstancedMesh(sphere(1, 13), puff, 96 * PUFFS);
  const matrix = new Matrix4();
  const still = new Quaternion();
  const at = new Vector3();
  const size = new Vector3();
  for (let i = 0; i < mesh.count; i += PUFFS) {
    const angle = random(rng) * TAU;
    const far = 23 + random(rng) ** 0.8 * 78;
    const wide = range(rng, 5, 10) * (0.7 + far / 140);
    const turn = random(rng) * TAU;
    // A heap: big puffs in the middle, small ones trailing off to both ends.
    for (let k = 0; k < PUFFS; k++) {
      const along = (k / (PUFFS - 1)) * 2 - 1;
      const bulk = wide * (0.2 + 0.24 * (1 - along * along)) * range(rng, 0.8, 1.2);
      const aside = range(rng, -0.24, 0.24) * wide;
      at.set(
        Math.cos(angle) * far + Math.cos(turn) * along * wide * 0.95 + Math.sin(turn) * aside,
        CLOUD_TOP - 1.7 + bulk * range(rng, 0.05, 0.3),
        Math.sin(angle) * far + Math.sin(turn) * along * wide * 0.95 - Math.cos(turn) * aside,
      );
      size.set(bulk * 1.15, bulk * 0.78, bulk * 1.15);
      mesh.setMatrixAt(i + k, matrix.compose(at, still, size));
    }
  }
  mesh.frustumCulled = false;
  g.add(mesh);

  const haze = ownClay('#FFFFFF', { rough: 1 });
  const drift = mx_noise_float(vec3(positionWorld.x.mul(0.07), positionWorld.z.mul(0.07), 0))
    .mul(0.5)
    .add(0.5);
  haze.colorNode = mix(color('#BFD2E6'), color('#EEF4F9'), drift);
  part(
    new PlaneGeometry(500, 500),
    haze,
    { at: [0, CLOUD_TOP - 2.2, 0], turn: [-Math.PI / 2, 0, 0], shadow: false },
    g,
  );
  return g;
}

/** The building under the roof, with the plant rooms that stick out around it. */
function building({ roof }: Ground, fans: Fan[], beacons: Object3D[]): Group {
  const g = new Group();
  const still = new Group();
  const skin = towerMaterial('#B4C4D6', '#6F88A6');
  part(
    roundedBox(1, 1, 1, 0.01, 1),
    skin,
    { at: [0, -12.2, 0], scale: [roof.x * 2 - 1.2, 20, roof.z * 2 - 1.2] },
    still,
  );

  const annex = (x: number, y: number, z: number, w: number, d: number) => {
    part(roundedBox(1, 1, 1, 0.02, 1), skin, { at: [x, y - 6.4, z], scale: [w - 0.5, 12, d - 0.5] }, still);
    part(roundedBox(w, 0.7, d, 0.2), shade, { at: [x, y - 0.35, z] }, still);
  };
  const put = (thing: Object3D, x: number, y: number, z: number, turn = 0) => {
    thing.position.set(x, y, z);
    thing.rotation.y = turn;
    g.add(thing);
  };
  const backZ = -roof.z - 4.6;
  const wide = roof.x * 1.5;
  annex(0, -3.4, backZ, wide, 7);
  const units = Math.max(2, Math.floor(wide / 5.4));
  for (let i = 0; i < units; i++) {
    const x = (i - (units - 1) / 2) * (wide / units);
    if (i % 3 === 1) put(dish(), x, -3.4, backZ - 0.4, 0.4);
    else put(cooler(1.35, fans, 2.4 + i * 0.4), x, -3.4, backZ);
  }
  const sideX = roof.x + 3;
  annex(-sideX, -4.4, -2, 5, 11);
  annex(sideX, -4.4, 2, 5, 11);
  put(cooler(1.3, fans, 3), -sideX, -4.4, -4.6);
  put(cooler(1.3, fans, 2.2), -sideX, -4.4, 0.4);
  put(cooler(1.3, fans, 2.7), sideX, -4.4, 4.4);
  put(dish(), sideX, -4.4, 0, -0.6);

  const red = clay('#FF4757', { glow: '#FF4757', glowStrength: 1.6 });
  for (const [x, z, height] of [
    [-roof.x - 1.4, -roof.z - 1.2, 7.5],
    [roof.x + 1.4, -roof.z - 1.2, 6.2],
  ] as const) {
    const pole = mast(height);
    put(pole, x, -4.4, z);
    beacons.push(part(sphere(0.17, 12), red, { at: [x, height - 4.3, z], shadow: false }, g));
  }
  g.add(bake(still));
  return g;
}

/** Everything around the plate. Pale and slow, so the bots stay the loudest thing in view. */
export class World extends Group {
  private readonly sky: Group;
  private shell: Group | null = null;
  private fans: Fan[] = [];
  private beacons: Object3D[] = [];
  private time = 0;

  constructor() {
    super();
    const rng = createRng(20251126);
    this.sky = clouds(rng);
    this.add(this.sky, city(rng));
  }

  /** Rebuilds the building for a new roof size. */
  build(ground: Ground): void {
    this.shell?.removeFromParent();
    this.fans = [];
    this.beacons = [];
    this.shell = building(ground, this.fans, this.beacons);
    this.add(this.shell);
  }

  update(dt: number): void {
    if (reducedMotion()) return;
    this.time += dt;
    this.sky.rotation.y = this.time * 0.006;
    for (const { blades, pace } of this.fans) blades.rotation.y += dt * pace;
    const lit = this.time % 2.4 < 0.5;
    for (const beacon of this.beacons) beacon.visible = lit;
  }
}
