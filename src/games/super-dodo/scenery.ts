import {
  Box3,
  type BufferGeometry,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  type Material,
  Matrix4,
  Mesh,
  type MeshStandardNodeMaterial,
  RepeatWrapping,
  Vector3,
} from 'three/webgpu';
import { drawnTexture, labelTexture } from '../../engine/labels.ts';
import { clay, INK, LIME, ownClay } from '../../engine/materials.ts';
import { bake, cylinder, part, roundedBox } from '../../engine/models/shapes.ts';
import type { Look } from '../../engine/stage.ts';
import type { Level } from './levels.ts';

/** What the camera shows of the plane the dodo runs in. */
export interface Sight {
  x: number;
  y: number;
  /** Half the width of the picture. */
  half: number;
  /** From the camera to the plane. */
  distance: number;
  time: number;
}

/** How far the camera stands from the lane on a wide screen. */
export const REACH = 15;

/** One of the three places, drawn. `decks` are the models that the view moves along with the rules. */
export interface Place {
  /** Its fog is set for a camera `REACH` away from the lane. */
  look: Look;
  /** Ink text on the panels for bright places, paper text for dark ones. */
  tone: 'light' | 'dark';
  root: Group;
  decks: Group[];
  update(sight: Sight, tick: number, dt: number): void;
}

/** From the front of the lane to its back. */
export const LANE = { front: 1.1, back: -2.3 };
const DEPTH = LANE.front - LANE.back;
export const MIDDLE = (LANE.front + LANE.back) / 2;

export interface Spot {
  x: number;
  y: number;
  z: number;
  size?: number;
  turn?: number;
}

/** Many copies of one still model. Only the copies near the camera are sent to the GPU. */
export class Crowd extends Group {
  private readonly spots: Spot[];
  private readonly all: Float32Array;
  private readonly shared: InstancedBufferAttribute;
  private readonly depth: number;
  private from = -1;
  private to = -1;

  constructor(model: Group, spots: Spot[], shadow = true) {
    super();
    this.spots = [...spots].sort((a, b) => a.x - b.x);
    this.depth = Math.min(...spots.map(({ z }) => z));
    this.all = new Float32Array(spots.length * 16);
    const placed = new Matrix4();
    const scale = new Vector3();
    for (const [i, { x, y, z, size = 1, turn = 0 }] of this.spots.entries()) {
      placed.makeRotationY(turn).scale(scale.setScalar(size));
      placed.setPosition(x, y, z).toArray(this.all, i * 16);
    }
    this.shared = new InstancedBufferAttribute(new Float32Array(this.all), 16);
    for (const child of bake(model).children) {
      if (!(child instanceof Mesh)) continue;
      const mesh = new InstancedMesh(child.geometry, child.material, spots.length);
      mesh.instanceMatrix = this.shared;
      mesh.castShadow = shadow && child.castShadow;
      mesh.receiveShadow = child.receiveShadow;
      mesh.frustumCulled = false;
      this.add(mesh);
    }
  }

  show({ x, half, distance }: Sight): void {
    const reach = (half * (distance - this.depth)) / distance + 5;
    let from = 0;
    while (from < this.spots.length && (this.spots[from]?.x ?? 0) < x - reach) from++;
    let to = from;
    while (to < this.spots.length && (this.spots[to]?.x ?? 0) < x + reach) to++;
    if (from === this.from && to === this.to) return;
    this.from = from;
    this.to = to;
    this.shared.array.set(this.all.subarray(from * 16, to * 16));
    this.shared.needsUpdate = true;
    for (const mesh of this.children) if (mesh instanceof InstancedMesh) mesh.count = to - from;
  }
}

/** A stretch of scenery repeated for as far as the level goes. */
export class Backdrop extends Group {
  private readonly length: number;

  constructor(stretch: Group, length: number) {
    super();
    this.length = length;
    const model = bake(stretch);
    this.add(model, model.clone(), model.clone());
  }

  show({ x }: Sight): void {
    const first = Math.round(x / this.length - 0.5) - 1;
    for (const [i, copy] of this.children.entries()) copy.position.x = (first + i) * this.length;
  }
}

/** Collects models by where they stand and melts each stretch down, so that whole stretches can be skipped. */
export class Stretches {
  private readonly groups = new Map<number, Group>();

  at(x: number): Group {
    const key = Math.floor(x / 26);
    let found = this.groups.get(key);
    if (!found) {
      found = new Group();
      this.groups.set(key, found);
    }
    return found;
  }

