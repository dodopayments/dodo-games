import { mix, mx_noise_float, positionWorld, color as tslColor, vec3 } from 'three/tsl';
import { Box3, Group, type Mesh, PlaneGeometry, Vector3 } from 'three/webgpu';
import { drawnTexture, FONT, ICONS, type IconName } from '../../engine/labels.ts';
import { clay, INK, LIME, ownClay } from '../../engine/materials.ts';
import { approach, clamp, easeOutBack } from '../../engine/math.ts';
import { Dodo } from '../../engine/models/dodo.ts';
import { cylinder, group, part, roundedBox } from '../../engine/models/shapes.ts';
import { reducedMotion } from '../../engine/motion.ts';
import { pointerOnPlane, toScreen } from '../../engine/project.ts';
import type { GameContext } from '../../engine/runtime.ts';
import { type Card, SIZES, type State } from './sim.ts';

export const TOKENS: { label: string; icon: IconName; color: string }[] = [
  { label: 'Payout', icon: 'coin', color: '#FFCF3D' },
  { label: 'Card', icon: 'card', color: '#4DA3FF' },
  { label: 'Fraud Shield', icon: 'shield', color: '#C6FE1E' },
  { label: 'API Key', icon: 'key', color: '#FF9F1C' },
  { label: 'Wallet', icon: 'wallet', color: '#2FD9E8' },
  { label: 'Invoice', icon: 'invoice', color: '#D5D9E3' },
  { label: 'Gateway', icon: 'gateway', color: '#FF6F9C' },
  { label: 'Vault', icon: 'vault', color: '#A78BFA' },
  { label: 'Settlement', icon: 'bank', color: '#3DD68C' },
  { label: 'QR Pay', icon: 'qr', color: '#F6E7C8' },
  { label: 'Encryption', icon: 'lock', color: '#FF7A54' },
  { label: 'Instant', icon: 'bolt', color: '#F59BEF' },
];

const CARD = { w: 1, d: 1.2, thick: 0.09 };
const PITCH = { x: 1.17, z: 1.37 };
const UP = new Vector3(0, 1, 0);

function panel(ctx: CanvasRenderingContext2D, w: number, h: number, fill: string): void {
  ctx.fillStyle = '#FBFAF4';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.roundRect(w * 0.07, h * 0.055, w * 0.86, h * 0.89, w * 0.1);
  ctx.fill();
}

