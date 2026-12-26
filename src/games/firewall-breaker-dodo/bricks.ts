import { mix, normalView, positionViewDirection, color as tslColor } from 'three/tsl';
import {
  type BufferGeometry,
  Color,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  type Material,
  Matrix4,
  Mesh,
  type MeshStandardNodeMaterial,
  PlaneGeometry,
  Quaternion,
  Vector3,
} from 'three/webgpu';
import { drawnTexture } from '../../engine/labels.ts';
import { clay, ownClay } from '../../engine/materials.ts';
import { approach, easeOutBack, lerp, TAU } from '../../engine/math.ts';
import { bake, cone, cylinder, part, roundedBox, sphere, torus } from '../../engine/models/shapes.ts';
import { reducedMotion } from '../../engine/motion.ts';
import { createRng, type Rng, range } from '../../engine/rng.ts';
import { BRICK_W, BRICKS, type Brick, type BrickKind, COURT, type State } from './sim.ts';

export const SKIN: Record<BrickKind, string> = {
  L: '#2ED573',
  A: '#FFB020',
  S: '#FF8C00',
  C: '#FF4757',
  H: '#4DA3FF',
  X: '#FFD23F',
};

/** Models are drawn at this height and stretched to the row they sit in. */
const MODEL_H = 0.9;
export const BRICK_D = 0.62;
const W = BRICK_W;
const CAPACITY = 48;

/** An instanced mesh whose instances are listed afresh every frame. */
export class Batch extends InstancedMesh {
  private static readonly tint = new Color();

  constructor(geometry: BufferGeometry, material: Material, capacity: number, shadow = false) {
    super(geometry, material, capacity);
    this.frustumCulled = false;
    this.castShadow = this.receiveShadow = shadow;
    this.setColorAt(0, Batch.tint.set('#FFFFFF'));
    this.instanceMatrix.setUsage(DynamicDrawUsage);
    this.instanceColor?.setUsage(DynamicDrawUsage);
    this.count = 0;
  }

  reset(): void {
    this.count = 0;
  }

  /** `shade` multiplies the material's colour. */
  put(matrix: Matrix4, shade: Color): void {
    if (this.count >= this.instanceMatrix.count) return;
    this.setMatrixAt(this.count, matrix);
    this.setColorAt(this.count, shade);
    this.count++;
  }

  commit(): void {
    this.instanceMatrix.needsUpdate = true;
    if (this.instanceColor) this.instanceColor.needsUpdate = true;
  }
}

/** Tinted block glass: see-through face on, solid and pale towards its edges. */
function glass(tint: string, clear: number, options: { flat?: boolean; edge?: string } = {}) {
  const material = ownClay(tint, { rough: 0.3, flat: options.flat });
  const rim = normalView.dot(positionViewDirection).saturate().oneMinus().pow(1.6);
  material.colorNode = mix(tslColor(tint), tslColor(options.edge ?? '#FFFFFF'), rim.mul(0.6));
  material.opacityNode = rim.mul(1 - clear).add(clear);
  material.transparent = true;
  return material;
}

const stripes = () =>
  drawnTexture('hazard', 128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#FFD23F';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#1B1C22';
    for (let x = -h; x < w; x += w / 2) {
      ctx.beginPath();
      ctx.moveTo(x, h);
      ctx.lineTo(x + h, 0);
      ctx.lineTo(x + h + w / 4, 0);
      ctx.lineTo(x + w / 4, h);
      ctx.fill();
    }
  });

type Spot = [number, number];

/** A jagged split that narrows to nothing, as a closed outline. */
function split(rng: Rng, from: Spot, to: Spot, width: number): Spot[] {
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
  const length = Math.hypot(dx, dy);
  const across: Spot = [-dy / length, dx / length];
  const near: Spot[] = [];
  const far: Spot[] = [];
  for (let i = 0; i <= 5; i++) {
    const t = i / 5;
    const wander = i === 0 || i === 5 ? 0 : range(rng, -0.09, 0.09) * length;
    const half = (width / 2) * (1 - t) + 0.6;
    const [x, y] = [from[0] + dx * t + across[0] * wander, from[1] + dy * t + across[1] * wander];
    near.push([x + across[0] * half, y + across[1] * half]);
    far.unshift([x - across[0] * half, y - across[1] * half]);
  }
  return [...near, ...far];
}

