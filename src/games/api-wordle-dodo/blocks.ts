import {
  color,
  float,
  floor,
  instancedDynamicBufferAttribute,
  mix,
  mx_noise_float,
  normalGeometry,
  positionGeometry,
  smoothstep,
  step,
  texture,
  vec2,
  vec3,
} from 'three/tsl';
import {
  DynamicDrawUsage,
  Euler,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  type Node,
  Quaternion,
  Vector3,
} from 'three/webgpu';
import { drawnTexture, FONT } from '../../engine/labels.ts';
import { LIME, ownClay } from '../../engine/materials.ts';
import { approach, clamp, easeInOutCubic } from '../../engine/math.ts';
import { roundedBox } from '../../engine/models/shapes.ts';
import { reducedMotion } from '../../engine/motion.ts';
import { type Mark, RULES } from './sim.ts';

const COUNT = RULES.guesses * RULES.letters;
export const BLOCK = { wide: 0.88, tall: 0.46 };
/** Found letters stand proud of the tray and absent ones sink into it, so results read without colour. */
export const REST: Record<Mark, number> = { correct: 0.16, present: 0, absent: -0.19 };

/** Position of a block in the tray. One cell is one unit, the top of the page is -z. */
export const cellX = (col: number) => col - (RULES.letters - 1) / 2;
export const cellZ = (row: number) => row - (RULES.guesses - 1) / 2;

const SHEET = { cols: 8, rows: 4, cell: 192 };
const LETTERS = 26;
/** What the painted side shows. 0 is a block without a result. */
const KIND: Record<Mark, number> = { absent: 1, present: 2, correct: 3 };

/** Letters, then one drawing per result: a frame with a tick for correct, corner brackets with arrows for present. */
const sheet = () =>
  drawnTexture('wordle-sheet', SHEET.cols * SHEET.cell, SHEET.rows * SHEET.cell, (ctx) => {
    const { cell, cols } = SHEET;
    const inCell = (index: number, draw: () => void) => {
      ctx.save();
      ctx.translate((index % cols) * cell, Math.floor(index / cols) * cell);
      draw();
      ctx.restore();
    };
    ctx.fillStyle = ctx.strokeStyle = '#FFFFFF';
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.textAlign = 'center';
    ctx.font = `800 ${cell * 0.6}px ${FONT}`;
    for (let i = 0; i < LETTERS; i++) {
      const letter = String.fromCharCode(65 + i);
      const box = ctx.measureText(letter);
      const drop = (box.actualBoundingBoxAscent - box.actualBoundingBoxDescent) / 2;
      inCell(i, () => ctx.fillText(letter, cell / 2, cell / 2 + drop));
    }
    const near = cell * 0.12;
    const far = cell - near;
    const line = (points: [number, number][]) => {
      ctx.beginPath();
      for (const [x, y] of points) ctx.lineTo(x, y);
      ctx.stroke();
    };
    inCell(LETTERS + KIND.correct, () => {
      ctx.lineWidth = cell * 0.045;
      ctx.beginPath();
      ctx.roundRect(near, near, far - near, far - near, cell * 0.08);
      ctx.stroke();
      ctx.lineWidth = cell * 0.06;
      line([
        [far - cell * 0.21, far - cell * 0.13],
        [far - cell * 0.15, far - cell * 0.07],
        [far - cell * 0.06, far - cell * 0.19],
      ]);
    });
    inCell(LETTERS + KIND.present, () => {
      ctx.lineWidth = cell * 0.055;
      const reach = cell * 0.15;
      for (const [x, y, dx, dy] of [
        [near, near, 1, 1],
        [far, near, -1, 1],
        [near, far, 1, -1],
        [far, far, -1, -1],
      ] as const) {
        line([
          [x + dx * reach, y],
          [x, y],
          [x, y + dy * reach],
        ]);
      }
    });
  });

interface Slot {
  letter: number;
  mark: Mark | null;
  /** Height above the resting place, and how fast it changes. */
  lift: number;
  speed: number;
  /** 0 gone, 1 full size. */
  size: number;
  leaving: boolean;
  /** Seconds before the block appears or leaves. */
  wait: number;
  /** 0 as typed, 1 turned over to its result. */
  turned: number;
  rest: number;
}

