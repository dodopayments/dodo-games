import { type BufferGeometry, Group, type Material, type Mesh, PlaneGeometry, Vector3 } from 'three/webgpu';
import { drawnTexture, FONT, labelTexture } from '../../engine/labels.ts';
import { clay, INK, LIME } from '../../engine/materials.ts';
import { approach } from '../../engine/math.ts';
import { bake, group, part, roundedBox, sphere } from '../../engine/models/shapes.ts';
import { reducedMotion } from '../../engine/motion.ts';
import { CASH } from './cash.ts';
import {
  type Currency,
  formatAmount,
  formatTyped,
  MODES,
  quote,
  RULES,
  type State,
  secondsLeft,
} from './sim.ts';

export const BOARD = { width: 9.3, height: 4.1 } as const;
const PLACES = 10;
const FLAP = { width: 0.6, height: 0.98, pitch: 0.645 } as const;
const PLATE = 1.95;
const ROWS = { from: 2.42, to: 1.24 } as const;
const LEFT = -BOARD.width / 2 + 0.3;
const FACE = 0.2;
const FLIP_SECONDS = 0.2;
const LAMPS = 20;

const INKS = { plain: '#F7F7F2', good: LIME, bad: '#FF7480' } as const;
type Ink = keyof typeof INKS;

/** Letters stand on one line, so commas and points sit where they should. */
function printed(char: string, ink: Ink): Material {
  const map = drawnTexture(`flap-${char}-${ink}`, 128, 208, (ctx, w, h) => {
    ctx.fillStyle = '#20222C';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = INKS[ink];
    ctx.textAlign = 'center';
    ctx.font = `800 158px ${FONT}`;
    ctx.fillText(char, w / 2, h / 2 + 56);
    ctx.fillStyle = 'rgb(0 0 0 / 55%)';
    ctx.fillRect(0, h / 2 - 2, w, 4);
  });
  return clay('#FFFFFF', { rough: 0.8, map });
}

function half(upper: boolean): BufferGeometry {
  const geometry = new PlaneGeometry(FLAP.width, FLAP.height / 2);
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) / 2 + (upper ? 0.5 : 0));
  return geometry;
}

/** One letter of a split-flap board: the top half falls over and becomes the bottom half of the next letter. */
class Flap extends Group {
  private readonly upper: Mesh;
  private readonly lower: Mesh;
  private readonly front: Mesh;
  private readonly back: Mesh;
  private readonly leaf: Group;
  private material = printed(' ', 'plain');
  private turn = 1;

  constructor(top: BufferGeometry, bottom: BufferGeometry) {
    super();
    const quarter = FLAP.height / 4;
    const flat = { shadow: false } as const;
    this.upper = part(top, this.material, { at: [0, quarter, 0], ...flat }, this);
    this.lower = part(bottom, this.material, { at: [0, -quarter, 0], ...flat }, this);
    this.leaf = group([0, 0, 0.012], this);
    this.front = part(top, this.material, { at: [0, quarter, 0], ...flat }, this.leaf);
    const under = group([0, 0, 0], this.leaf);
    under.rotation.x = -Math.PI;
    this.back = part(bottom, this.material, { at: [0, -quarter, 0.004], ...flat }, under);
    this.leaf.visible = false;
  }

  show(char: string, ink: Ink): void {
    const next = printed(char, ink);
    if (next === this.material) return;
    this.front.material = this.lower.material = this.material;
    this.upper.material = this.back.material = next;
    this.material = next;
    this.turn = 0;
    this.leaf.visible = true;
  }

  update(dt: number): void {
    if (this.turn >= 1) return;
    this.turn = reducedMotion() ? 1 : Math.min(1, this.turn + dt / FLIP_SECONDS);
    this.leaf.rotation.x = this.turn ** 2 * Math.PI;
    if (this.turn < 1) return;
    this.leaf.visible = false;
    this.lower.material = this.material;
  }
}

/** Ten letters and the currency they are in. */
class Row {
  readonly root: Group;
  private readonly flaps: Flap[];
  private readonly plate: Group;
  private readonly face: Mesh;
  private currency: Currency | null = null;

  constructor(y: number, top: BufferGeometry, bottom: BufferGeometry) {
    this.root = group([0, y, FACE]);
    this.flaps = Array.from({ length: PLACES }, (_, i) => {
      const flap = new Flap(top, bottom);
      flap.position.x = LEFT + FLAP.width / 2 + i * FLAP.pitch;
      this.root.add(flap);
      return flap;
    });
    this.plate = group([BOARD.width / 2 - 0.3 - PLATE / 2, 0, 0.02], this.root);
    part(roundedBox(PLATE, FLAP.height, 0.12, 0.05, 2), clay('#0F1015'), { shadow: false }, this.plate);
    this.face = part(
      new PlaneGeometry(PLATE - 0.12, FLAP.height - 0.12),
      clay('#FFFFFF'),
      { at: [0, 0, 0.065], shadow: false },
      this.plate,
    );
  }