  bake(parent: Group): void {
    for (const stretch of this.groups.values()) parent.add(bake(stretch));
  }
}

/**
 * Repeats a drawing of `bays` by `bays` windows over a box. Whole windows only: they start at the top left corner and
 * are stretched a little to end at the right one.
 */
export function tiled(geometry: BufferGeometry, w: number, h: number, bays: number): BufferGeometry {
  const out = geometry.clone();
  out.computeBoundingBox();
  const { min, max } = out.boundingBox ?? new Box3();
  const across = (max.x - min.x) / Math.max(1, Math.round((max.x - min.x) / w));
  const position = out.getAttribute('position');
  const normal = out.getAttribute('normal');
  const uv = out.getAttribute('uv');
  for (let i = 0; i < position.count; i++) {
    const nx = Math.abs(normal.getX(i));
    const nz = Math.abs(normal.getZ(i));
    // Roofs show a plain bit of wall.
    if (Math.abs(normal.getY(i)) > Math.max(nx, nz)) uv.setXY(i, 0.01, 0.01);
    else {
      const u = nz >= nx ? (position.getX(i) - min.x) / across : (position.getZ(i) - max.z) / w;
      uv.setXY(i, u / bays, (position.getY(i) - max.y) / h / bays);
    }
  }
  return out;
}

type Draw = (ctx: CanvasRenderingContext2D, size: number) => void;

/** A wall material from a square drawing, with an optional second one of the parts that glow. */
export function wall(
  key: string,
  draw: Draw,
  glow?: { draw: Draw; color: string; strength: number },
): MeshStandardNodeMaterial {
  const texture = (name: string, paint: Draw) => {
    const made = drawnTexture(`super-${name}`, 256, 256, paint);
    made.wrapS = made.wrapT = RepeatWrapping;
    return made;
  };
  const material = ownClay('#FFFFFF', { rough: 0.8, map: texture(key, draw) });
  if (glow) {
    material.emissive.set(glow.color);
    material.emissiveIntensity = glow.strength;
    material.emissiveMap = texture(`${key}-glow`, glow.draw);
  }
  return material;
}

/** A board with one line of text on its front. */
export function board(text: string, w: number, h: number, color: string, background: string): Group {
  const g = new Group();
  part(roundedBox(w + 0.12, h + 0.12, 0.14, 0.05, 2), clay(INK, { rough: 0.5 }), {}, g);
  const px = 128;
  const map = labelTexture(text, {
    color,
    background,
    width: Math.round((px * w) / h),
    height: px,
    size: px * 0.58,
  });
  part(
    roundedBox(w, h, 0.04, 0.012, 1),
    clay('#FFFFFF', { rough: 0.6, map }),
    { at: [0, 0, 0.07], shadow: false },
    g,
  );
  return g;
}

/** A box that fills the lane from front to back, given by its left end and its top. */
export const laneBox = (x: number, top: number, w: number, h: number) => ({
  geometry: roundedBox(w, h, DEPTH, 0.08, 2),
  at: [x + w / 2, top - h / 2, MIDDLE] as [number, number, number],
});

/** The top of something to stand on. In every place a lime kerb along the front says so. */
export function coping(
  x: number,
  y: number,
  w: number,
  material: Material,
  g: Group,
  depth = DEPTH + 0.36,
): void {
  part(roundedBox(w + 0.1, 0.3, depth, 0.09, 2), material, { at: [x + w / 2, y - 0.15, MIDDLE] }, g);
  const kerb = clay(LIME, { rough: 0.45 });
  part(roundedBox(w + 0.14, 0.12, 0.12, 0.05, 2), kerb, { at: [x + w / 2, y - 0.05, MIDDLE + depth / 2] }, g);
}

/** The level's signs, on two posts behind the lane. */
export function signposts({ signs }: Level, post: string, stretches: Stretches): void {
  for (const { x, y, text } of signs) {
    const g = stretches.at(x);
    const width = text.length * 0.31;
    const sign = board(text, width, 0.8, INK, LIME);
    sign.position.set(x, y + 2.7, -1.75);
    g.add(sign);
    for (const side of [-1, 1]) {
      const at: [number, number, number] = [x + side * width * 0.36, y + 1.2, -1.8];
      part(cylinder(0.06, 0.06, 2.4, 10), clay(post, { rough: 0.5 }), { at }, g);
    }
  }
}