/** The thirty letter blocks: bare wood on the typed side, painted on the side that shows the result. */
export class Blocks extends InstancedMesh {
  private readonly slots: Slot[] = Array.from({ length: COUNT }, () => ({
    letter: 0,
    mark: null,
    lift: 0,
    speed: 0,
    size: 0,
    leaving: true,
    wait: 0,
    turned: 0,
    rest: 0,
  }));
  /** Per block: letter, result, and a number that varies the wood grain. */
  private readonly looks: InstancedBufferAttribute;
  private readonly shoves = new Float32Array(RULES.guesses);
  private readonly matrix4 = new Matrix4();
  private readonly at = new Vector3();
  private readonly spin = new Quaternion();
  private readonly tilt = new Euler();
  private readonly grow = new Vector3();
  private time = 0;

  constructor() {
    const looks = new InstancedBufferAttribute(new Float32Array(COUNT * 4), 4);
    looks.setUsage(DynamicDrawUsage);
    for (let i = 0; i < COUNT; i++) looks.setXYZW(i, 0, 0, (i * 7.31) % 11, 0);
    super(roundedBox(BLOCK.wide, BLOCK.tall, BLOCK.wide, 0.075, 4), blockMaterial(looks), COUNT);
    this.looks = looks;
    this.instanceMatrix.setUsage(DynamicDrawUsage);
    this.frustumCulled = false;
    this.castShadow = this.receiveShadow = true;
  }

  private slot(row: number, col: number): Slot {
    const slot = this.slots[row * RULES.letters + col];
    if (!slot) throw new Error(`No block at ${row}, ${col}`);
    return slot;
  }

  private setLook(row: number, col: number, letter: string, mark: Mark | null): void {
    const slot = this.slot(row, col);
    slot.letter = letter.charCodeAt(0) - 65;
    slot.mark = mark;
    const index = row * RULES.letters + col;
    this.looks.setX(index, slot.letter);
    this.looks.setY(index, mark ? KIND[mark] : 0);
    this.looks.needsUpdate = true;
  }

  /** Drops a block into the tray, typed side up, or already turned when it has a `mark`. */
  drop(row: number, col: number, letter: string, mark: Mark | null = null, wait = 0): void {
    this.setLook(row, col, letter, mark);
    const slot = this.slot(row, col);
    slot.lift = reducedMotion() ? 0 : 1.15;
    slot.speed = 0;
    slot.size = reducedMotion() ? 1 : 0.7;
    slot.leaving = false;
    slot.wait = reducedMotion() ? 0 : wait;
    slot.turned = mark ? 1 : 0;
    slot.rest = mark ? REST[mark] : 0;
  }

  /** Paints the underside. It is out of sight until the block turns over. */
  paint(row: number, col: number, letter: string, mark: Mark): void {
    this.setLook(row, col, letter, mark);
  }

  lift(row: number, col: number, wait = 0): void {
    const slot = this.slot(row, col);
    slot.leaving = true;
    slot.wait = reducedMotion() ? 0 : wait;
    if (reducedMotion()) slot.size = 0;
  }

  clearAll(): void {
    for (let i = 0; i < COUNT; i++) {
      const row = Math.floor(i / RULES.letters);
      const col = i % RULES.letters;
      this.lift(row, col, (RULES.guesses - 1 - row) * 0.03 + col * 0.02);
    }
  }

  /** Rattles a row that was refused. */
  shove(row: number): void {
    if (!reducedMotion()) this.shoves[row] = 1;
  }

  /** Kicks a block upwards. It falls back and bounces. */
  hop(row: number, col: number, speed: number): void {
    if (!reducedMotion()) this.slot(row, col).speed = speed;
  }

