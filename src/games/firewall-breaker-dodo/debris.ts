import { Color, Group, Matrix4, Quaternion, Vector3 } from 'three/webgpu';
import { clay } from '../../engine/materials.ts';
import { clamp } from '../../engine/math.ts';
import { extruded } from '../../engine/models/shapes.ts';
import { reducedMotion } from '../../engine/motion.ts';
import { createRng, type Rng, random, range } from '../../engine/rng.ts';
import { Batch, BRICK_D, brickPosition } from './bricks.ts';
import { BRICK_W, type Brick, type BrickKind } from './sim.ts';

const DEBRIS: Record<BrickKind, string[]> = {
  L: ['#2ED573', '#8CF2B4', '#1FA65A'],
  A: ['#FFB020', '#FFDB94', '#E08A00'],
  S: ['#FF8C00', '#FFC07A', '#59616E'],
  C: ['#FF4757', '#C9283F', '#AEB7C2'],
  H: ['#4DA3FF', '#BBDDFF', '#2672CC'],
  X: ['#FFD23F', '#24262D', '#FF6A3D'],
};

interface Shard {
  shape: number;
  at: Vector3;
  speed: Vector3;
  axis: Vector3;
  spin: number;
  size: Vector3;
  color: Color;
  age: number;
  life: number;
}

/** Splits the unit square into twelve uneven triangles, each given by its middle and its corners around it. */
function fragments(rng: Rng): { x: number; y: number; points: [number, number][] }[] {
  const [cols, rows] = [3, 2];
  const grid = (c: number, r: number): [number, number] => [
    c / cols - 0.5 + (c > 0 && c < cols ? range(rng, -0.09, 0.09) : 0),
    r / rows - 0.5 + (r > 0 && r < rows ? range(rng, -0.12, 0.12) : 0),
  ];
  const points = Array.from({ length: rows + 1 }, (_, r) =>
    Array.from({ length: cols + 1 }, (_, c) => grid(c, r)),
  );
  const at = (c: number, r: number) => points[r]?.[c] ?? [0, 0];
  const out: { x: number; y: number; points: [number, number][] }[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const [a, b, d, e] = [at(c, r), at(c + 1, r), at(c + 1, r + 1), at(c, r + 1)];
      const halves =
        (r + c) % 2
          ? [
              [a, b, d],
              [a, d, e],
            ]
          : [
              [a, b, e],
              [b, d, e],
            ];
      for (const corners of halves) {
        const x = corners.reduce((sum, p) => sum + (p[0] ?? 0), 0) / 3;
        const y = corners.reduce((sum, p) => sum + (p[1] ?? 0), 0) / 3;
        out.push({ x, y, points: corners.map((p) => [(p[0] ?? 0) - x, (p[1] ?? 0) - y]) });
      }
    }
  }
  return out;
}

export interface Blow {
  colors: string[];
  /** Units per second away from the middle of the brick. */
  force: number;
  /** Thickness of the pieces. */
  depth: number;
}

const MAX_SHARDS = 420;
const GRAVITY = 15;

/** Broken bricks. The pieces start exactly where they sat in the brick, then fly at the camera and fall. */
export class Debris extends Group {
  private readonly rng = createRng(99);
  private readonly shapes = fragments(createRng(21));
  private readonly batches: Batch[];
  private readonly live: Shard[] = [];
  private readonly spare: Shard[] = [];
  private readonly turn = new Quaternion();
  private readonly size = new Vector3();
  private readonly placed = new Matrix4();

  constructor() {
    super();
    const material = clay('#FFFFFF', { rough: 0.14, flat: true });
    this.batches = this.shapes.map(
      (shape, i) =>
        new Batch(extruded(`fragment ${i}`, shape.points, 1, 0), material, Math.ceil(MAX_SHARDS / 10)),
    );
    this.add(...this.batches);
  }

  break(brick: Brick, force: number): void {
    this.shatter(brick, { colors: DEBRIS[brick.kind], force, depth: BRICK_D * 0.6 });
  }

  shatter(brick: Brick, blow: Blow): void {
    if (reducedMotion()) return;
    const { rng } = this;
    const middle = brickPosition(brick.x, brick);
    this.shapes.forEach((shape, i) => {
      if (this.live.length >= MAX_SHARDS) this.spare.push(...this.live.splice(0, 1));
      const shard = this.spare.pop() ?? {
        shape: 0,
        at: new Vector3(),
        speed: new Vector3(),
        axis: new Vector3(),
        spin: 0,
        size: new Vector3(),
        color: new Color(),
        age: 0,
        life: 1,
      };
      shard.shape = i;
      shard.at.set(middle.x + shape.x * BRICK_W, middle.y + shape.y * brick.h, middle.z + 0.1);
      shard.speed.set(
        shape.x * blow.force * 2 + range(rng, -0.8, 0.8),
        shape.y * blow.force * 1.6 + range(rng, 0.4, 2.2),
        range(rng, 1.4, 4.4) * (0.6 + blow.force * 0.12),
      );
      shard.axis.set(range(rng, -1, 1), range(rng, -1, 1), range(rng, -0.4, 0.4)).normalize();
      shard.spin = range(rng, 5, 13);
      shard.size.set(BRICK_W, brick.h, blow.depth * range(rng, 0.5, 1));
      shard.color.set(blow.colors[i % blow.colors.length] ?? '#FFFFFF');
      shard.age = 0;
      shard.life = 0.75 + random(rng) * 0.45;
      this.live.push(shard);
    });
  }

  update(dt: number): void {
    for (const batch of this.batches) batch.reset();
    for (let i = this.live.length - 1; i >= 0; i--) {
      const shard = this.live[i];
      if (!shard) continue;
      shard.age += dt;
      if (shard.age >= shard.life) {
        this.live.splice(i, 1);
        this.spare.push(shard);
        continue;
      }
      shard.speed.y -= GRAVITY * dt;
      shard.at.addScaledVector(shard.speed, dt);
      this.turn.setFromAxisAngle(shard.axis, shard.age * shard.spin);
      const fade = 1 - clamp((shard.age / shard.life - 0.45) / 0.55, 0, 1) ** 2;
      this.size.copy(shard.size).multiplyScalar(fade);
      this.placed.compose(shard.at, this.turn, this.size);
      this.batches[shard.shape]?.put(this.placed, shard.color);
    }
    for (const batch of this.batches) batch.commit();
  }
}