const backTexture = () =>
  drawnTexture('token-back', 384, 460, (ctx, w, h) => {
    panel(ctx, w, h, '#15161B');
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(w * 0.07, h * 0.055, w * 0.86, h * 0.89, w * 0.1);
    ctx.clip();
    ctx.strokeStyle = '#2E3038';
    ctx.lineWidth = 7;
    for (let i = -h; i < w + h; i += 46) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + h, h);
      ctx.moveTo(i, h);
      ctx.lineTo(i + h, 0);
      ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle = LIME;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, w * 0.21, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = INK;
    ctx.font = `900 ${w * 0.3}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('d', w / 2, h / 2 + w * 0.105);
  });

const faceTexture = (token: (typeof TOKENS)[number]) =>
  drawnTexture(`token-${token.icon}`, 384, 460, (ctx, w, h) => {
    panel(ctx, w, h, token.color);
    ctx.save();
    ctx.translate(w / 2, h * 0.43);
    ctx.scale(w / 38, w / 38);
    ctx.translate(-12, -12);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.9;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.stroke(new Path2D(ICONS[token.icon]));
    ctx.restore();
    ctx.fillStyle = INK;
    ctx.textAlign = 'center';
    ctx.font = `800 46px ${FONT}`;
    ctx.fillText(token.label, w / 2, h * 0.84, w * 0.78);
  });

interface Seat {
  root: Group;
  face: Mesh;
  token: number;
  /** 0 covered, 1 showing. */
  turn: number;
  lift: number;
  shiver: number;
  /** Seconds until this card is dealt, then how far it has travelled. */
  wait: number;
  dealt: number;
  pileSlot: number;
}

export function createView(ctx: GameContext) {
  const { stage } = ctx;
  const { scene } = stage;

  const felt = ownClay('#FFFFFF', { rough: 1 });
  const weave = mx_noise_float(vec3(positionWorld.x.mul(26), positionWorld.z.mul(26), 0))
    .mul(0.5)
    .add(0.5);
  const shade = mx_noise_float(vec3(positionWorld.x.mul(0.5), positionWorld.z.mul(0.5), 4))
    .mul(0.5)
    .add(0.5);
  felt.colorNode = mix(
    mix(tslColor('#0E6B52'), tslColor('#13805F'), shade),
    tslColor('#0A5642'),
    weave.mul(0.35),
  );
  const table = group([0, 0, 0], scene);
  const top = part(new PlaneGeometry(1, 1), felt, { turn: [-Math.PI / 2, 0, 0] }, table);
  top.castShadow = false;
  const wood = clay('#7A4426', { rough: 0.45 });
  const brass = clay('#E8B64C', { rough: 0.25, metal: 0.8 });
  const rails = [0, 1, 2, 3].map(() => part(roundedBox(1, 0.5, 0.6, 0.2, 4), wood, {}, table));
  const trims = [0, 1, 2, 3].map(() => part(roundedBox(1, 0.06, 0.08, 0.03, 2), brass, {}, table));
  const corners = [0, 1, 2, 3].map(() => part(cylinder(0.34, 0.34, 0.12, 24), brass, {}, table));
  const room = part(
    new PlaneGeometry(90, 90),
    clay('#2A1626', { rough: 1 }),
    { at: [0, -3, 0], turn: [-Math.PI / 2, 0, 0] },
    scene,
  );
  room.castShadow = false;

  const dealer = new Dodo();
  dealer.rotation.y = -Math.PI / 2;
  dealer.scale.setScalar(0.95);
  scene.add(dealer);
  const cheerFor = { good: 0, bad: 0 };
  const hat = group([0.18, 1.62, 0], dealer);
  part(cylinder(0.34, 0.34, 0.05, 28), clay(INK, { rough: 0.5 }), {}, hat);
  part(cylinder(0.24, 0.22, 0.3, 28), clay(INK, { rough: 0.5 }), { at: [0, 0.16, 0] }, hat);
  part(cylinder(0.245, 0.235, 0.07, 28), clay('#FF6F9C', { rough: 0.6 }), { at: [0, 0.06, 0] }, hat);

  const chips = group([0, 0, 0], scene);
  ['#FF4757', '#4DA3FF', '#FFCF3D'].forEach((c, i) => {
    for (let k = 0; k < 5 - i; k++) {
      part(
        cylinder(0.24, 0.24, 0.08, 24),
        clay(c, { rough: 0.4 }),
        { at: [i * 0.55, 0.05 + k * 0.09, (i % 2) * 0.18] },
        chips,
      );
    }
  });

  const cursor = new Group();
  const glow = clay(LIME, { glow: LIME, glowStrength: 0.9 });
  for (const side of [-1, 1]) {
    part(
      roundedBox(CARD.w + 0.2, 0.05, 0.06, 0.02, 2),
      glow,
      { at: [0, 0, side * (CARD.d / 2 + 0.07)], shadow: false },
      cursor,
    );
    part(
      roundedBox(0.06, 0.05, CARD.d + 0.2, 0.02, 2),
      glow,
      { at: [side * (CARD.w / 2 + 0.07), 0, 0], shadow: false },
      cursor,
    );
  }
  cursor.visible = false;
  scene.add(cursor);

  const body = clay('#FBFAF4', { rough: 0.55 });
  const back = clay('#FFFFFF', { rough: 0.5, map: backTexture() });
  const faces = TOKENS.map((token) => clay('#FFFFFF', { rough: 0.5, map: faceTexture(token) }));
  const print = new PlaneGeometry(CARD.w - 0.03, CARD.d - 0.03);
  const cardGeometry = roundedBox(CARD.w, CARD.thick, CARD.d, 0.04, 3);

  const seats: Seat[] = [];
  let cols = 4;
  let rows = 4;
  /** The finished pile sits beside the cards on wide screens and above them on tall ones. */
  let beside = true;
  let time = 0;
  const box = new Box3();
  const at = new Vector3();

  function makeSeat(): Seat {
    const root = new Group();
    part(cardGeometry, body, {}, root);
    const flat = -Math.PI / 2;
    part(print, back, { at: [0, CARD.thick / 2 + 0.003, 0], turn: [flat, 0, 0], shadow: false }, root);
    // Turned over so that it reads the right way up once the card has flipped.
    const under = group([0, 0, 0], root);
    under.rotation.z = Math.PI;
    const face = part(
      print,
      faces[0] ?? body,
      { at: [0, CARD.thick / 2 + 0.003, 0], turn: [flat, 0, 0], shadow: false },
      under,
    );
    scene.add(root);
    return { root, face, token: 0, turn: 0, lift: 0, shiver: 0, wait: 0, dealt: 0, pileSlot: -1 };
  }

  const cell = (index: number, out = at) =>
    out.set(
      ((index % cols) - (cols - 1) / 2) * PITCH.x,
      0,
      (Math.floor(index / cols) - (rows - 1) / 2) * PITCH.z,
    );

  const pile = (slot: number) => {
    const left = -((cols - 1) / 2) * PITCH.x;
    const far = -((rows - 1) / 2) * PITCH.z;
    return {
      x: beside ? left - 1.5 : left + 0.1,
      y: CARD.thick * (slot + 0.5) + 0.02,
      z: beside ? far + 0.1 : far - 1.5,
      turn: ((slot * 37) % 11) / 30 - 0.17,
    };
  };

  function furnish(): void {
    const w = cols * PITCH.x + (beside ? 3.9 : 0.7);
    const near = (rows * PITCH.z) / 2 + 0.3;
    const far = near + (beside ? 0.1 : 1.5);
    const depth = near + far;
    const middle = (near - far) / 2;
    top.scale.set(w, depth, 1);
    top.position.z = middle;
    const place = (mesh: Mesh, x: number, z: number, length: number, along: boolean, y: number) => {
      mesh.position.set(x, y, z);
      mesh.scale.x = length;
      mesh.rotation.y = along ? Math.PI / 2 : 0;
    };
    const edges: [number, number, number, boolean][] = [
      [0, near + 0.2, w + 0.9, false],
      [0, -far - 0.2, w + 0.9, false],
      [w / 2 + 0.2, middle, depth + 0.9, true],
      [-w / 2 - 0.2, middle, depth + 0.9, true],
    ];
    edges.forEach(([x, z, length, along], i) => {
      const inward = 0.3;
      if (rails[i]) place(rails[i], x, z, length, along, 0);
      if (trims[i])
        place(
          trims[i],
          x - (along ? Math.sign(x) * inward : 0),
          z - (along ? 0 : Math.sign(z - middle) * inward),
          length - 1,
          along,
          0.06,
        );
    });
    corners.forEach((corner, i) => {
      corner.position.set((i % 2 ? 1 : -1) * (w / 2 + 0.2), 0.24, i < 2 ? near + 0.2 : -far - 0.2);
    });
    dealer.position.set(beside ? w * 0.28 : 0, -0.2, -far - 0.9);
    chips.position.set(w / 2 - (beside ? 1.45 : 1.75), 0, -far + 0.85);
  }

  /** Lays out a fresh deck. Cards fly in from the dealer one after another. */
  function deal(state: State): void {
    while (seats.length < state.cards.length) seats.push(makeSeat());
    seats.forEach((seat, i) => {
      const card = state.cards[i];
      seat.root.visible = card !== undefined;
      if (!card) return;
      seat.token = card.token;
      seat.face.material = faces[card.token] ?? body;
      seat.turn = seat.lift = seat.shiver = 0;
      seat.wait = reducedMotion() ? 0 : i * 0.034;
      seat.dealt = reducedMotion() ? 1 : 0;
      seat.pileSlot = -1;
    });
  }

  function layout(state: State): void {
    const size = SIZES[state.size];
    const { width, height } = stage.viewport;
    const portrait = height > width;
    beside = !portrait;
    cols = portrait ? Math.min(size.cols, size.rows + 1, 4) : size.cols;
    rows = state.cards.length / cols;
    furnish();
    const near = (rows * PITCH.z) / 2;
    const half = (cols * PITCH.x) / 2;
    const back = near + (beside ? 1.3 : 2.7);
    if (ctx.phase === 'menu') {
      box.min.set(-half - 0.6, 0, -back);
      box.max.set(half + 0.6, 1.2, near);
      stage.fit(box, new Vector3(-0.42, 0.72, 0.8));
    } else {
      box.min.set(-half - (beside ? 1.6 : 0.1), 0, -back);
      box.max.set(half + (beside ? 1.6 : 0.1), 0.9, near + 0.2);
      stage.fit(box, new Vector3(0, 1, portrait ? 0.42 : 0.56));
    }
    stage.shadowArea(new Vector3(0, 0, -0.6), Math.max(half, near) + 3);
  }

  function drawCard(seat: Seat, card: Card, index: number, state: State, hovered: boolean, dt: number): void {
    if (seat.wait > 0) seat.wait -= dt;
    else seat.dealt = Math.min(1, seat.dealt + dt * 2.6);
    // The clock of a peek stops with the game, so pausing must not leave every face open for as long as you like.
    const peeking = state.peeking > 0 && ctx.phase !== 'paused';
    const showing = card.up || card.matched || peeking;
    seat.turn = approach(seat.turn, showing ? 1 : 0, 13, dt);
    seat.lift = approach(seat.lift, hovered && !showing ? 0.16 : 0, 16, dt);
    seat.shiver = Math.max(0, seat.shiver - dt * 2);

    const home = cell(index);
    const arc = Math.sin(clamp(seat.turn, 0, 1) * Math.PI) * 0.75;
    const { root } = seat;
    root.visible = seat.wait <= 0;
    if (seat.pileSlot >= 0) {
      const target = pile(seat.pileSlot);
      root.position.x = approach(root.position.x, target.x, 7, dt);
      root.position.z = approach(root.position.z, target.z, 7, dt);
      const away = Math.hypot(root.position.x - target.x, root.position.z - target.z);
      root.position.y = approach(root.position.y, target.y + Math.min(1.1, away * 0.5), 24, dt);
      root.rotation.set(0, approach(root.rotation.y, target.turn, 7, dt), Math.PI * seat.turn);
      return;
    }
    const fly = easeOutBack(seat.dealt, 0.9);
    // From the rail in front of the dealer.
    const from = { x: dealer.position.x, z: dealer.position.z + 1.1 };
    root.position.set(
      from.x + (home.x - from.x) * fly + Math.sin(time * 60) * seat.shiver * 0.05,
      CARD.thick / 2 + 0.01 + arc + seat.lift + Math.max(0, 1 - fly) * 0.9,
      from.z + (home.z - from.z) * fly,
    );
    root.rotation.set(0, (1 - fly) * 2.4, Math.PI * seat.turn);
  }

  let hover = -1;
  let selected = -1;

  return {
    layout,
    deal,

    render(_prev: State, curr: State, _alpha: number, dt: number) {
      time += dt;
      curr.cards.forEach((card, i) => {
        const seat = seats[i];
        if (seat) drawCard(seat, card, i, curr, i === hover || i === selected, dt);
      });
      const target = curr.cards[selected];
      cursor.visible = selected >= 0 && ctx.phase === 'playing' && target !== undefined;
      if (cursor.visible) {
        const spot = cell(selected);
        cursor.position.set(
          approach(cursor.position.x, spot.x, 22, dt),
          0.05,
          approach(cursor.position.z, spot.z, 22, dt),
        );
      }
      cheerFor.good = Math.max(0, cheerFor.good - dt);
      cheerFor.bad = Math.max(0, cheerFor.bad - dt);
      dealer.pose = curr.phase === 'won' || cheerFor.good > 0 ? 'cheer' : cheerFor.bad > 0 ? 'hit' : 'idle';
      dealer.pace = dealer.pose === 'cheer' ? 2.2 : 1.2;
      dealer.update(dt);
    },

    /** Card under a client-pixel position, or -1. */
    cardAt(x: number, y: number, count: number): number {
      const point = pointerOnPlane(stage, x, y, UP, CARD.thick);
      if (!point) return -1;
      for (let i = 0; i < count; i++) {
        const spot = cell(i);
        if (Math.abs(point.x - spot.x) < PITCH.x / 2 && Math.abs(point.z - spot.z) < PITCH.z / 2) return i;
      }
      return -1;
    },
    cardPosition: (index: number) => cell(index, new Vector3()).setY(0.4),
    cardOnScreen: (index: number) => toScreen(stage, cell(index)),
    setHover(index: number) {
      hover = index;
    },
    get selected() {
      return selected;
    },
    select(index: number) {
      selected = index;
    },
    /** Moves the keyboard cursor by one card, wrapping at the edges. */
    move(dx: number, dy: number, count: number) {
      if (selected < 0) {
        selected = 0;
        cursor.position.copy(cell(0));
        return;
      }
      const height = count / cols;
      const column = ((selected % cols) + dx + cols) % cols;
      const row = (Math.floor(selected / cols) + dy + height) % height;
      selected = row * cols + column;
    },
    matched(cards: [number, number], pairs: number) {
      cards.forEach((index, i) => {
        const seat = seats[index];
        if (seat) seat.pileSlot = (pairs - 1) * 2 + i;
      });
      cheerFor.good = 0.9;
    },
    wrong(cards: [number, number]) {
      for (const index of cards) {
        const seat = seats[index];
        if (seat && !reducedMotion()) seat.shiver = 1;
      }
      cheerFor.bad = 0.6;
    },
  };
}
