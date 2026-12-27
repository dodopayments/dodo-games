import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  type BufferGeometry,
  CircleGeometry,
  Color,
  DynamicDrawUsage,
  Euler,
  Group,
  InstancedMesh,
  type Material,
  Matrix4,
  Mesh,
  Quaternion,
  Vector3,
} from 'three/webgpu';
import { labelTexture } from '../../engine/labels.ts';
import { clay, LIME, ownClay } from '../../engine/materials.ts';
import { clamp, lerp, smoothstep, TAU } from '../../engine/math.ts';
import { bake, capsule, cylinder, part, sphere, torus } from '../../engine/models/shapes.ts';
import { reducedMotion } from '../../engine/motion.ts';
import { type Rng, range } from '../../engine/rng.ts';
import { cellX, cellZ } from './ground.ts';
import { Head } from './head.ts';
import { linkDistance, pointOn, type Spot, trailOf } from './path.ts';
import { RULES, type State } from './sim.ts';

const MAX = RULES.grid ** 2;
/** Height of a coin's middle above the grass. */
const LIE = 0.15;
/** How far each coin leans back on the one behind it, like roof tiles, so they can overlap in a bend. */
const LEAN = 0.2;
const COIN = 1.1;
/** Loose coins bounce back from the kerb. */
const BOUNDS = RULES.grid / 2 - 0.4;
const PAINT = {
  rim: { lime: new Color('#5C8F00'), gold: new Color('#D07F00'), shield: new Color('#1F6FE0') },
  face: { lime: new Color(LIME), gold: new Color('#FFC928'), shield: new Color('#9CD0FF') },
};
const SHIELD_BLINK = 1.6;

/** A coin that has come loose. */
interface Loose {
  at: Vector3;
  speed: Vector3;
  spin: Vector3;
  turn: Euler;
  size: number;
  /** Seconds until it lets go. */
  wait: number;
}

function puck(): BufferGeometry {
  const model = new Group();
  const one = clay('#FFFFFF');
  part(cylinder(0.31, 0.31, 0.21, 30), one, {}, model);
  part(torus(0.31, 0.105), one, { turn: [Math.PI / 2, 0, 0] }, model);
  const [mesh] = bake(model).children;
  if (!(mesh instanceof Mesh)) throw new Error('The coin has no shape');
  return mesh.geometry;
}

