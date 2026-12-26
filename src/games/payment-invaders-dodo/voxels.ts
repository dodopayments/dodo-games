import { attribute, uniform } from 'three/tsl';
import {
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Float32BufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshStandardNodeMaterial,
  Quaternion,
  Vector3,
} from 'three/webgpu';
import { clamp } from '../../engine/math.ts';
import { reducedMotion } from '../../engine/motion.ts';
import { type Rng, random, range } from '../../engine/rng.ts';

/** What one letter of a drawing stands for: its colour and the layers it fills, back to front. */
export interface Paint {
  color: string;
  /** Colour of the layers behind the front one. */
  side?: string;
  from: number;
  to: number;
  glow?: number;
}

/** One cube of a sculpture, on a grid centred on the origin, facing +z. */
export interface Cell {
  x: number;
  y: number;
  z: number;
  color: Color;
  glow: number;
}

/**
 * Reads a drawing: rows from the top, split by spaces, where each row is the left half plus the middle
 * column and is mirrored to the right. A dot is empty.
 */
export function sculpt(drawing: string, paints: Record<string, Paint>): Cell[] {
  const rows = drawing.trim().split(/\s+/);
  const cells: Cell[] = [];
  rows.forEach((row, r) => {
    [...row].forEach((letter, c) => {
      const paint = paints[letter];
      if (!paint) return;
      const x = c - row.length + 1;
      for (let z = paint.from; z <= paint.to; z++) {
        const color = new Color(z === paint.to ? paint.color : (paint.side ?? paint.color));
        const cell = { y: (rows.length - 1) / 2 - r, z, color, glow: z === paint.to ? (paint.glow ?? 0) : 0 };
        cells.push({ x, ...cell });
        if (x !== 0) cells.push({ x: -x, ...cell });
      }
    });
  });
  return cells;
}

const BEVEL = 0.09;
type Point = [number, number, number];

/**
 * Melts cubes with bevelled edges into one mesh. Faces between two cubes are left out, unless the sculpture
 * will lose cubes one by one (`loose`).
 */