/** Splits and missing chips, dark with a lit edge so they show on glass and on paint. */
const cracks = (heavy: boolean) =>
  drawnTexture(`cracks ${heavy}`, 256, 256, (ctx, w) => {
    const rng = createRng(heavy ? 8 : 3);
    const at = (x: number, y: number): Spot => [x * w, y * w];
    const outlines = [
      split(rng, at(0.3, 1), at(0.62, 0.3), 20),
      split(rng, at(0.42, 0.72), at(0.12, 0.5), 11),
      split(rng, at(0.5, 0.55), at(0.8, 0.62), 11),
    ];
    if (heavy) {
      outlines.push(
        split(rng, at(1, 0.16), at(0.38, 0.42), 24),
        split(rng, at(0.7, 0.28), at(0.56, 0.02), 12),
        split(rng, at(0, 0.24), at(0.4, 0.4), 18),
        split(rng, at(0.78, 1), at(0.62, 0.6), 16),
        [at(0, 0.72), at(0.15, 0.84), at(0.1, 1), at(0, 1)],
        [at(0.8, 0), at(0.86, 0.13), at(1, 0.2), at(1, 0)],
      );
    }
    const fill = (style: string, shift: number) => {
      ctx.fillStyle = style;
      for (const outline of outlines) {
        ctx.beginPath();
        for (const [x, y] of outline) ctx.lineTo(x + shift, y + shift);
        ctx.fill();
      }
    };
    fill('rgba(255, 255, 255, 0.8)', 5);
    fill('#1D1118', 0);
  });

const hexes = () =>
  drawnTexture('hexes', 256, 256, (ctx, w, h) => {
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 7;
    const r = w / 6;
    for (let row = -1; row < 5; row++) {
      for (let col = -1; col < 5; col++) {
        const x = (col + (row % 2 ? 0.5 : 0)) * r * Math.sqrt(3);
        const y = row * r * 1.5;
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const angle = (k / 6) * TAU + TAU / 12;
          ctx.lineTo(x + Math.cos(angle) * r, y + Math.sin(angle) * r);
        }
        ctx.closePath();
        ctx.stroke();
      }
    }
    ctx.lineWidth = 16;
    ctx.strokeRect(0, 0, w, h);
  });

const steel = clay('#8E99A8', { rough: 0.32, metal: 0.75 });
const gunmetal = clay('#4B5361', { rough: 0.4, metal: 0.6 });

/** Shared by every explosive so they pulse together. */
const fuse = ownClay('#FF5A36', { glow: '#FF4A1F', glowStrength: 1, rough: 0.25 });

