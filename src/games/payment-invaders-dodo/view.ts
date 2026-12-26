import { dot, float, normalView, positionViewDirection, pow, vec3 } from 'three/tsl';
import {
  Box3,
  Color,
  DirectionalLight,
  Euler,
  Group,
  Matrix4,
  Mesh,
  MeshBasicNodeMaterial,
  Quaternion,
  Vector3,
} from 'three/webgpu';
import { approach, clamp, lerp } from '../../engine/math.ts';
import { sphere } from '../../engine/models/shapes.ts';
import { reducedMotion } from '../../engine/motion.ts';
import { Pool } from '../../engine/pool.ts';
import { pointerOnPlane, toScreen } from '../../engine/project.ts';
import type { GameContext } from '../../engine/runtime.ts';
import { Bosses } from './bosses.ts';
import { Gateway } from './gateway.ts';
import { Guides } from './guides.ts';
import { Fleet, HOVER } from './invaders.ts';
import { createOrbit } from './orbit.ts';
import { Plane, UNIT } from './plane.ts';
import { Ship } from './ship.ts';
import {
  BOLT,
  type Enemy,
  FIELD,
  PICKUP,
  type Pickup,
  type PickupKind,
  RULES,
  SHIP,
  SHOT,
  SPREAD_BOLT,
  type State,
} from './sim.ts';
import { Batch, Debris, type Paint, sculpt, voxelGeometry } from './voxels.ts';

const UP = new Vector3(0, 1, 0);
/** A long lens: the far ranks stay nearly as large as the near ones. */
const LENS = 24;
const WHITE = new Color(1, 1, 1);

export const PICKUP_COLOR: Record<PickupKind, string> = {
  ssl: '#5FF0A0',
  encryption: '#8CCBFF',
  compliance: '#FFD23F',
  life: '#FF7A92',
};

const pickupPaint = (color: string, side: string): Record<string, Paint> => ({
  o: { color, side, from: -1, to: 1, glow: 0.22 },
  w: { color: '#FFFFFF', side, from: -1, to: 1, glow: 0.3 },
  x: { color: side, from: -1, to: 0 },
});

/** Pixel icons: a padlock, a key, a star and a heart. */
const PICKUP_CELLS = {
  ssl: sculpt('..ooo .o... .o... ooooo owwww owwwx owwwx owwww ooooo', pickupPaint('#2EDC82', '#12874A')),
  encryption: sculpt(
    '..ooo .oo.. .oo.. ..ooo ....o ....o ...oo ....o ...oo',
    pickupPaint('#BFE4FF', '#3D7FE0'),
  ),
  compliance: sculpt(
    '....o ....o ...oo ooooo .oooo ..ooo ..ooo .oo.. .o...',
    pickupPaint('#FFD23F', '#C98A00'),
  ),
  life: sculpt('.oo.. owwo. owooo ooooo ooooo .oooo ..ooo ...oo ....o', pickupPaint('#FF5C7A', '#B0203F')),
} satisfies Record<PickupKind, unknown>;

/** Glass ball that says "catch me", the same for every power-up. */
function capsuleMaterial(): MeshBasicNodeMaterial {
  const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
  const edge = pow(float(1).sub(dot(normalView, positionViewDirection).abs()), 2.2);
  material.colorNode = vec3(0.86, 1, 0.55);
  material.opacityNode = edge.mul(0.95).add(0.06);
  return material;
}