export function voxelGeometry(cells: Cell[], loose = false): BufferGeometry {
  const filled = new Set(loose ? [] : cells.map(({ x, y, z }) => `${x} ${y} ${z}`));
  const position: number[] = [];
  const normal: number[] = [];
  const color: number[] = [];
  const glow: number[] = [];
  const [a, b, c, n] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  const edge = 0.5 - BEVEL;

  for (const cell of cells) {
    const hidden = (axis: number, sign: number) => {
      const at: Point = [cell.x, cell.y, cell.z];
      at[axis] = (at[axis] ?? 0) + sign;
      return filled.has(at.join(' '));
    };
    const triangle = (p: Point, q: Point, r: Point, out: Point) => {
      n.set(...out).normalize();
      a.set(...p);
      b.set(...q).sub(a);
      c.set(...r).sub(a);
      const order = b.cross(c).dot(n) > 0 ? [p, q, r] : [p, r, q];
      for (const [x = 0, y = 0, z = 0] of order) {
        position.push(cell.x + x, cell.y + y, cell.z + z);
        normal.push(n.x, n.y, n.z);
        color.push(cell.color.r, cell.color.g, cell.color.b);
        glow.push(cell.glow);
      }
    };
    /** Point given by one value for each axis, whichever order the axes come in. */
    const point = (values: [axis: number, value: number][]): Point => {
      const p: Point = [0, 0, 0];
      for (const [axis, value] of values) p[axis] = value;
      return p;
    };
    const quad = (corner: (s: number, t: number) => Point, out: Point) => {
      triangle(corner(-1, -1), corner(1, -1), corner(1, 1), out);
      triangle(corner(-1, -1), corner(1, 1), corner(-1, 1), out);
    };

    for (let axis = 0; axis < 3; axis++) {
      const u = (axis + 1) % 3;
      const v = (axis + 2) % 3;
      for (const s of [-1, 1]) {
        if (!hidden(axis, s)) {
          quad(
            (i, j) =>
              point([
                [axis, s * 0.5],
                [u, i * edge],
                [v, j * edge],
              ]),
            point([[axis, s]]),
          );
        }
        for (const t of [-1, 1]) {
          if (hidden(axis, s) && hidden(u, t)) continue;
          quad(
            (i, j) =>
              point([
                [axis, s * (i < 0 ? 0.5 : edge)],
                [u, t * (i < 0 ? edge : 0.5)],
                [v, j * edge],
              ]),
            point([
              [axis, s],
              [u, t],
            ]),
          );
        }
      }
    }
    for (let i = 0; i < 8; i++) {
      const [x, y, z] = [i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1];
      if (hidden(0, x) && hidden(1, y) && hidden(2, z)) continue;
      triangle(
        [x * 0.5, y * edge, z * edge],
        [x * edge, y * 0.5, z * edge],
        [x * edge, y * edge, z * 0.5],
        [x, y, z],
      );
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(color, 3));
  geometry.setAttribute('glow', new Float32BufferAttribute(glow, 1));
  return geometry;
}

/** Vertices of one cube that has no neighbours: 6 faces, 12 edges, 8 corners. */
export const LOOSE_CUBE = 6 * 6 + 12 * 6 + 8 * 3;

/** Colour and glow come with the cubes. `gain` turns the glowing ones up, `flash` lights all of them. */
export function voxelSkin() {
  const gain = uniform(1);
  const flash = uniform(0);
  const material = new MeshStandardNodeMaterial({ roughness: 0.5, vertexColors: true });
  const light = attribute<'float'>('glow', 'float').mul(gain).add(flash);
  material.emissiveNode = attribute<'vec3'>('color', 'vec3').mul(light);
  return { material, gain, flash };
}

const shared = voxelSkin().material;

/** Many copies of one geometry, laid out again every frame. */
export class Batch extends InstancedMesh {
  constructor(geometry: BufferGeometry, capacity: number) {
    super(geometry, shared, capacity);
    this.instanceMatrix.setUsage(DynamicDrawUsage);
    this.setColorAt(0, new Color(1, 1, 1));
    this.instanceColor?.setUsage(DynamicDrawUsage);
    this.frustumCulled = false;
    this.castShadow = this.receiveShadow = true;
    this.count = 0;
  }

  begin(): void {
    this.count = 0;
  }

  put(matrix: Matrix4, color: Color): void {
    this.setMatrixAt(this.count, matrix);
    this.setColorAt(this.count, color);
    this.count++;
  }

  end(): void {
    this.visible = this.count > 0;
    this.instanceMatrix.needsUpdate = true;
    if (this.instanceColor) this.instanceColor.needsUpdate = true;
  }
}

interface Piece {
  at: Vector3;
  speed: Vector3;
  axis: Vector3;
  turn: number;
  spin: number;
  size: number;
  color: Color;
  age: number;
  life: number;
}

export interface Blast {
  /** World units per second away from the middle. */
  force: number;
  /** Extra speed every piece gets, in the direction the bolt was going. */
  push: Vector3;
  life: number;
  /** Fly one piece for every so many cubes. */
  every?: number;
}

const MAX_PIECES = 1400;
const WHITE = new Color(1, 1, 1);

/** Cubes that used to be a ship. Each one starts exactly where it sat in the sculpture. */
export class Debris extends Batch {
  private readonly pieces: Piece[] = [];
  private readonly rng: Rng;
  private readonly center = new Vector3();
  private readonly placed = new Matrix4();
  private readonly turn = new Quaternion();
  private readonly scaled = new Vector3();

  constructor(rng: Rng) {
    const cube: Cell = { x: 0, y: 0, z: 0, color: WHITE, glow: 0.12 };
    super(voxelGeometry([cube]), MAX_PIECES);
    this.rng = rng;
  }

  /** `model` places the grid of `cells` in the world. */
  burst(cells: Cell[], model: Matrix4, blast: Blast): void {
    if (reducedMotion()) return;
    const { rng, center } = this;
    center.setFromMatrixPosition(model);
    const size = model.getMaxScaleOnAxis();
    for (let i = 0; i < cells.length; i += blast.every ?? 1) {
      const cell = cells[i];
      if (!cell) continue;
      if (this.pieces.length >= MAX_PIECES) this.pieces.shift();
      const at = new Vector3(cell.x, cell.y, cell.z).applyMatrix4(model);
      const speed = at
        .clone()
        .sub(center)
        .normalize()
        .multiplyScalar(blast.force * range(rng, 0.35, 1))
        .addScaledVector(blast.push, range(rng, 0.4, 1));
      speed.y += blast.force * range(rng, 0, 0.7);
      const axis = new Vector3(random(rng) - 0.5, random(rng) - 0.5, random(rng) - 0.5).normalize();
      const life = blast.life * range(rng, 0.55, 1.1);
      const spin = range(rng, -11, 11);
      this.pieces.push({ at, speed, axis, turn: 0, spin, size, color: cell.color, age: 0, life });
    }
  }

  update(dt: number): void {
    const slow = Math.exp(-1.5 * dt);
    this.begin();
    let kept = 0;
    for (const piece of this.pieces) {
      piece.age += dt;
      if (piece.age >= piece.life) continue;
      this.pieces[kept++] = piece;
      piece.speed.multiplyScalar(slow);
      piece.speed.y -= 5 * dt;
      piece.at.addScaledVector(piece.speed, dt);
      piece.turn += piece.spin * dt;
      const size = piece.size * clamp((1 - piece.age / piece.life) * 2.4, 0, 1);
      this.turn.setFromAxisAngle(piece.axis, piece.turn);
      this.placed.compose(piece.at, this.turn, this.scaled.setScalar(size));
      this.put(this.placed, piece.color);
    }
    this.pieces.length = kept;
    this.end();
  }

  clearPieces(): void {
    this.pieces.length = 0;
  }
}
