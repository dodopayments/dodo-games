import {
  color,
  floor,
  fract,
  mix,
  mx_noise_float,
  positionWorld,
  smoothstep,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl';
import { Group, PlaneGeometry } from 'three/webgpu';
import { clay, LIME, ownClay } from '../../engine/materials.ts';
import { card, coin } from '../../engine/models/props.ts';
import {
  bake,
  cylinder,
  extruded,
  group,
  part,
  roundedBox,
  sphere,
  torus,
} from '../../engine/models/shapes.ts';
import { reducedMotion } from '../../engine/motion.ts';
import { createNotebook } from './notebook.ts';

/** Where the desk ends and the window begins. */
const FAR = -7.4;

/** Long oak boards with grain, darker in the joints. */
function oak() {
  const material = ownClay('#FFFFFF', { rough: 0.6 });
  const { x, z } = positionWorld;
  const board = floor(z.div(1.9));
  const along = x.add(board.mul(5.3));
  const grain = mx_noise_float(vec3(along.mul(0.35), z.mul(6.5), board))
    .mul(0.5)
    .add(0.5);
  const fine = mx_noise_float(vec3(along.mul(1.4), z.mul(34), board));
  const joint = fract(z.div(1.9)).sub(0.5).abs();
  const tone = mx_noise_float(vec3(board.mul(3.7), 0.5, 0.5)).mul(0.09);
  const wood = mix(color('#DDB483'), color('#BE8F5C'), grain.mul(0.75).add(fine.mul(0.14)));
  material.colorNode = wood.mul(tone.add(1)).mul(smoothstep(0.5, 0.488, joint).mul(0.42).add(0.58));
  return material;
}

/** The window behind the desk. Its bars are what throws the panes of light across the wood. */
function createWindow(parent: Group) {
  const paint = clay('#FBF6EA', { rough: 0.6 });
  const wall = clay('#F0DCC0', { rough: 1 });
  const g = group([0, 0, FAR], parent);
  part(roundedBox(44, 0.24, 1.1, 0.08), paint, { at: [0, 0.32, 0] }, g);
  part(roundedBox(44, 0.5, 0.4, 0.05), wall, { at: [0, 0, 0.25] }, g);
  part(roundedBox(44, 0.34, 0.3, 0.06), paint, { at: [0, 0.62, -0.3] }, g);
  // Spaced so that the board lies in the light of a single pane.
  for (const x of [-25, -12.6, 0.1, 13]) {
    part(roundedBox(0.34, 26, 0.3, 0.06), paint, { at: [x, 13, -0.3] }, g);
  }
  part(roundedBox(44, 0.3, 0.3, 0.06), paint, { at: [0, 4.3, -0.3] }, g);

  // The garden outside, far enough below that only the tree tops show.
  const leaves = [
    clay('#8FBF6A', { rough: 1 }),
    clay('#A9CF7C', { rough: 1 }),
    clay('#79AE60', { rough: 1 }),
  ];
  const garden = group([0, -2.2, -9], g);
  for (let i = 0; i < 17; i++) {
    const material = leaves[i % 3] ?? wall;
    const size = 1.7 + ((i * 5) % 7) * 0.24;
    part(sphere(size, 14), material, { at: [(i - 8) * 2.1, 0, -((i * 3) % 4)], shadow: false }, garden);
  }
}

function createPlant() {
  const plant = new Group();
  const clayPot = clay('#D9694A', { rough: 0.85 });
  const pot = group([0, 0, 0], plant);
  part(cylinder(0.78, 0.56, 1.05, 32), clayPot, { at: [0, 0.53, 0] }, pot);
  part(cylinder(0.86, 0.84, 0.26, 32), clayPot, { at: [0, 1.02, 0] }, pot);
  part(cylinder(0.72, 0.72, 0.04, 28), clay('#4B3324', { rough: 1 }), { at: [0, 1.15, 0] }, pot);

  const outline: [number, number][] = [
    [0, 0],
    [0.16, 0.14],
    [0.27, 0.42],
    [0.25, 0.75],
    [0.12, 1.06],
    [0, 1.22],
    [-0.12, 1.06],
    [-0.25, 0.75],
    [-0.27, 0.42],
    [-0.16, 0.14],
  ];
  const leaf = extruded('desk-leaf', outline, 0.02, 0.015);
  const greens = [clay('#3F8F4C', { rough: 0.55 }), clay('#56A85A', { rough: 0.55 })];
  const stems = Array.from({ length: 13 }, (_, i) => {
    const turn = i * 2.4;
    const low = i < 7;
    const stem = group([Math.sin(turn) * 0.22, 1.1, Math.cos(turn) * 0.22], plant);
    stem.rotation.order = 'YXZ';
    stem.rotation.y = turn;
    const lean = low ? 1.05 : 0.45 + (i % 3) * 0.12;
    stem.rotation.x = lean;
    part(cylinder(0.022, 0.03, 0.7, 8), greens[0] ?? clayPot, { at: [0, 0.3, 0] }, stem);
    part(
      leaf,
      greens[i % 2] ?? clayPot,
      { at: [0, 0.55, 0], turn: [0.35, 0, 0], scale: low ? 1.25 : 1.05 },
      stem,
    );
    return { stem, lean, pace: 0.7 + (i % 5) * 0.13 };
  });
  return {
    plant,
    sway(time: number) {
      stems.forEach(({ stem, lean, pace }, i) => {
        stem.rotation.x = lean + Math.sin(time * pace + i) * 0.045;
      });
    },
  };
}

function createMug(time: ReturnType<typeof uniform<'float'>>) {
  const mug = new Group();
  const glaze = clay('#F6F1E4', { rough: 0.25 });
  const cup = group();
  part(cylinder(0.62, 0.56, 1.1, 36), glaze, { at: [0, 0.55, 0] }, cup);
  part(torus(0.6, 0.05), glaze, { at: [0, 1.1, 0], turn: [Math.PI / 2, 0, 0] }, cup);
  part(torus(0.3, 0.085), glaze, { at: [0.66, 0.56, 0], scale: [0.9, 1.05, 1] }, cup);
  part(cylinder(0.632, 0.612, 0.2, 36), clay(LIME, { rough: 0.35 }), { at: [0, 0.42, 0] }, cup);
  part(cylinder(0.55, 0.55, 0.02, 32), clay('#4A2A17', { rough: 0.6 }), { at: [0, 1.1, 0] }, cup);
  mug.add(bake(cup));

  const vapour = ownClay('#FFFFFF', { rough: 1, opacity: 0.99 });
  const drift = mx_noise_float(vec3(uv().x.mul(3.2), uv().y.mul(2).sub(time.mul(0.5)), time.mul(0.15)));
  const middle = uv().sub(vec2(0.5, 0)).mul(vec2(2, 1));
  const fade = smoothstep(0.95, 0.2, middle.x.abs())
    .mul(smoothstep(0, 0.2, uv().y))
    .mul(uv().y.oneMinus());
  vapour.opacityNode = smoothstep(0.02, 0.6, drift).mul(fade).mul(0.5);
  part(new PlaneGeometry(0.9, 1.9), vapour, { at: [0, 1.95, 0], turn: [-0.35, 0, 0], shadow: false }, mug);
  return mug;
}

function createBooks() {
  const books = new Group();
  const stack = group();
  const covers: [string, number, number, number, number][] = [
    ['#E9674A', 7.6, 0.62, 2.6, 0.04],
    ['#F2C14E', 7, 0.52, 2.4, -0.05],
    ['#4F7CAC', 7.3, 0.56, 2.5, 0.02],
  ];
  let y = 0;
  for (const [cover, wide, tall, deep, turn] of covers) {
    const book = group([0, y + tall / 2, 0], stack);
    book.rotation.y = turn;
    part(roundedBox(wide - 0.12, tall - 0.14, deep - 0.1, 0.03), clay('#FFF8E6', { rough: 1 }), {}, book);
    for (const side of [-1, 1]) {
      part(
        roundedBox(wide, 0.08, deep, 0.035),
        clay(cover, { rough: 0.55 }),
        { at: [0, side * (tall / 2 - 0.04), 0] },
        book,
      );
    }
    y += tall;
  }
  books.add(bake(stack));
  return { books, height: y };
}

export function createDesk() {
  const root = new Group();
  const time = uniform(0);
  const top = part(
    new PlaneGeometry(60, 40),
    oak(),
    { at: [0, 0, 20 + FAR], turn: [-Math.PI / 2, 0, 0] },
    root,
  );
  top.castShadow = false;
  createWindow(root);
  const { plant, sway } = createPlant();
  const mug = createMug(time);
  const { book, chart } = createNotebook();
  const { books, height } = createBooks();
  root.add(plant, mug, book, books);

  const money = group([0, 0, 0], root);
  const loose = group();
  for (const [x, y, z, turn] of [
    [0, 0.06, 0, 0.3],
    [0.05, 0.17, 0.04, 1.2],
    [0.78, 0.06, 0.42, 2],
  ] as const) {
    const piece = coin();
    piece.position.set(x, y, z);
    piece.rotation.set(-Math.PI / 2, 0, turn);
    loose.add(piece);
  }
  const bank = card('#3D6BFF');
  bank.position.set(-1.3, 0.04, 0.5);
  bank.rotation.set(-Math.PI / 2, 0, 0.5);
  bank.scale.setScalar(1.5);
  loose.add(bank);
  money.add(bake(loose));

  return {
    root,
    chart,
    /** Height of the books the tray leans on. */
    bookTop: height,
    books,
    /** Beside the tray on wide screens. On tall ones only the strip behind it is in view. */
    arrange(wide: boolean) {
      if (wide) {
        plant.position.set(-6.7, 0, -3.6);
        mug.position.set(-5.4, 0, 0.6);
        money.position.set(-6.2, 0, 3.4);
        book.position.set(6.6, 0, -1.2);
      } else {
        plant.position.set(-3.1, 0, -5.9);
        mug.position.set(-0.5, 0, -5.6);
        money.position.set(-6.2, 0, 3.4);
        book.position.set(9, 0, 0.6);
      }
      mug.rotation.y = 0.5;
      book.rotation.y = -0.12;
    },
    update(dt: number) {
      if (reducedMotion()) return;
      time.value += dt;
      sway(time.value);
    },
  };
}
