import { color, mix, step, uv } from 'three/tsl';
import { BackSide, BufferAttribute, BufferGeometry, FrontSide, Group, Mesh } from 'three/webgpu';
import { labelTexture } from '../../engine/labels.ts';
import { clay, INK, LIME, ownClay } from '../../engine/materials.ts';
import { approach, clamp, lerp, TAU } from '../../engine/math.ts';
import { Dodo } from '../../engine/models/dodo.ts';
import { bake, cylinder, group, part, sphere, torus } from '../../engine/models/shapes.ts';

const CAPE = '#6A35F2';
const LINING = '#3A1C9E';
const ROWS = 10;
const COLS = 7;
const LENGTH = 1.4;
/** Where the cape is tied on, in the dodo's own space. */
const NECK = { x: -0.1, y: 1.1 };

/** The takings of the day, in a canvas bag about one unit tall. */
export function moneyBag(): Group {
  const g = new Group();
  const canvas = clay('#F3E3BE', { rough: 0.9 });
  part(sphere(0.42, 20), canvas, { at: [0, 0.38, 0], scale: [1, 0.92, 0.9] }, g);
  part(cylinder(0.26, 0.2, 0.2, 18), canvas, { at: [0, 0.84, 0] }, g);
  part(
    torus(0.17, 0.05),
    clay('#A8662C', { rough: 0.8 }),
    { at: [0, 0.74, 0], turn: [Math.PI / 2, 0, 0] },
    g,
  );
  const mark = clay('#FFFFFF', {
    rough: 0.8,
    map: labelTexture('$', { color: INK, background: LIME, size: 200 }),
  });
  for (const side of [1, -1]) {
    const disc = part(
      cylinder(0.22, 0.22, 0.05, 24),
      [clay(LIME), mark, mark],
      { at: [0, 0.4, side * 0.37] },
      g,
    );
    disc.rotation.set(Math.PI / 2, side > 0 ? Math.PI / 2 : -Math.PI / 2, 0);
  }
  return bake(g);
}

export interface Motion {
  vx: number;
  vy: number;
  gliding: boolean;
}

/** A cloth of a few rows that trail one another, and fill like a sail while gliding. */
class Cape extends Group {
  private readonly geometry = new BufferGeometry();
  private readonly points = new BufferAttribute(new Float32Array(ROWS * COLS * 3), 3);
  private readonly angles = Array.from({ length: ROWS }, () => -1.7);
  private open = 0;
  private time = 0;

  constructor() {
    super();
    const index: number[] = [];
    const uvs: number[] = [];
    for (let row = 0; row < ROWS; row++) {
      for (let col = 0; col < COLS; col++) {
        uvs.push(col / (COLS - 1), row / (ROWS - 1));
        if (row === ROWS - 1 || col === COLS - 1) continue;
        const a = row * COLS + col;
        index.push(a, a + 1, a + COLS, a + 1, a + COLS + 1, a + COLS);
      }
    }
    this.geometry.setAttribute('position', this.points);
    this.geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
    this.geometry.setIndex(index);
    for (const [side, cloth] of [
      [FrontSide, CAPE],
      [BackSide, LINING],
    ] as const) {
      const material = ownClay(cloth, { rough: 0.7, side });
      material.colorNode = mix(color(cloth), color(LIME), step(0.93, uv().y));
      const mesh = new Mesh(this.geometry, material);
      mesh.castShadow = side === FrontSide;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.add(mesh);
    }
  }