  /**
   * `turningRow` is the row being turned over, `turn` the steps since it started, with fractions. Blocks that have
   * settled lie flat again.
   */
  update(dt: number, turningRow: number, turn: number): void {
    this.time += dt;
    for (let i = 0; i < COUNT; i++) {
      const slot = this.slots[i];
      if (!slot) continue;
      const row = Math.floor(i / RULES.letters);
      const col = i % RULES.letters;
      let arc = 0;
      if (row === turningRow) {
        const t = clamp((turn - col * RULES.stagger) / (2 * RULES.half), 0, 1);
        slot.turned = reducedMotion() ? Number(t >= 0.5) : easeInOutCubic(t);
        arc = reducedMotion() ? 0 : Math.sin(t * Math.PI) * 0.95;
      }
      if (slot.wait > 0) slot.wait -= dt;
      else this.settle(slot, dt);
      const goal = slot.mark && slot.turned > 0.5 ? REST[slot.mark] : 0;
      slot.rest = approach(slot.rest, goal, 12, dt);

      const push = this.shoves[row] ?? 0;
      this.at.set(
        cellX(col) + Math.sin(this.time * 46) * push * 0.09,
        slot.rest + slot.lift + arc,
        cellZ(row),
      );
      this.tilt.set(slot.turned * Math.PI, 0, Math.sin(this.time * 46 + 1) * push * 0.05);
      const size = slot.wait > 0 && !slot.leaving ? 0 : slot.size;
      this.matrix4.compose(this.at, this.spin.setFromEuler(this.tilt), this.grow.setScalar(size));
      this.setMatrixAt(i, this.matrix4);
    }
    this.instanceMatrix.needsUpdate = true;
    this.shoves.forEach((push, row) => {
      this.shoves[row] = Math.max(0, push - dt * 2.6);
    });
  }

  private settle(slot: Slot, dt: number): void {
    if (slot.leaving) {
      slot.size = Math.max(0, slot.size - dt * 7);
      slot.lift += dt * 5 * Number(slot.size > 0);
      return;
    }
    slot.size = approach(slot.size, 1, 24, dt);
    if (slot.lift === 0 && slot.speed === 0) return;
    slot.speed -= 62 * dt;
    slot.lift += slot.speed * dt;
    if (slot.lift > 0) return;
    slot.lift = 0;
    slot.speed = slot.speed < -2.5 ? -slot.speed * 0.28 : 0;
  }
}

/** One material draws every block: grain, paint, letter and result marks all come from the per-block numbers. */
function blockMaterial(looks: InstancedBufferAttribute) {
  const look = instancedDynamicBufferAttribute<'vec4'>(looks, 'vec4');
  const at = positionGeometry;
  const painted = smoothstep(0.012, -0.012, at.y);
  const isPresent = step(1.5, look.y);
  const isCorrect = step(2.5, look.y);

  // The block turns over around x, so the painted side is drawn upside down to come up the right way round.
  const across = at.x.div(BLOCK.wide).add(0.5);
  const up = at.z.div(BLOCK.wide).mul(painted.mul(2).sub(1)).add(0.5);
  const map = sheet();
  const drawing = (index: Node<'float'>) => {
    const col = index.mod(SHEET.cols);
    const row = floor(index.div(SHEET.cols));
    const cell = vec2(
      col.add(across).div(SHEET.cols),
      float(SHEET.rows).sub(row).sub(1).add(up).div(SHEET.rows),
    );
    return texture(map, cell).a;
  };
  const isFace = smoothstep(0.75, 0.95, normalGeometry.y.abs());
  const letter = drawing(look.x).mul(isFace);
  const mark = drawing(look.y.add(LETTERS)).mul(isFace).mul(painted);

  const grain = mx_noise_float(
    vec3(at.x.mul(2.2).add(look.z.mul(3)), at.y.mul(16), at.z.mul(15).add(look.z)),
  );
  const wood = mix(color('#F0D9AE'), color('#D9B67F'), grain.mul(0.5).add(0.5));
  const paint = mix(mix(color('#5E6470'), color('#FFAE1A'), isPresent), color(LIME), isCorrect);
  const seam = smoothstep(0.03, 0.012, at.y.abs()).mul(0.35).oneMinus();
  const base = mix(wood, paint, painted).mul(seam);
  const woodInk = color('#3A2213');
  const paintInk = mix(color('#EFEDE6'), color('#000000'), isPresent);

  const material = ownClay('#FFFFFF');
  material.colorNode = mix(base, mix(woodInk, paintInk, painted), letter.max(mark));
  // Lacquer on found letters, chalk on absent ones.
  material.roughnessNode = mix(float(0.6), mix(mix(float(0.95), 0.55, isPresent), 0.42, isCorrect), painted);
  material.emissiveNode = color(LIME).mul(painted).mul(isCorrect).mul(letter.max(mark).oneMinus()).mul(0.1);
  return material;
}
