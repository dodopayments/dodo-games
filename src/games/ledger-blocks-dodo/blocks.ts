import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  BufferAttribute,
  type BufferGeometry,
  Color,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  PlaneGeometry,
  Quaternion,
  Vector3,
} from 'three/webgpu';
import { LIME, ownClay } from '../../engine/materials.ts';
import { extruded, roundedBox, torus } from '../../engine/models/shapes.ts';
import { COLS, KINDS, type Kind, ROWS, type Shape } from './sim.ts';

/** How far a block reaches in front of and behind the middle of the well. */
const HALF_DEPTH = 0.43;

/** Enamel colours in the order of `KINDS`, with the raised mark on each. */
const PAINT: readonly { body: string; mark: string }[] = [
  { body: '#0F9DBE', mark: '#D6F8FF' },
  { body: '#F0A606', mark: '#FFF3C9' },
  { body: '#6B33D6', mark: '#E6D8FF' },
  { body: LIME, mark: '#33500A' },
  { body: '#D11A56', mark: '#FFD9E6' },
  { body: '#1D4FD2', mark: '#D3E2FF' },
  { body: '#E85402', mark: '#FFE4CC' },
];
export const paintOf = (kind: Kind) => PAINT[kind] ?? { body: LIME, mark: '#33500A' };

const flat = (key: string, points: [number, number][]) => extruded(`ledger ${key}`, points, 0.04, 0.02);
const bar = (w: number, h: number, y: number) =>
  roundedBox(w, h, 0.09, Math.min(w, h) * 0.3, 2)
    .clone()
    .translate(0, y, 0);

/** Wire, subscription, card, crypto, refund, invoice, bank transfer. */
const MARKS: readonly (() => BufferGeometry[])[] = [
  () => [
    flat('wire', [
      [0.09, 0.27],
      [-0.21, -0.05],
      [-0.03, -0.05],
      [-0.09, -0.27],
      [0.21, 0.05],
      [0.03, 0.05],
    ]),
  ],
  () => [torus(0.18, 0.055)],
  () => [bar(0.5, 0.34, 0)],
  () => [
    flat('gem', [
      [0, 0.27],
      [0.2, 0],
      [0, -0.27],
      [-0.2, 0],
    ]),
  ],
  () => [
    flat('refund', [
      [-0.27, 0],
      [-0.02, 0.24],
      [-0.02, 0.09],
      [0.25, 0.09],
      [0.25, -0.09],
      [-0.02, -0.09],
      [-0.02, -0.24],
    ]),
  ],
  () => [bar(0.4, 0.09, 0.17), bar(0.4, 0.09, 0), bar(0.4, 0.09, -0.17)],
  () => [
    flat('bank', [
      [-0.26, 0.03],
      [0, 0.25],
      [0.26, 0.03],
    ]),
    bar(0.5, 0.1, -0.17),
  ],
];

/** Body and mark in one shape. Their colours sit in the vertices, so every kind shares one material. */
function blockGeometry(kind: Kind): BufferGeometry {
  const { body, mark } = paintOf(kind);
  const painted = (geometry: BufferGeometry, color: string) => {
    const piece = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    piece.deleteAttribute('uv');
    piece.clearGroups();
    const { r, g, b } = new Color(color);
    const { count } = piece.getAttribute('position');
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) colors.set([r, g, b], i * 3);
    piece.setAttribute('color', new BufferAttribute(colors, 3));
    return piece;
  };
  const marks = MARKS[kind]?.() ?? [];
  const merged = mergeGeometries([
    painted(roundedBox(0.95, 0.95, HALF_DEPTH * 2, 0.15, 4), body),
    ...marks.map((shape) => painted(shape, mark).translate(0, 0, HALF_DEPTH)),
  ]);
  if (!merged) throw new Error('The block shapes do not match');
  return merged;
}

/** The well, the pieces beside it and rows on their way out: never more than this many of one kind. */
const MAX = COLS * ROWS + 20;