export function createView(ctx: GameContext) {
  const { stage } = ctx;
  const { scene } = stage;
  stage.camera.fov = LENS;
  stage.camera.updateProjectionMatrix();
  const plane = new Plane();
  const orbit = createOrbit(ctx);
  const gateway = new Gateway();
  const guides = new Guides(plane);
  const fleet = new Fleet(plane);
  const bosses = new Bosses(plane);
  const ship = new Ship();
  const debris = new Debris(ctx.rng);
  scene.add(gateway, guides, fleet, bosses, ship, debris);

  // Blue light off the edge of the Earth, from behind the ranks.
  const earthshine = new DirectionalLight('#6FB6FF', 2.1);
  earthshine.position.set(4, -3, -16);
  scene.add(earthshine);

  const bolts = new Batch(
    voxelGeometry(
      sculpt('o o o o o', { o: { color: '#D8FF6B', side: '#C6FE1E', from: 0, to: 0, glow: 1.5 } }),
    ),
    90,
  );
  const spreads = new Batch(
    voxelGeometry(sculpt('o o o', { o: { color: '#FFB35C', side: '#FF8A1F', from: 0, to: 0, glow: 1.6 } })),
    60,
  );
  const shots = new Batch(
    voxelGeometry(
      sculpt('.o ow .o', {
        o: { color: '#FF3B4E', from: 0, to: 0, glow: 1.5 },
        w: { color: '#FFE1D6', side: '#FF3B4E', from: -1, to: 1, glow: 1.5 },
      }),
    ),
    120,
  );
  for (const batch of [bolts, spreads, shots]) batch.castShadow = batch.receiveShadow = false;
  scene.add(bolts, spreads, shots);

  const glass = capsuleMaterial();
  const icons = Object.fromEntries(
    Object.entries(PICKUP_CELLS).map(([kind, cells]) => [kind, voxelGeometry(cells)]),
  );
  const pickups = new Pool<Pickup, Group>(
    ({ kind }) => {
      const g = new Group();
      const icon = new Mesh(icons[kind], bolts.material);
      icon.scale.setScalar(0.095);
      g.add(icon, new Mesh(sphere(0.62, 28), glass));
      return g;
    },
    ({ kind }) => kind,
  );
  scene.add(pickups);

  const box = new Box3();
  const at = new Vector3();
  const matrix = new Matrix4();
  const turn = new Quaternion();
  const angles = new Euler();
  const size = new Vector3();
  let time = 0;
  let speed = 0;
  let small = 1;

  function drawBolts(prev: State, curr: State, alpha: number): void {
    bolts.begin();
    spreads.begin();
    shots.begin();
    const before = new Map([...prev.bolts, ...prev.shots].map((b) => [b.id, b]));
    for (const bolt of curr.bolts) {
      const old = before.get(bolt.id) ?? { x: bolt.x - bolt.vx, y: bolt.y - bolt.vy };
      const { w, h } = bolt.spread ? SPREAD_BOLT : BOLT;
      plane.place(at, lerp(old.x, bolt.x, alpha) + w / 2, HOVER * 0.8, lerp(old.y, bolt.y, alpha) + h / 2);
      turn.setFromEuler(angles.set(-Math.PI / 2, 0, Math.atan2(-bolt.vx, -bolt.vy * plane.depth), 'YXZ'));
      const cube = (bolt.spread ? 0.17 : 0.13) * lerp(1, small, 0.6);
      matrix.compose(at, turn, size.set(cube, cube * 1.25 * plane.depth, cube));
      (bolt.spread ? spreads : bolts).put(matrix, WHITE);
    }
    for (const shot of curr.shots) {
      const old = before.get(shot.id) ?? shot;
      const y = lerp(old.y, shot.y, alpha) + SHOT / 2;
      plane.place(at, lerp(old.x, shot.x, alpha) + SHOT / 2, HOVER * 0.8, y);
      const spin = reducedMotion() ? 0 : time * 7 + shot.id;
      turn.setFromEuler(angles.set(spin * 0.6, spin, 0));
      matrix.compose(at, turn, size.setScalar(lerp(0.13, 0.17, clamp(y / SHIP.y, 0, 1)) * small));
      shots.put(matrix, WHITE);
    }
    bolts.end();
    spreads.end();
    shots.end();
  }

  return {
    plane,

    /** Runs again when the boss bar comes or goes, because that changes the height of the HUD. */
    layout(state: State): void {
      const { width, height } = stage.viewport;
      const portrait = height > width;
      const menu = ctx.phase === 'menu';
      plane.depth = !portrait ? 1.28 : menu ? 1.75 : 2.6;
      small = portrait ? 1.35 : 1;
      fleet.boost = portrait ? 1.24 : 1;
      bosses.boost = portrait ? 1.2 : 1;
      ship.boost = portrait ? 1.35 : 1.12;
      gateway.layout(plane);
      const pitch = ((menu ? 24 : portrait ? 47 : 42) * Math.PI) / 180;
      fleet.lean = pitch * 0.62;
      bosses.lean = pitch * 0.5;
      if (menu) {
        box.min.set(-6.5, -0.4, plane.z(210));
        box.max.set(6.5, 1.6, plane.z(FIELD.h) + 1);
        stage.fit(box, new Vector3(0.12, Math.tan(pitch), 1));
      } else {
        box.min.set(plane.x(0) - 0.2, 0, plane.z(48));
        const tall = state.enemies.some((e) => e.kind === 'boss') ? 2.9 : 1.3;
        box.max.set(plane.x(FIELD.w) + 0.2, tall, plane.z(SHIP.y + SHIP.h + 22));
        stage.fit(box, new Vector3(0, Math.tan(pitch), 1));
      }
      orbit.aim(pitch, menu ? 0.3 : portrait ? 0.23 : 0.135);
      stage.shadowArea(new Vector3(0, 0, plane.z(330)), 13 * Math.max(1, plane.depth * 0.8));
    },

    render(prev: State, curr: State, alpha: number, dt: number): void {
      time += dt;
      const x = lerp(prev.ship.x, curr.ship.x, alpha);
      speed = approach(speed, (curr.ship.x - prev.ship.x) / RULES.shipSpeed, 18, dt);
      plane.place(ship.position, x + SHIP.w / 2, 0, SHIP.y + SHIP.h / 2);
      orbit.update(dt, plane.x(x + SHIP.w / 2) * -0.0016);
      gateway.render(curr.lives, time, dt);
      guides.render(prev, curr, alpha, time);
      fleet.render(prev, curr, alpha, time, dt);
      bosses.render(prev, curr, alpha, time, dt);
      ship.render(curr, speed, time, dt);
      debris.update(dt);
      drawBolts(prev, curr, alpha);
      pickups.sync(prev.pickups, curr.pickups, (object, p, before) => {
        plane.place(object.position, p.x + PICKUP / 2, 0.75, lerp(before.y, p.y, alpha) + PICKUP / 2);
        const sway = reducedMotion() ? 0 : Math.sin(time * 3 + p.id);
        object.rotation.set(-0.5, sway * 0.6, 0);
        object.scale.setScalar((1 + sway * 0.05) * lerp(1, small, 0.7));
      });
    },

    /** A new run: everything back in place, with the first ranks flying in. */
    reset(): void {
      ship.reset();
      debris.clearPieces();
      fleet.arrive();
      bosses.arrive();
    },
    arrive(): void {
      fleet.arrive();
      bosses.arrive();
    },
    drop: () => fleet.drop(),
    fired: (kick: number) => ship.fired(kick),
    absorbed: () => ship.absorbed(),
    bounced: (id: number) => fleet.hit(id),

    /** Knocks cubes off a boss, or the hat off a fraudster. */
    grazed(state: State, id: number): void {
      const enemy = state.enemies.find((e) => e.id === id);
      if (!enemy) return;
      const push = new Vector3(0, 2.5, -2);
      if (enemy.kind === 'boss') {
        for (const { cells, model } of bosses.hit(state, enemy.health)) {
          debris.burst(cells, model, { force: 4.5, push, life: 0.9 });
        }
        return;
      }
      fleet.hit(id);
      const wreck = fleet.wreck(enemy, state);
      if (wreck) debris.burst(wreck.cells, wreck.model, { force: 3, push, life: 0.6, every: 9 });
    },

    broken(state: State, enemy: Enemy): void {
      if (enemy.kind === 'boss') {
        for (const { cells, model } of bosses.wreck(state)) {
          debris.burst(cells, model, { force: 10, push: new Vector3(0, 3, 0), life: 1.9, every: 2 });
        }
        return;
      }
      const wreck = fleet.wreck(enemy, state);
      if (!wreck) return;
      debris.burst(wreck.cells, wreck.model, { force: 4.6, push: new Vector3(0, 0.6, -5), life: 1 });
    },

    crashed: () => ship.wreck(),

    /** World position of a spot on the field, `up` units above the plane. */
    spot: (px: number, py: number, up = HOVER) => plane.place(new Vector3(), px, up, py),
    shipSpot: (state: State, up = 0.6) =>
      plane.place(new Vector3(), state.ship.x + SHIP.w / 2, up, SHIP.y + SHIP.h / 2),
    gateSpot: (life: number) => gateway.gateAt(life, new Vector3()),
    /** Field position under a pointer, as if it were level with the ship. Moving up or down makes no difference. */
    fieldX(x: number): number | null {
      const { y } = toScreen(stage, plane.place(at, FIELD.w / 2, 0, SHIP.y + SHIP.h / 2));
      const point = pointerOnPlane(stage, x, y, UP);
      return point && point.x * UNIT + FIELD.w / 2;
    },
    onScreen: (px: number, py: number) => toScreen(stage, plane.place(at, px, 0, py)),
  };
}
