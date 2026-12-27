import {
  atan,
  color,
  instanceIndex,
  mix,
  mx_noise_float,
  positionGeometry,
  positionLocal,
  positionWorld,
  sin,
  smoothstep,
  uniform,
  vec3,
} from 'three/tsl';
import {
  Color,
  DynamicDrawUsage,
  Euler,
  Group,
  InstancedMesh,
  Matrix4,
  PlaneGeometry,
  Quaternion,
  Vector3,
} from 'three/webgpu';
import { clay, ownClay } from '../../engine/materials.ts';
import { approach, clamp, damp } from '../../engine/math.ts';
import { bake, part, roundedBox, sphere } from '../../engine/models/shapes.ts';
import { reducedMotion } from '../../engine/motion.ts';
import { Pool } from '../../engine/pool.ts';
import { createRng, range } from '../../engine/rng.ts';
import { type Cell, MOVES, nextMove, RULES, type State, stepMs, type Void } from './sim.ts';

const { grid } = RULES;
const HALF = (grid - 1) / 2;
/** World position of a grid cell. One cell is one unit. */
export const cellX = (x: number) => x - HALF;
export const cellZ = (y: number) => y - HALF;

/** Thickness of a turf block, which is also how deep a void is. */
const DEEP = 0.75;
const VIOLET = '#B14CFF';

/** Drives everything that sways: leaf shadows and the whirl in the voids. */
const breeze = uniform(0);
/** Leaf shadow moving over the ground, as a brightness: 1 in the sun, `shade` in the shadow. */
export function dapple(shade: number) {
  const drift = vec3(positionWorld.x.add(sin(breeze).mul(0.35)), positionWorld.z, breeze.mul(0.12));
  const leaves = mx_noise_float(drift.mul(0.42)).add(mx_noise_float(drift.mul(1.3)).mul(0.45));
  return smoothstep(-0.32, 0.1, leaves)
    .mul(1 - shade)
    .add(shade);
}

function turf() {
  const material = ownClay('#FFFFFF', { rough: 0.95 });
  const checker = instanceIndex.mod(grid).add(instanceIndex.div(grid)).mod(2).toFloat();
  const blades = mx_noise_float(vec3(positionWorld.x.mul(9), positionWorld.z.mul(14), 0))
    .mul(0.09)
    .add(1);
  const grass = mix(color('#62A653'), color('#519348'), checker).mul(blades);
  const depth = positionGeometry.y.add(DEEP / 2).div(DEEP);
  const soil = mix(color('#14081D'), color('#96683F'), smoothstep(0.25, 0.95, depth));
  material.colorNode = mix(soil, grass, smoothstep(0.86, 0.9, depth)).mul(dapple(0.87));
  return material;
}

/** The floor of a void: a slow violet whirl. */
function whirl() {
  const material = ownClay('#120619', { rough: 1, glow: VIOLET });
  const { x, y } = positionLocal;
  const reach = x.mul(x).add(y.mul(y)).sqrt();
  const arms = sin(atan(y, x).mul(3).add(reach.mul(11)).add(breeze.mul(6)));
  material.emissiveNode = color(VIOLET).mul(
    smoothstep(0.1, 1, arms)
      .mul(smoothstep(0.62, 0.1, reach))
      .mul(0.85),
  );
  return material;
}

/** Lumps of turf that broke off round the edge, so a void never passes for a dark tile. */
function crumbs(): Group {
  const g = new Group();
  const rng = createRng(31);
  const earth = [
    clay('#7A5236', { rough: 1, flat: true }),
    clay('#4B3024', { rough: 1, flat: true }),
  ] as const;
  for (let i = 0; i < 18; i++) {
    const side = i % 4;
    const along = range(rng, -0.46, 0.46);
    const off = range(rng, 0.44, 0.54);
    const size = range(rng, 0.055, 0.12);
    const [x, z] =
      side === 0 ? [along, off] : side === 1 ? [along, -off] : side === 2 ? [off, along] : [-off, along];
    const at: [number, number, number] = [x, range(rng, -0.06, -0.01), z];
    part(
      sphere(1, 6),
      earth[i % 3 ? 0 : 1],
      { at, turn: [i, i * 2, 0], scale: [size * 1.4, size * 0.6, size] },
      g,
    );
  }
  return bake(g);
}

interface Hole extends Group {
  eyes: Group;
}