  show(text: string, ink: Ink, currency: Currency): void {
    const padded = text.padStart(PLACES);
    this.flaps.forEach((flap, i) => {
      flap.show(padded[i] ?? ' ', ink);
    });
    if (currency === this.currency) return;
    this.currency = currency;
    this.face.material = clay('#FFFFFF', {
      rough: 0.7,
      map: labelTexture(currency, {
        background: CASH[currency].color,
        width: 384,
        height: 192,
        size: 150,
        weight: 900,
      }),
    });
    if (!reducedMotion()) this.plate.rotation.x = -Math.PI;
  }

  update(dt: number): void {
    for (const flap of this.flaps) flap.update(dt);
    this.plate.rotation.x = approach(this.plate.rotation.x, 0, 14, dt);
  }
}

/** The rate and how close is close enough: everything a player needs for the sum. */
function rateStrip(state: State): Material {
  const { from, to } = state.question;
  const { one, many, rate } = quote(from, to);
  const slack = `${MODES[state.mode].tolerance * 100}% off is fine`;
  const map = drawnTexture(`rate-${one}-${many}-${slack}`, 1280, 112, (ctx, w, h) => {
    ctx.fillStyle = LIME;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = INK;
    ctx.textBaseline = 'middle';
    ctx.font = `900 78px ${FONT}`;
    ctx.fillText(`1 ${one} = ${rate} ${many}`, 30, h / 2 + 5);
    ctx.textAlign = 'right';
    ctx.font = `700 50px ${FONT}`;
    ctx.fillText(slack, w - 30, h / 2 + 4);
  });
  return clay('#FFFFFF', { rough: 0.7, map });
}

export class Board extends Group {
  private readonly from: Row;
  private readonly to: Row;
  private readonly strip: Mesh;
  private readonly lamps: Mesh[];
  /** Seconds the lamps stay blue after a freeze. */
  private frost = 0;

  constructor() {
    super();
    const { width, height } = BOARD;
    const shell = new Group();
    part(
      roundedBox(width, height, 0.36, 0.16, 4),
      clay('#0F1015', { rough: 0.5 }),
      { at: [0, height / 2, 0] },
      shell,
    );
    for (const y of Object.values(ROWS)) {
      part(
        roundedBox(PLACES * FLAP.pitch + 0.08, FLAP.height + 0.12, 0.04, 0.015, 1),
        clay('#07080B', { rough: 0.9 }),
        { at: [LEFT + (PLACES * FLAP.pitch) / 2 - 0.02, y, FACE - 0.03], shadow: false },
        shell,
      );
    }
    this.add(bake(shell));

    this.strip = part(
      new PlaneGeometry(width - 0.6, 0.76),
      clay(LIME),
      { at: [0, 3.5, FACE], shadow: false },
      this,
    );
    const top = half(true);
    const bottom = half(false);
    this.from = new Row(ROWS.from, top, bottom);
    this.to = new Row(ROWS.to, top, bottom);
    this.add(this.from.root, this.to.root);
    this.lamps = Array.from({ length: LAMPS }, (_, i) =>
      part(
        sphere(0.105, 14),
        clay('#2A2C36'),
        { at: [LEFT + 0.12 + (i / (LAMPS - 1)) * (width - 0.84), 0.36, FACE], shadow: false },
        this,
      ),
    );
  }

  freeze(): void {
    this.frost = 0.9;
  }

  /** `blank` clears the numbers off the board. */
  update(state: State, dt: number, blank: boolean): void {
    const { question, verdict } = state;
    this.strip.material = rateStrip(state);
    this.from.show(
      blank ? '' : formatAmount(question.amount, Number.isInteger(question.amount) ? 0 : 2),
      'plain',
      question.from,
    );
    const answer = formatAmount(question.answer, question.decimals);
    if (blank || verdict === null)
      this.to.show(blank ? '' : formatTyped(state.typed) || '?', 'plain', question.to);
    else this.to.show(answer, verdict === 'right' ? 'good' : 'bad', question.to);
    this.from.update(dt);
    this.to.update(dt);

    this.frost = Math.max(0, this.frost - dt);
    const left = secondsLeft(state);
    const color = this.frost > 0 ? '#7FD8FF' : left <= RULES.hurry ? '#FF4757' : left <= 6 ? '#FFB020' : LIME;
    const on = clay(color, { glow: color, glowStrength: 1.1 });
    const lit = Math.ceil((left / state.limit) * LAMPS);
    this.lamps.forEach((lamp, i) => {
      lamp.material = i < lit ? on : clay('#2A2C36');
    });
  }

  /** Where the answer is, in the world. */
  answerAt(out = new Vector3()): Vector3 {
    return this.localToWorld(out.set(0, ROWS.to, 0.5));
  }

  lampsAt(out = new Vector3()): Vector3 {
    return this.localToWorld(out.set(0, 0.36, 0.5));
  }
}