/** Each kind has its own silhouette and surface, so the wall can be read without colour. */
const MODELS: Record<BrickKind, () => Group> = {
  // Plain glass block with a pale heart.
  L: () => {
    const g = new Group();
    part(roundedBox(W - 0.26, MODEL_H - 0.26, BRICK_D - 0.3, 0.07), clay('#3BE383', { rough: 0.5 }), {}, g);
    part(roundedBox(W, MODEL_H, BRICK_D, 0.1, 4), glass('#0FA958', 0.42, { edge: '#B9FFD6' }), {}, g);
    return g;
  },
  // Cut like a gem, with a point towards the player.
  A: () => {
    const g = new Group();
    const cut = glass('#FFAA0A', 0.86, { flat: true, edge: '#FFDD9A' });
    part(roundedBox(W, MODEL_H, 0.4, 0.045, 1), cut, { at: [0, 0, -0.11] }, g);
    const point = part(cone(Math.SQRT1_2, 1, 4), cut, { at: [0, 0, 0.23] });
    point.geometry = point.geometry
      .clone()
      .rotateY(TAU / 8)
      .rotateX(TAU / 4);
    point.scale.set(W - 0.07, MODEL_H - 0.07, 0.3);
    g.add(point);
    return g;
  },
  // Glass behind steel bars.
  S: () => {
    const g = new Group();
    part(roundedBox(W - 0.1, MODEL_H - 0.1, BRICK_D - 0.12, 0.05), clay('#FF7A00', { rough: 0.55 }), {}, g);
    for (const side of [-1, 1]) {
      part(roundedBox(0.1, MODEL_H, BRICK_D, 0.03, 2), gunmetal, { at: [(side * (W - 0.1)) / 2, 0, 0] }, g);
      part(roundedBox(W, 0.1, BRICK_D, 0.03, 2), gunmetal, { at: [0, (side * (MODEL_H - 0.1)) / 2, 0] }, g);
      part(roundedBox(W, 0.09, 0.1, 0.03, 2), steel, { at: [0, side * 0.14, BRICK_D / 2] }, g);
    }
    return g;
  },
  // Solid armour plate, strapped and bolted. The deepest brick in the wall.
  C: () => {
    const g = new Group();
    part(
      roundedBox(W, MODEL_H, BRICK_D + 0.08, 0.05),
      clay('#EE2A40', { rough: 0.6 }),
      { at: [0, 0, 0.04] },
      g,
    );
    for (const side of [-1, 1]) {
      const x = side * (W / 2 - 0.13);
      part(roundedBox(0.13, MODEL_H + 0.01, 0.06, 0.02, 2), steel, { at: [x, 0, BRICK_D / 2 + 0.09] }, g);
      for (const y of [-0.3, 0, 0.3]) {
        part(sphere(0.05, 10), gunmetal, { at: [x, y, BRICK_D / 2 + 0.12], scale: [1, 1, 0.7] }, g);
      }
    }
    return g;
  },
  // Blue glass. Its shell is drawn separately because it goes first.
  H: () => {
    const g = new Group();
    const heart = clay('#E3F1FF', { rough: 0.3 });
    part(cylinder(0.17, 0.17, 0.44, 6), heart, { turn: [TAU / 4, 0, 0] }, g);
    part(roundedBox(W - 0.08, MODEL_H - 0.08, BRICK_D - 0.08, 0.08, 4), glass(SKIN.H, 0.62), {}, g);
    return g;
  },
  // Hazard box with a live charge.
  X: () => {
    const g = new Group();
    const warning = clay('#FFFFFF', { rough: 0.5, map: stripes() });
    part(roundedBox(W, MODEL_H, BRICK_D - 0.08, 0.04), warning, { at: [0, 0, -0.04] }, g);
    part(cylinder(0.27, 0.27, 0.08, 28), gunmetal, { at: [0, 0, 0.27], turn: [TAU / 4, 0, 0] }, g);
    part(torus(0.25, 0.045), steel, { at: [0, 0, 0.32] }, g);
    part(sphere(0.2, 20), fuse, { at: [0, 0, 0.31], shadow: false }, g);
    return g;
  },
};

interface Look {
  /** 0 when the brick is still behind the gate, 1 in place. */
  inPlace: number;
  wait: number;
  /** Knock from a hit, fading from 1. */
  knock: number;
}

/** Draws the standing bricks. Each part of each kind is one instanced mesh. */
export class Wall extends Group {
  private readonly parts: Record<BrickKind, Batch[]>;
  private readonly shells: Batch;
  private readonly lattice: Batch;
  private readonly cracked: [Batch, Batch];
  private readonly looks = new Map<number, Look>();
  private readonly at = new Vector3();
  private readonly turn = new Quaternion();
  private readonly size = new Vector3();
  private readonly placed = new Matrix4();
  private readonly shade = new Color();
  private readonly forward = new Vector3(0, 0, 1);

  constructor() {
    super();
    const kinds = Object.keys(MODELS) as BrickKind[];
    this.parts = Object.fromEntries(
      kinds.map((kind) => [
        kind,
        bake(MODELS[kind]()).children.flatMap((child) =>
          child instanceof Mesh
            ? [new Batch(child.geometry, child.material, CAPACITY, child.castShadow)]
            : [],
        ),
      ]),
    ) as Record<BrickKind, Batch[]>;

    const skin = glass('#A8D5FF', 0.16);
    const front: MeshStandardNodeMaterial = ownClay('#FFFFFF', {
      map: hexes(),
      glow: '#7CC0FF',
      glowStrength: 0.25,
    });
    front.transparent = true;
    front.depthWrite = false;
    this.shells = new Batch(roundedBox(W + 0.05, MODEL_H + 0.05, BRICK_D + 0.2, 0.12, 4), skin, CAPACITY);
    this.lattice = new Batch(new PlaneGeometry(W, MODEL_H), front, CAPACITY);

    const fracture = (heavy: boolean) => {
      const material = ownClay('#FFFFFF', { map: cracks(heavy), rough: 0.9 });
      material.transparent = true;
      material.depthWrite = false;
      return new Batch(new PlaneGeometry(W - 0.04, MODEL_H - 0.04), material, CAPACITY);
    };
    this.cracked = [fracture(false), fracture(true)];
    this.add(...kinds.flatMap((kind) => this.parts[kind]), this.shells, this.lattice, ...this.cracked);
  }