/** Draws every solid block of the game, seven kinds in seven draw calls. Refilled each frame. */
export class Blocks extends Group {
  private readonly meshes: InstancedMesh[];
  private readonly counts: number[] = KINDS.map(() => 0);
  private readonly shade = new Color();

  constructor() {
    super();
    const enamel = ownClay('#FFFFFF', { rough: 0.24 });
    enamel.vertexColors = true;
    this.meshes = KINDS.map((kind) => {
      const mesh = new InstancedMesh(blockGeometry(kind), enamel, MAX);
      mesh.setColorAt(0, this.shade.set('#FFFFFF'));
      mesh.instanceColor?.setUsage(DynamicDrawUsage);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = true;
      this.add(mesh);
      return mesh;
    });
  }

  begin(): void {
    this.counts.fill(0);
  }

  /** `light` 1 is the normal colour, more flashes and less dims. */
  put(kind: Kind, matrix: Matrix4, light = 1): void {
    const mesh = this.meshes[kind];
    const slot = this.counts[kind] ?? 0;
    if (!mesh || slot >= MAX) return;
    mesh.setMatrixAt(slot, matrix);
    mesh.setColorAt(slot, this.shade.setRGB(light, light, light));
    this.counts[kind] = slot + 1;
  }

  end(): void {
    this.meshes.forEach((mesh, kind) => {
      mesh.count = this.counts[kind] ?? 0;
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    });
  }
}

const SIDES = [
  [0, -1, 0, 0.5],
  [0, 1, 0, -0.5],
  [-1, 0, -0.5, 0],
  [1, 0, 0.5, 0],
] as const;

/** Where the piece will land: one thin outline around the whole piece with a breath of colour inside. */
export class Ghost extends Group {
  private readonly line = ownClay('#FFFFFF', { rough: 0.6, glow: '#FFFFFF', glowStrength: 0.55 });
  private readonly fill = ownClay('#FFFFFF', { rough: 1, opacity: 0.2 });
  private readonly edges = new InstancedMesh(roundedBox(1, 0.07, 0.07, 0.03, 2), this.line, 12);
  private readonly panes = new InstancedMesh(new PlaneGeometry(1, 1), this.fill, 4);
  private readonly matrix4 = new Matrix4();
  private readonly at = new Vector3();
  private readonly turn = new Quaternion();
  private readonly size = new Vector3(1, 1, 1);
  private readonly tint = new Color();

  constructor() {
    super();
    for (const mesh of [this.edges, this.panes]) {
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      this.add(mesh);
    }
  }

  /** Takes the shape and colour of a piece. The group's position is the top left corner of the shape. */
  show(kind: Kind, { cells }: Shape): void {
    this.tint.set(paintOf(kind).body).lerp(WHITE, 0.35);
    this.line.color.copy(this.tint);
    this.line.emissive.copy(this.tint);
    this.fill.color.copy(this.tint);
    const has = (c: number, r: number) => cells.some(([x, y]) => x === c && y === r);
    const { matrix4, at, turn, size } = this;
    let edge = 0;
    cells.forEach(([c, r], i) => {
      const x = c + 0.5;
      const y = -r - 0.5;
      this.panes.setMatrixAt(i, matrix4.makeTranslation(x, y, 0));
      for (const [dc, dr, dx, dy] of SIDES) {
        if (has(c + dc, r + dr)) continue;
        turn.setFromAxisAngle(FORWARD, dx === 0 ? 0 : Math.PI / 2);
        // Pulled in a little, so two outlines never share a line with the grid.
        at.set(x + dx * 0.92, y + dy * 0.92, 0);
        this.edges.setMatrixAt(edge++, matrix4.compose(at, turn, size));
      }
    });
    this.edges.count = edge;
    this.edges.instanceMatrix.needsUpdate = this.panes.instanceMatrix.needsUpdate = true;
  }
}

const WHITE = new Color('#FFFFFF');
const FORWARD = new Vector3(0, 0, 1);