export function createGround() {
  const group = new Group();
  const tiles = new InstancedMesh(roundedBox(0.99, DEEP, 0.99, 0.05, 1), turf(), grid * grid);
  tiles.instanceMatrix.setUsage(DynamicDrawUsage);
  tiles.castShadow = tiles.receiveShadow = true;
  tiles.frustumCulled = false;
  group.add(tiles);
  const bed = part(
    new PlaneGeometry(grid, grid),
    clay('#170A20', { rough: 1 }),
    { at: [0, -DEEP, 0], turn: [-Math.PI / 2, 0, 0] },
    group,
  );
  bed.castShadow = false;

  const bottom = whirl();
  const clods = crumbs();
  const eyeball = clay('#FFFFFF', { glow: '#FFD9FF', glowStrength: 0.9 });
  const pupil = clay('#12061A');
  const holes = new Pool<Void, Hole>(
    () => {
      const eyes = new Group();
      const hole = Object.assign(new Group(), { eyes });
      const floor = part(new PlaneGeometry(1.02, 1.02), bottom, { at: [0, 0.03 - DEEP, 0] }, hole);
      floor.rotation.x = -Math.PI / 2;
      floor.castShadow = false;
      for (const side of [-1, 1]) {
        const eye = part(sphere(0.15, 14), eyeball, { at: [side * 0.19, 0, 0], shadow: false }, eyes);
        part(sphere(0.075, 10), pupil, { at: [0, 0.09, 0.05], shadow: false }, eye);
      }
      hole.add(clods.clone());
      eyes.position.y = -0.3;
      hole.add(eyes);
      return hole;
    },
    (hole) => (hole.heading ? 'moving' : 'still'),
  );
  group.add(holes);

  /** Per cell: how far the block has sunk into the void below (0 to 1), and how far it gives under a weight. */
  const sunk = new Float32Array(grid * grid);
  const press = new Float32Array(grid * grid);
  const warned = new Float32Array(grid * grid);
  const heavy = new Uint8Array(grid * grid);
  const doomed = new Uint8Array(grid * grid);
  const warning = new Float32Array(grid * grid);
  const matrix = new Matrix4();
  const turn = new Quaternion();
  const tilt = new Euler();
  const at = new Vector3();
  const one = new Vector3(1, 1, 1);
  const tint = new Color();
  const threat = new Color('#A65BE0');
  const calm = new Color('#FFFFFF');
  const wave = { x: 0, z: 0, age: 9 };
  let time = 0;
  const cellIndex = (c: Cell) => c.y * grid + c.x;

  function mark(state: State): void {
    heavy.fill(0);
    doomed.fill(0);
    warning.fill(0);
    if (state.phase === 'play') for (const link of state.links) heavy[cellIndex(link)] = 1;
    const progress = state.timer / stepMs(state.level);
    for (const hole of state.voids) {
      // The block keeps its warning colour while it falls, or it would flash green on the way down.
      doomed[cellIndex(hole)] = warning[cellIndex(hole)] = 1;
      const next = nextMove(state, hole);
      if (next) warning[cellIndex(next)] = clamp(1 - (hole.wait - progress) / RULES.voidEvery, 0, 1);
    }
  }

  function moveTiles(dt: number): void {
    const still = reducedMotion();
    const soft = damp(16, dt);
    for (let i = 0; i < sunk.length; i++) {
      const open = doomed[i] ? 1 : 0;
      const fall = sunk[i] ?? 0;
      sunk[i] = open > fall ? Math.min(1, fall + dt * 6) : Math.max(0, fall - dt * 5);
      press[i] = (press[i] ?? 0) + ((heavy[i] ?? 0) - (press[i] ?? 0)) * soft;
      warned[i] = (warned[i] ?? 0) + ((warning[i] ?? 0) - (warned[i] ?? 0)) * soft;
      const x = cellX(i % grid);
      const z = cellZ(Math.floor(i / grid));
      const risk = warned[i] ?? 0;
      const drop = sunk[i] ?? 0;
      let y = -DEEP / 2 - (press[i] ?? 0) * 0.05 - risk * 0.1 - drop * drop * 1.6;
      const ring = wave.age * 17 - Math.hypot(x - wave.x, z - wave.z);
      if (ring > 0 && ring < 3) y -= Math.sin((ring / 3) * Math.PI) * 0.2;
      if (risk > 0.05 && !still) y += Math.sin(time * 55 + i) * 0.02 * risk;
      turn.setFromEuler(tilt.set(drop * 0.5, 0, drop * 0.35));
      tiles.setMatrixAt(i, matrix.compose(at.set(x, y, z), turn, one));
      tiles.setColorAt(i, tint.lerpColors(calm, threat, risk));
    }
    tiles.instanceMatrix.needsUpdate = true;
    if (tiles.instanceColor) tiles.instanceColor.needsUpdate = true;
  }
  moveTiles(0);

  return {
    group,

    update(state: State, dt: number) {
      if (!reducedMotion()) {
        time += dt;
        breeze.value = time * 0.5;
      }
      wave.age += dt;
      mark(state);
      moveTiles(dt);
      holes.sync(state.voids, state.voids, (object, hole, before) => {
        const x = cellX(hole.x);
        const z = cellZ(hole.y);
        const fresh = object.userData.id !== before.id;
        object.userData.id = before.id;
        object.position.x = fresh ? x : approach(object.position.x, x, 20, dt);
        object.position.z = fresh ? z : approach(object.position.z, z, 20, dt);
        object.eyes.visible = hole.heading !== null;
        if (!hole.heading) return;
        const [dx, dz] = MOVES[hole.heading];
        const rate = fresh ? 1 : damp(12, dt);
        object.eyes.position.x += (dx * 0.17 - object.eyes.position.x) * rate;
        object.eyes.position.z += (dz * 0.17 - 0.12 - object.eyes.position.z) * rate;
        object.eyes.scale.y = !reducedMotion() && (time * 0.4 + hole.id * 0.37) % 1 > 0.95 ? 0.15 : 1;
      });
    },

    /** Every block dips in turn, spreading out from a cell. */
    ripple(cell: Cell) {
      if (reducedMotion()) return;
      wave.x = cellX(cell.x);
      wave.z = cellZ(cell.y);
      wave.age = 0;
    },
  };
}
