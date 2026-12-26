import { instancedDynamicBufferAttribute, smoothstep, uv } from 'three/tsl';
import {
  Color,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshBasicNodeMaterial,
  type Node,
  PlaneGeometry,
} from 'three/webgpu';
import { LIME } from '../../engine/materials.ts';
import { clamp, smoothstep as ease, lerp } from '../../engine/math.ts';
import { reducedMotion } from '../../engine/motion.ts';
import { type Plane, UNIT } from './plane.ts';
import { BOLT, ENEMIES, type Enemy, FIELD, RULES, SHIP, SHOT, type State } from './sim.ts';

type Shape = (across: Node<'float'>, along: Node<'float'>) => Node<'float'>;

const SHAPES = {
  /** Solid with soft edges. */
  dash: (x, y) => smoothstep(1, 0.6, x.abs()).mul(smoothstep(1, 0.8, y.abs())),
  /** Fades out towards the camera. */
  trail: (x, y) => smoothstep(1, 0.3, x.abs()).mul(y.mul(0.5).add(0.5)),
  pool: (x, y) => smoothstep(1, 0.15, x.mul(x).add(y.mul(y)).sqrt()),
  ring: (x, y) => {
    const r = x.mul(x).add(y.mul(y)).sqrt();
    return smoothstep(0.66, 0.76, r).mul(smoothstep(0.98, 0.88, r));
  },
} satisfies Record<string, Shape>;

const flat = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

/** Soft marks lying on the plane, each with its own colour and strength. */
class Marks extends InstancedMesh {
  private readonly rgba: InstancedBufferAttribute;
  private readonly spot = new Matrix4();

  constructor(shape: Shape, capacity: number) {
    const rgba = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    rgba.setUsage(DynamicDrawUsage);
    const paint = instancedDynamicBufferAttribute<'vec4'>(rgba, 'vec4');
    const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
    const at = uv().mul(2).sub(1);
    material.colorNode = paint.xyz;
    material.opacityNode = paint.w.mul(shape(at.x, at.y));
    super(flat, material, capacity);
    this.rgba = rgba;
    this.instanceMatrix.setUsage(DynamicDrawUsage);
    this.frustumCulled = false;
    this.count = 0;
  }

  put(x: number, z: number, width: number, length: number, color: Color, alpha: number, slant = 0): void {
    if (alpha <= 0.004 || this.count >= this.instanceMatrix.count) return;
    // Slanted marks lean over sideways instead of turning, which keeps their ends square to the ranks.
    this.spot.set(width, 0, slant * length, x, 0, 1, 0, 0.02, 0, 0, length, z, 0, 0, 0, 1);
    this.setMatrixAt(this.count, this.spot);
    this.rgba.setXYZW(this.count, color.r, color.g, color.b, alpha);
    this.count++;
  }

  end(): void {
    this.visible = this.count > 0;
    this.instanceMatrix.needsUpdate = this.rgba.needsUpdate = true;
  }
}

const AIM = new Color(LIME);
const DANGER = new Color('#FF3B4E');
const CALM = new Color('#BFE0FF');
const SHADE = new Color('#04123C');

/** The invader a laser fired right now would meet, given how the ranks are moving. */
export function inSights(state: State): Enemy | undefined {
  const left = state.ship.x + SHIP.w / 2 - BOLT.w / 2;
  const { direction, speed } = state.march;
  return state.enemies.findLast((e) => {
    const { w, h } = ENEMIES[e.kind];
    const x = e.x + ((direction * speed) / RULES.boltSpeed) * Math.max(0, SHIP.y - e.y - h);
    return left + BOLT.w > x && left < x + w;
  });
}

/** 0 while the ranks are far away, 1 when they are about to reach the line. */
export const threat = (state: State) =>
  state.enemies.reduce((most, e) => Math.max(most, ease(330, 500, e.y + ENEMIES[e.kind].h)), 0);

/** Everything drawn on the plane itself: where a shot will go, what is coming, and the line to hold. */
export class Guides extends Group {
  private readonly dashes = new Marks(SHAPES.dash, 160);
  private readonly trails = new Marks(SHAPES.trail, 80);
  private readonly pools = new Marks(SHAPES.pool, 200);
  private readonly rings = new Marks(SHAPES.ring, 24);
  private readonly plane: Plane;
  private readonly mixed = new Color();

  constructor(plane: Plane) {
    super();
    this.plane = plane;
    this.pools.renderOrder = 1;
    this.trails.renderOrder = this.dashes.renderOrder = 2;
    this.rings.renderOrder = 3;
    this.add(this.dashes, this.trails, this.pools, this.rings);
  }