  /** Bricks slide out of the gate from the middle column outwards. */
  raise(bricks: readonly Brick[]): void {
    this.looks.clear();
    const still = reducedMotion();
    for (const brick of bricks) {
      this.looks.set(brick.id, {
        inPlace: still ? 1 : 0,
        wait: Math.abs(brick.col - 4) * 0.035 + brick.row * 0.03,
        knock: 0,
      });
    }
  }

  knock(id: number): void {
    this.lookOf(id).knock = 1;
  }

  private lookOf(id: number): Look {
    const look = this.looks.get(id) ?? { inPlace: 1, wait: 0, knock: 0 };
    this.looks.set(id, look);
    return look;
  }

  update(prev: State, curr: State, alpha: number, dt: number, time: number): void {
    const batches = [...Object.values(this.parts).flat(), this.shells, this.lattice, ...this.cracked];
    for (const batch of batches) batch.reset();
    const lit = new Set(curr.chain.map((link) => link.brick));
    const before = new Map(prev.bricks.map((brick) => [brick.id, brick.x]));
    fuse.emissiveIntensity = reducedMotion() ? 1 : 0.95 + Math.sin(time * 7) * 0.55;

    for (const brick of curr.bricks) {
      const look = this.lookOf(brick.id);
      if (look.wait > 0) look.wait -= dt;
      else look.inPlace = Math.min(1, look.inPlace + dt * 3.2);
      look.knock = approach(look.knock, 0, 9, dt);
      const arrived = easeOutBack(look.inPlace, 1.2);
      const x = lerp(before.get(brick.id) ?? brick.x, brick.x, alpha);
      const base = BRICKS[brick.kind];
      const hurt = 1 - brick.hp / base.hp;
      const twist = brick.id % 2 ? 1 : -1;
      this.at.copy(brickPosition(x, brick));
      this.at.z += lerp(-1.3, 0, arrived) - look.knock * 0.2;
      // A brick on its last hit point hangs a little loose.
      const loose = hurt > 0.4 ? 0.035 * twist : 0;
      this.turn.setFromAxisAngle(this.forward, loose + look.knock * 0.05 * twist);
      this.size.set(1, brick.h / MODEL_H, brick.moving ? 0.34 : 1);
      this.placed.compose(this.at, this.turn, this.size);
      this.shade.setScalar(lit.has(brick.id) ? 3 : 1 + look.knock * 0.9 - hurt * 0.12);
      for (const batch of this.parts[brick.kind]) batch.put(this.placed, this.shade);
      if (brick.shield > 0) this.shells.put(this.placed, this.shade);

      const depth = (brick.kind === 'C' ? BRICK_D / 2 + 0.085 : BRICK_D / 2 + 0.02) * this.size.z + 0.01;
      this.at.z += brick.shield > 0 ? depth + 0.1 * this.size.z : depth;
      if (brick.id % 2 && brick.shield === 0) this.turn.setFromAxisAngle(this.forward, Math.PI + loose);
      this.placed.compose(this.at, this.turn, this.size);
      if (brick.shield > 0) this.lattice.put(this.placed, this.shade);
      else if (hurt > 0) this.cracked[hurt < 0.5 ? 0 : 1].put(this.placed, this.shade);
    }
    for (const batch of batches) batch.commit();
  }
}

const spot = new Vector3();

/**
 * Middle of a brick in the scene. Sliding bricks swing independently and may pass each other, so they run
 * on three tracks at different depths.
 */
export function brickPosition(x: number, brick: Brick): Vector3 {
  const track = brick.moving ? ((brick.col % 3) - 1) * 0.23 : 0;
  return spot.set(x + BRICK_W / 2 - COURT.w / 2, COURT.h - brick.y - brick.h / 2, track);
}
