import { texture, uniform, uv, vec2 } from 'three/tsl';
import {
  type CanvasTexture,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  type Mesh,
  PlaneGeometry,
} from 'three/webgpu';
import { drawnTexture, FONT } from '../../engine/labels.ts';
import { ownClay } from '../../engine/materials.ts';
import { clamp, easeOutCubic } from '../../engine/math.ts';
import { part } from '../../engine/models/shapes.ts';
import { paintOf } from './blocks.ts';
import { COLS, type Piece, ROWS, RULES, shapeOf } from './sim.ts';

const INK_GREEN = '#0B6B3A';
/** Seconds: the slip is laid over the row while the rules pause, then runs out through the right post. */
const LAID = RULES.clearMs / 1000;
const HOLD = 0.06;
const OUT = 0.34;

/** Ruled account paper with a rubber stamp on it. */
function paper(rows: number, stamp: string): CanvasTexture {
  return drawnTexture(`slip ${rows}`, 1280, 128 * rows, (ctx, w, h) => {
    ctx.fillStyle = '#F7EED4';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#A9C3CF';
    for (let y = 32; y < h; y += 32) ctx.fillRect(0, y - 1, w, 2);
    ctx.fillStyle = '#D9867C';
    for (const x of [96, 104, w - 210]) ctx.fillRect(x, 0, 3, h);
    ctx.fillStyle = '#8B8778';
    ctx.font = `600 34px ${FONT}`;
    for (let row = 0; row < rows; row++) {
      ctx.fillText('✓', 34, row * 128 + 76);
      ctx.fillRect(w - 180, row * 128 + 58, 130 - ((row * 37) % 50), 9);
    }
    const size = rows > 1 ? 168 : 84;
    ctx.font = `900 ${size}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.translate(w / 2, h / 2);
    ctx.rotate(rows > 1 ? -0.06 : 0);
    ctx.fillStyle = ctx.strokeStyle = INK_GREEN;
    const half = ctx.measureText(stamp).width / 2 + size * 0.32;
    ctx.lineWidth = size * 0.085;
    ctx.beginPath();
    ctx.roundRect(-half, -size * 0.6, half * 2, size * 1.2, size * 0.2);
    ctx.stroke();
    ctx.fillText(stamp, 0, size * 0.04);
  });
}

interface Slip {
  mesh: Mesh;
  /** Share of the paper still in sight, counted from its left end. */
  shown: { value: number };
  rows: number;
  row: number;
  age: number;
}

/** Rows that have been settled: a paper slip covers the row, takes the stamp and runs out of the cabinet. */
export class Slips extends Group {
  private readonly slips: Slip[] = [];

  constructor() {
    super();
    for (let i = 0; i < 6; i++) this.slips.push(this.make(1, 'Settled'));
    this.slips.push(this.make(4, 'Batch settled'));
  }

  private make(rows: number, stamp: string): Slip {
    const shown = uniform(1);
    const material = ownClay('#FFFFFF', { rough: 0.9 });
    material.colorNode = texture(paper(rows, stamp), vec2(uv().x.mul(shown), uv().y));
    const mesh = part(new PlaneGeometry(COLS, rows - 0.06), material, {}, this);
    mesh.visible = false;
    return { mesh, shown, rows, row: 0, age: Infinity };
  }

  /** Four rows share one large sheet. */
  lay(rows: readonly number[]): void {
    const whole = rows.length === 4;
    for (const row of whole ? rows.slice(0, 1) : rows) {
      const idle = this.slips
        .filter((slip) => slip.rows === (whole ? 4 : 1))
        .reduce((oldest, slip) => (slip.age > oldest.age ? slip : oldest));
      idle.row = row;
      idle.age = 0;
    }
  }

  reset(): void {
    for (const slip of this.slips) slip.age = Infinity;
  }

  update(dt: number): void {
    for (const slip of this.slips) {
      slip.age += dt;
      const { mesh, age, rows, row, shown } = slip;
      const leaving = clamp((age - LAID - HOLD) / (rows > 1 ? OUT * 1.5 : OUT), 0, 1);
      mesh.visible = leaving < 1;
      if (!mesh.visible) continue;
      const width = leaving > 0 ? 1 - leaving ** 2 : easeOutCubic(clamp(age / (LAID * 0.6), 0.02, 1));
      const edge = leaving > 0 ? 1 : -1;
      // The stamp comes down as the slip has been laid: a short dip towards the blocks.
      const press = Math.max(0, 1 - Math.abs(age - LAID * 0.8) / 0.05);
      shown.value = width;
      mesh.scale.set(width, 1 - press * 0.1, 1);
      mesh.position.set((edge * COLS * (1 - width)) / 2, ROWS - row - rows / 2, 0.66 - press * 0.12);
    }
  }
}

const FADE = 0.2;

/** Streaks of light behind a piece that was dropped. */
export class Trails extends Group {
  private readonly material = ownClay('#FFFFFF', {
    rough: 1,
    opacity: 0.5,
    glow: '#FFFFFF',
    glowStrength: 0.4,
  });
  private readonly strength = uniform(0);
  private readonly beams = new InstancedMesh(new PlaneGeometry(1, 1), this.material, 4);
  private readonly matrix4 = new Matrix4();
  private left = 0;

  constructor() {
    super();
    // Bright where the piece landed, gone where it started.
    this.material.opacityNode = uv().y.oneMinus().pow(2).mul(this.strength);
    this.beams.instanceMatrix.setUsage(DynamicDrawUsage);
    this.beams.frustumCulled = false;
    this.beams.visible = false;
    this.add(this.beams);
  }

  show(piece: Piece, from: number): void {
    const { cells, w } = shapeOf(piece.kind, piece.turn);
    if (piece.y - from < 2) return;
    this.material.color.set(paintOf(piece.kind).body);
    this.material.emissive.copy(this.material.color);
    for (let c = 0; c < w; c++) {
      const top = Math.min(...cells.filter(([col]) => col === c).map(([, row]) => row));
      const high = ROWS - Math.max(0, from + top);
      const low = ROWS - (piece.y + top);
      this.matrix4
        .makeScale(0.84, high - low, 1)
        .setPosition(piece.x + c + 0.5 - COLS / 2, (high + low) / 2, 0.1);
      this.beams.setMatrixAt(c, this.matrix4);
    }
    this.beams.count = w;
    this.beams.instanceMatrix.needsUpdate = true;
    this.left = FADE;
  }

  update(dt: number): void {
    this.left = Math.max(0, this.left - dt);
    this.beams.visible = this.left > 0;
    this.strength.value = 0.5 * (this.left / FADE) ** 2;
  }
}