  render(prev: State, curr: State, alpha: number, time: number): void {
    const { dashes, trails, pools, rings, plane } = this;
    dashes.count = trails.count = pools.count = rings.count = 0;
    const pulse = reducedMotion() ? 0.75 : 0.6 + Math.sin(time * 9) * 0.4;
    const shipX = plane.x(lerp(prev.ship.x, curr.ship.x, alpha) + SHIP.w / 2);
    const play = curr.phase === 'play';
    /** Nothing is drawn past the ship: what gets that far has missed. */
    const end = plane.z(SHIP.y + SHIP.h);

    this.field(pulse, threat(curr));
    if (play) this.sights(curr, shipX, time);
    pools.put(shipX, plane.z(SHIP.y + SHIP.h / 2), 2.3, 1.9, SHADE, play ? 0.5 : 0);

    for (const enemy of curr.enemies) {
      const { w, h } = ENEMIES[enemy.kind];
      const x = plane.x(enemy.x + w / 2);
      const z = plane.z(enemy.y + h / 2);
      const near = ease(330, 480, enemy.y + h);
      const wide = (w / UNIT) * 1.7;
      pools.put(x, z, wide, wide * 0.8, SHADE, 0.34);
      pools.put(x, z + 0.2, wide * 1.35, wide * 1.2, DANGER, near * (0.35 + pulse * 0.45));
    }
    for (const pickup of curr.pickups) {
      const x = plane.x(pickup.x + 15);
      const z = plane.z(pickup.y + 15);
      const ahead = Math.min(3.2 * plane.depth, end - z);
      if (ahead > 0) trails.put(x, z + ahead / 2, 0.5, ahead, AIM, 0.4);
      rings.put(x, z, 1.25 + pulse * 0.2, 1.25 + pulse * 0.2, AIM, 0.75);
    }
    const before = new Map(prev.shots.map((s) => [s.id, s]));
    for (const shot of curr.shots) {
      const old = before.get(shot.id) ?? shot;
      const py = lerp(old.y, shot.y, alpha) + SHOT / 2;
      const px = lerp(old.x, shot.x, alpha) + SHOT / 2;
      const near = ease(120, 460, py);
      const length = Math.min(lerp(1.6, 3.4, near) * plane.depth, end - plane.z(py));
      if (length <= 0) continue;
      const slant = shot.vx / shot.vy / plane.depth;
      trails.put(
        plane.x(px) + (slant * length) / 2,
        plane.z(py) + length / 2,
        lerp(0.16, 0.42, near),
        length,
        DANGER,
        lerp(0.35, 0.85, near),
        slant,
      );
      // Where it will cross the ship's path.
      const left = SHIP.y + SHIP.h / 2 - py;
      if (left < 0 || left > 260) continue;
      const lands = plane.x(px + (shot.vx / shot.vy) * left);
      const close = 1 - left / 260;
      const size = lerp(1.7, 0.8, close);
      rings.put(lands, plane.z(SHIP.y + SHIP.h / 2), size, size * 0.9, DANGER, 0.25 + close * 0.75);
    }
    for (const marks of [dashes, trails, pools, rings]) marks.end();
  }

  /** Tick marks that show the plane, and the line the ranks must not reach. */
  private field(pulse: number, danger: number): void {
    const { dashes, plane } = this;
    for (let row = 0; row < 6; row++) {
      for (let col = 1; col < 8; col++) {
        const [x, z] = [plane.x(col * 100), plane.z(row * 100)];
        dashes.put(x, z, 0.34, 0.05, CALM, 0.3);
        dashes.put(x, z, 0.05, 0.34, CALM, 0.3);
      }
    }
    const color = this.mixed.lerpColors(CALM, DANGER, danger);
    const strength = lerp(0.42, 0.6 + pulse * 0.4, danger);
    for (let i = 0; i < 20; i++) {
      const x = plane.x((i + 0.5) * (FIELD.w / 20));
      dashes.put(x, plane.z(SHIP.y), 0.66, lerp(0.07, 0.16, danger), color, strength);
    }
  }

  /** A dashed line up the lane of the ship, with a ring on whatever a laser would hit. */
  private sights(state: State, shipX: number, time: number): void {
    const { dashes, rings, plane } = this;
    const enemy = inSights(state);
    const { w, h } = enemy ? ENEMIES[enemy.kind] : { w: 0, h: 0 };
    const from = plane.z(SHIP.y) - 0.9;
    const to = enemy ? plane.z(enemy.y + h) - 0.1 : plane.z(0);
    const gap = 0.92;
    const flow = reducedMotion() ? 0 : (time * 2.4) % gap;
    for (let z = from - flow; z > to; z -= gap) {
      const along = clamp((from - z) / Math.max(1, from - to), 0, 1);
      dashes.put(shipX, z, 0.1, 0.44, AIM, (enemy ? 0.8 : 0.42) * (1 - along * 0.45));
    }
    if (!enemy) return;
    const size = (w / UNIT) * 1.75;
    rings.put(plane.x(enemy.x + w / 2), plane.z(enemy.y + h / 2), size, size, AIM, 0.95);
  }
}