  /** `forward` is the speed the dodo is facing into. */
  update(dt: number, forward: number, vy: number, gliding: boolean): void {
    this.time += dt;
    this.open = approach(this.open, gliding ? 1 : 0, gliding ? 13 : 9, dt);
    const wind = Math.max(0.6, forward);
    // Points where the air and its own weight pull it.
    const pull = Math.atan2(-vy * 0.75 - 4.2, -wind * 1.35);
    const aim = pull > 0 ? pull - TAU : pull;
    const gust = clamp((Math.abs(forward) + Math.abs(vy) * 0.5) / 9, 0.08, 1);
    let px = NECK.x;
    let py = NECK.y;
    const { points, angles, open } = this;
    for (let row = 0; row < ROWS; row++) {
      const v = row / (ROWS - 1);
      angles[row] = approach(angles[row] ?? aim, aim, 17 - v * 10, dt);
      const angle = (angles[row] ?? aim) + Math.sin(this.time * (6 + gust * 9) - v * 5) * 0.3 * gust * v;
      if (row > 0) {
        px += (Math.cos(angle) * LENGTH) / (ROWS - 1);
        py += (Math.sin(angle) * LENGTH) / (ROWS - 1);
        // Lies on the dodo's back instead of going through it.
        const dx = px / 0.66;
        const dy = (py - 0.62) / 0.6;
        const inside = Math.hypot(dx, dy);
        if (inside < 1) {
          px = (dx / inside) * 0.66;
          py = 0.62 + (dy / inside) * 0.6;
        }
        py = Math.max(0.12, py);
      }
      const ripple = Math.sin(this.time * 17 - v * 7) * 0.035 * v;
      const sailX = NECK.x + 0.12 - v * 1.75;
      const sailY = NECK.y + 0.92 * Math.sin(Math.PI * Math.min(1, v * 0.86 + 0.02)) + ripple;
      const x = lerp(px, sailX, open);
      const y = lerp(py, sailY, open);
      const width = lerp(0.3 + v * 0.4, 0.3 + 1.05 * Math.sin(Math.PI * (0.12 + v * 0.62)), open);
      // Rolls on its side further down, so that the camera sees cloth and not just an edge.
      const roll = (0.35 + v * 0.75 + Math.sin(this.time * 5 - v * 4) * 0.15 * gust) * (1 - open * 0.8);
      const across = Math.cos(roll) * width;
      const upX = -Math.sin(angle) * Math.sin(roll) * width;
      const upY = Math.cos(angle) * Math.sin(roll) * width;
      for (let col = 0; col < COLS; col++) {
        const u = (col / (COLS - 1)) * 2 - 1;
        const fold = Math.cos(u * 7) * 0.035 * v * (1 - open);
        const wrap = u * u * (0.16 * (1 - v) * (1 - open));
        points.setXYZ(
          row * COLS + col,
          x + wrap + fold - upX * u,
          Math.max(0.05, y - u * u * 0.42 * open - wrap * 0.4 - upY * u),
          u * across,
        );
      }
    }
    points.needsUpdate = true;
    this.geometry.computeVertexNormals();
  }
}

/** The dodo in a mask and cape, with the payments on its back. Feet at y = 0, facing +x. */
export class Hero extends Group {
  readonly dodo = new Dodo();
  readonly bag = moneyBag();
  private readonly cape = new Cape();

  constructor() {
    super();
    this.add(this.dodo, this.cape);
    const cloth = clay(CAPE, { rough: 0.6 });
    // The head is the highest group on the body. The mask hangs on it, so that it nods along.
    const body = this.dodo.children[0]?.children[0];
    const groups = body?.children.filter((child) => child instanceof Group) ?? [];
    const head = groups.sort((a, b) => b.position.y - a.position.y)[0];
    if (!body || !head) throw new Error('The dodo has no head');
    const mask = part(sphere(0.35, 28), cloth, { at: [0.012, 0.255, 0], scale: [1.01, 0.33, 1.02] }, head);
    mask.castShadow = false;
    for (const side of [-1, 1]) {
      part(
        sphere(0.1, 12),
        cloth,
        { at: [-0.4, 0.2 - side * 0.03, side * 0.07], scale: [1.5, 0.32, 0.6], turn: [0, 0, 0.5] },
        head,
      );
    }
    const collar = group([-0.02, 0.41, 0], body);
    collar.rotation.z = -0.35;
    part(torus(0.33, 0.065), cloth, { turn: [Math.PI / 2, 0, 0] }, collar);
    part(sphere(0.085, 14), clay('#FFC53D', { rough: 0.3, metal: 0.5 }), { at: [0.35, -0.03, 0] }, collar);
    this.bag.scale.setScalar(0.5);
    this.bag.position.set(-0.36, 0.02, 0.4);
    this.bag.rotation.set(0.25, 0.3, 0.35);
    body.add(this.bag);
  }

  update(dt: number, { vx, vy, gliding }: Motion): void {
    this.dodo.update(dt);
    if (dt > 0) this.cape.update(dt, Math.abs(vx), vy, gliding);
  }
}