function instanced(geometry: BufferGeometry, material: Material, shadow: boolean): InstancedMesh {
  const mesh = new InstancedMesh(geometry, material, MAX);
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.castShadow = shadow;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

export function createChain(rng: Rng) {
  const group = new Group();
  const head = new Head();
  head.scale.setScalar(1.08);

  const rims = instanced(puck(), ownClay('#FFFFFF', { rough: 0.35, metal: 0.1 }), true);
  const front = new CircleGeometry(0.3, 28).rotateX(-Math.PI / 2).translate(0, 0.108, 0);
  const print = mergeGeometries([front, front.clone().rotateX(Math.PI)]);
  const symbol = labelTexture('$', {
    color: '#2C3D00',
    background: '#FFFFFF',
    width: 128,
    height: 128,
    size: 104,
  });
  const faces = instanced(print, ownClay('#FFFFFF', { rough: 0.45, map: symbol }), false);
  const rod = capsule(0.085, 0.42)
    .clone()
    .rotateZ(Math.PI / 2);
  const rods = instanced(rod, clay('#2A3310', { rough: 0.35, metal: 0.5 }), true);
  group.add(rims, faces, rods, head);

  const bubble = new Group();
  const glass = ownClay('#6DB8FF', { rough: 0.08, opacity: 0.32 });
  part(sphere(0.86, 30), glass, { scale: [1, 0.86, 1], shadow: false }, bubble);
  const ring = part(
    torus(0.92, 0.05),
    clay('#4DA3FF', { glow: '#4DA3FF', glowStrength: 1.1 }),
    { turn: [Math.PI / 2, 0, 0], shadow: false },
    bubble,
  );
  bubble.visible = false;
  group.add(bubble);

  const spots: Spot[] = Array.from({ length: MAX }, () => ({ x: 0, z: 0, turn: 0 }));
  const headSpot: Spot = { x: 0, z: 0, turn: 0 };
  const loose: Loose[] = [];
  /** Swallowed payments on their way to the tail, by distance from the head in links. */
  const gulps: { at: number; size: number }[] = [];
  const matrix = new Matrix4();
  const quaternion = new Quaternion();
  const flat = new Euler();
  const at = new Vector3();
  const scale = new Vector3();
  const axis = new Vector3();
  const tint = new Color();
  let time = 0;
  /** How many links the shield colour has run down so far, and whether it shows right now. */
  let guard = 0;
  let guarded = false;
  let gold = new Set<number>();

  const sizeOf = (state: State, i: number, progress: number) => {
    const fromTail = state.links.length - 1 - i - (state.grew ? 1 - progress : 0);
    const taper = lerp(0.62, COIN, smoothstep(-0.6, 4.2, fromTail));
    let bulge = 0;
    for (const gulp of gulps) bulge += gulp.size * Math.exp(-(((i - gulp.at) / 0.75) ** 2));
    return { taper, bulge };
  };

  function paint(i: number): void {
    const kind = gold.has(i) ? 'gold' : 'lime';
    const cover = guarded ? clamp(guard - i, 0, 1) : 0;
    rims.setColorAt(i, tint.lerpColors(PAINT.rim[kind], PAINT.rim.shield, cover));
    faces.setColorAt(i, tint.lerpColors(PAINT.face[kind], PAINT.face.shield, cover));
  }

  /** Uses `at` and `quaternion` as set by the caller. */
  function putCoin(slot: number, size: number): void {
    matrix.compose(at, quaternion, scale.setScalar(size));
    rims.setMatrixAt(slot, matrix);
    faces.setMatrixAt(slot, matrix);
  }

  function drawLinked(state: State, progress: number): void {
    const count = state.links.length;
    for (let i = 1; i < count; i++) {
      const spot = spots[i];
      const front = i === 1 ? headSpot : spots[i - 1];
      if (!spot || !front) continue;
      const { taper, bulge } = sizeOf(state, i, progress);
      const size = taper * (1 + bulge * 0.42);
      const sway = reducedMotion() ? 0 : Math.sin(time * 7 - i * 0.9) * 0.018;
      at.set(spot.x, LIE * size + bulge * 0.12 + sway + 0.01, spot.z);
      quaternion.setFromAxisAngle(axis.set(Math.sin(spot.turn), 0, Math.cos(spot.turn)), LEAN);
      putCoin(i - 1, size);

      const dx = front.x - spot.x;
      const dz = front.z - spot.z;
      const length = Math.hypot(dx, dz);
      quaternion.setFromEuler(flat.set(0, Math.atan2(-dz, dx), 0));
      at.set(spot.x + dx / 2, LIE * 0.9, spot.z + dz / 2);
      rods.setMatrixAt(i - 1, matrix.compose(at, quaternion, scale.set(length / 0.59, taper, taper)));
      paint(i - 1);
    }
    rims.count = faces.count = rods.count = count - 1;
  }

  function drawLoose(state: State, dt: number): void {
    loose.forEach((coin, i) => {
      if (coin.wait > 0) coin.wait -= dt;
      else {
        coin.speed.y -= 21 * dt;
        coin.at.addScaledVector(coin.speed, dt);
        if (Math.abs(coin.at.x) > BOUNDS) coin.speed.x = -Math.sign(coin.at.x) * Math.abs(coin.speed.x);
        if (Math.abs(coin.at.z) > BOUNDS) coin.speed.z = -Math.sign(coin.at.z) * Math.abs(coin.speed.z);
        const { x, z } = coin.at;
        const open = state.voids.some((v) => Math.hypot(cellX(v.x) - x, cellZ(v.y) - z) < 0.55);
        const floor = open ? -Infinity : LIE * coin.size;
        if (coin.at.y < floor && coin.speed.y < 0) {
          coin.at.y = floor;
          const bounces = coin.speed.y < -1.6;
          coin.speed.set(coin.speed.x * 0.6, bounces ? coin.speed.y * -0.42 : 0, coin.speed.z * 0.6);
          coin.spin.multiplyScalar(bounces ? 0.55 : 0);
          if (!bounces) coin.turn.set(0, coin.turn.y, 0);
        }
        coin.turn.x += coin.spin.x * dt;
        coin.turn.y += coin.spin.y * dt;
        coin.turn.z += coin.spin.z * dt;
      }
      at.copy(coin.at);
      quaternion.setFromEuler(coin.turn);
      putCoin(i, coin.size);
      paint(i);
    });
    rims.count = faces.count = loose.length;
    rods.count = 0;
  }

  return {
    group,
    head: headSpot,

    reset() {
      loose.length = gulps.length = 0;
      guard = 0;
      head.dizzy = false;
      head.visible = true;
    },

    /** A payment went down: the head bulges and the lump sets off for the tail. */
    swallow(golden: boolean) {
      head.gulp(golden ? 1.5 : 1);
      gulps.push({ at: 0, size: golden ? 1.35 : 1 });
    },

    /** The head has hit something: the links let go one after the other and bounce off across the grid. */
    scatter(state: State) {
      head.dizzy = true;
      head.gulp(1.6);
      if (reducedMotion()) return;
      const pace = Math.min(0.014, 0.45 / state.links.length);
      for (let i = 1; i < state.links.length; i++) {
        const spot = spots[i];
        if (!spot) continue;
        const { taper } = sizeOf(state, i, 1);
        const aim = range(rng, 0, TAU);
        const push = range(rng, 1.2, 3.6);
        loose.push({
          at: new Vector3(spot.x, LIE, spot.z),
          speed: new Vector3(Math.cos(aim) * push, range(rng, 4.5, 8.5), Math.sin(aim) * push),
          spin: new Vector3(range(rng, -11, 11), range(rng, -4, 4), range(rng, -11, 11)),
          turn: new Euler(),
          size: taper,
          wait: i * pace,
        });
      }
    },

    render(prev: State, curr: State, alpha: number, dt: number) {
      time += dt;
      const trail = trailOf(prev, curr, alpha);
      for (const gulp of gulps) gulp.at += dt * 17;
      while ((gulps[0]?.at ?? 0) > curr.links.length + 2) gulps.shift();
      gold = new Set(curr.gold.map((i) => i - 1));

      // The rules stop counting at a crash, so what was left of the shield would blink on for ever.
      const shield = curr.death ? 0 : curr.shield;
      guard = shield > 0 ? guard + dt * 40 : 0;
      guarded = shield > 0 && (shield > SHIELD_BLINK || Math.sin(time * 26) > -0.2);

      pointOn(trail, trail.head, headSpot);
      const falling = curr.death?.cause === 'void' ? clamp((curr.deadFor - 0.11) / 0.3, 0, 1) : 0;
      head.position.set(headSpot.x, 0.34 - falling * falling * 1.3, headSpot.z);
      head.rotation.set(0, headSpot.turn, -falling * 1.1);
      head.visible = falling < 1;
      const prize = curr.golden ?? curr.food ?? curr.shieldItem;
      const gaze = prize
        ? Math.atan2(headSpot.z - cellZ(prize.y), cellX(prize.x) - headSpot.x) - headSpot.turn
        : 0;
      head.update(dt, gaze);

      bubble.visible = guarded;
      if (bubble.visible) {
        bubble.position.set(headSpot.x, 0.38, headSpot.z);
        const pulse = reducedMotion() ? 0 : Math.sin(time * 6);
        bubble.scale.setScalar(1 + pulse * 0.035);
        ring.rotation.set(Math.PI / 2 + pulse * 0.16, Math.cos(time * 3.4) * 0.16, 0);
      }

      if (loose.length > 0) drawLoose(curr, dt);
      else {
        curr.links.forEach((_, i) => {
          const spot = spots[i];
          if (spot) pointOn(trail, linkDistance(curr, trail, i), spot);
        });
        drawLinked(curr, clamp(trail.progress, 0, 1));
      }
      for (const mesh of [rims, faces, rods]) mesh.instanceMatrix.needsUpdate = true;
      for (const mesh of [rims, faces]) if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    },
  };
}
