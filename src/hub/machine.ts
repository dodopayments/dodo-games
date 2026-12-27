import {
  type CanvasTexture,
  CatmullRomCurve3,
  ExtrudeGeometry,
  type Group,
  type Material,
  type Mesh,
  type MeshStandardNodeMaterial,
  PlaneGeometry,
  Shape,
  TubeGeometry,
  Vector3,
} from 'three/webgpu';
import { drawnTexture } from '../engine/labels.ts';
import { clay, LIME, ownClay } from '../engine/materials.ts';
import { cylinder, group, part, roundedBox, sphere } from '../engine/models/shapes.ts';

const WIDTH = 6.4;
const WALL = 0.3;

/** Side view of the machine as [depth, height, corner radius], starting at the back of the foot. */
const SIDE: [number, number, number][] = [
  [-2, -9, 0],
  [-2, 5.3, 0.5],
  [1.2, 5.3, 0.34],
  [0.98, 3.92, 0.22],
  [0.26, 3.72, 0.3],
  [0.86, 0.36, 0.3],
  [2.76, -0.02, 0.26],
  [2.7, -0.62, 0.22],
  [1.8, -0.98, 0.3],
  [1.8, -9, 0],
];

/** Where the picture sits between the two sides, leaning back a little. */
export const SCREEN = { width: 5.52, height: 3.105, at: [0, 2.03, 0.3], lean: -0.177 } as const;

const DECK = { at: [0, 0.03, 1.78], lean: 0.197 } as const;
const STICK_X = -1.75;

export interface Machine {
  body: Group;
  /** Tilts from its foot. */
  stick: Group;
  play: Group;
  shuffle: Group;
  sign: Mesh;
  coinSlot: Group;
  coinLight: MeshStandardNodeMaterial;
  /** Lights every letter of the sign, or only some of them. */
  writeSign(text: string, lit?: (index: number) => boolean): void;
}

function outline(): Shape {
  const shape = new Shape();
  SIDE.forEach(([x, y, radius], i) => {
    const before = SIDE[(i + SIDE.length - 1) % SIDE.length] ?? SIDE[0];
    const after = SIDE[(i + 1) % SIDE.length] ?? SIDE[0];
    const toward = (to: [number, number, number] | undefined): [number, number] => {
      if (!to) return [x, y];
      const length = Math.hypot(to[0] - x, to[1] - y);
      return [x + ((to[0] - x) / length) * radius, y + ((to[1] - y) / length) * radius];
    };
    const [inX, inY] = toward(before);
    const [outX, outY] = toward(after);
    if (i === 0) shape.moveTo(inX, inY);
    else shape.lineTo(inX, inY);
    if (radius > 0) shape.quadraticCurveTo(x, y, outX, outY);
  });
  shape.closePath();
  return shape;
}

/** Lettering that stays readable where no light falls. */
function printed(map: CanvasTexture): MeshStandardNodeMaterial {
  const material = ownClay('#FFFFFF', { rough: 0.6, map, glow: '#FFFFFF', glowStrength: 0.3 });
  material.emissiveMap = map;
  material.transparent = true;
  return material;
}

const FONT = '"Apfel Grotezk", "Avenir Next", "Segoe UI", system-ui, sans-serif';

function sides(body: Group, black: Material): void {
  const shape = outline();
  const bevel = 0.05;
  const geometry = new ExtrudeGeometry(shape, {
    depth: WALL - bevel * 2,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelThickness: bevel,
    bevelSegments: 3,
    curveSegments: 10,
  });
  geometry.translate(0, 0, -WALL / 2 + bevel);
  geometry.rotateY(-Math.PI / 2);
  // The strip real machines have pressed into the edge of their side boards.
  const edge = shape
    .getSpacedPoints(420)
    .filter((p) => p.y > -8.5)
    .map((p) => new Vector3(0, p.y, p.x));
  const strip = new TubeGeometry(new CatmullRomCurve3(edge), 900, 0.026, 8);
  const lime = clay(LIME, { rough: 0.4, glow: LIME, glowStrength: 0.1 });
  for (const side of [-1, 1]) {
    const x = side * (WIDTH / 2 + WALL / 2);
    part(geometry, black, { at: [x, 0, 0] }, body);
    part(strip, lime, { at: [x, 0, 0], shadow: false }, body);
  }
}

function button(color: string, letter: string, ink: string): Group {
  const g = group();
  part(cylinder(0.36, 0.38, 0.07, 48), clay('#050506', { rough: 0.3 }), { at: [0, 0.035, 0] }, g);
  const cap = group([0, 0.1, 0], g);
  cap.name = 'cap';
  const plastic = clay(color, { rough: 0.24 });
  part(cylinder(0.27, 0.285, 0.14, 48), plastic, {}, cap);
  part(sphere(0.27, 32), plastic, { at: [0, 0.066, 0], scale: [1, 0.09, 1] }, cap);
  const print = drawnTexture(`hub button ${letter}`, 128, 128, (c) => {
    c.font = `700 74px ${FONT}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = ink;
    c.fillText(letter, 64, 70);
  });
  const face = ownClay('#FFFFFF', { rough: 0.24, map: print });
  face.transparent = true;
  part(
    cylinder(0.2, 0.2, 0.001, 32),
    face,
    { at: [0, 0.098, 0], turn: [0, Math.PI / 2, 0], shadow: false },
    cap,
  );
  return g;
}

function deck(body: Group, black: Material): Pick<Machine, 'stick' | 'play' | 'shuffle'> {
  const top = group([...DECK.at], body);
  top.rotation.x = DECK.lean;
  part(roundedBox(WIDTH, 0.5, 2.06, 0.08), black, { at: [0, -0.25, 0] }, top);

  const labels = drawnTexture('hub deck', 1600, 480, (c) => {
    c.fillStyle = '#c9cacf';
    c.font = `400 44px ${FONT}`;
    c.textAlign = 'center';
    c.fillText('Play', 1105, 400);
    c.fillText('Shuffle', 1325, 400);
    c.lineWidth = 6;
    c.lineCap = c.lineJoin = 'round';
    c.strokeStyle = '#c9cacf';
    for (const side of [-1, 1]) {
      const x = 362 + side * 176;
      c.beginPath();
      c.moveTo(x - side * 14, 206);
      c.lineTo(x + side * 8, 228);
      c.lineTo(x - side * 14, 250);
      c.stroke();
    }
  });
  const print = printed(labels);
  part(roundedBox(6.2, 0.001, 1.86, 0.0004, 1), print, { at: [0, 0.004, 0], shadow: false }, top);

  const metal = clay('#8D9096', { rough: 0.28, metal: 0.9 });
  part(cylinder(0.52, 0.55, 0.05, 56), clay('#08090A', { rough: 0.34 }), { at: [STICK_X, 0.025, 0] }, top);
  const stick = group([STICK_X, 0.03, 0], top);
  part(sphere(0.2, 28), clay('#0A0A0B', { rough: 0.35 }), { scale: [1, 0.55, 1] }, stick);
  part(cylinder(0.062, 0.075, 0.6, 24), metal, { at: [0, 0.3, 0] }, stick);
  part(sphere(0.285, 40), clay(LIME, { rough: 0.22 }), { at: [0, 0.72, 0] }, stick);

  const play = button(LIME, 'A', '#0D0D0D');
  play.position.set(1.18, 0, -0.06);
  const shuffle = button('#E9E9E4', 'B', '#0D0D0D');
  shuffle.position.set(2.03, 0, -0.06);
  top.add(play, shuffle);
  return { stick, play, shuffle };
}

/** Set into the front edge of the deck, where a hand resting on it finds it. */
function coinMech(body: Group): Pick<Machine, 'coinSlot' | 'coinLight'> {
  const coinSlot = group([2.42, -0.4, 2.84], body);
  coinSlot.rotation.x = DECK.lean;
  const steel = clay('#8E9096', { rough: 0.4, metal: 0.35 });
  part(roundedBox(0.62, 0.42, 0.05, 0.02), steel, {}, coinSlot);
  part(
    roundedBox(0.045, 0.3, 0.03, 0.01),
    clay('#020202', { rough: 0.9 }),
    { at: [-0.13, 0, 0.02] },
    coinSlot,
  );
  const coinLight = ownClay('#1A1D10', { rough: 0.4, glow: LIME, glowStrength: 0.9 });
  part(roundedBox(0.16, 0.24, 0.03, 0.012), coinLight, { at: [0.14, 0, 0.02], shadow: false }, coinSlot);
  const words = drawnTexture('hub coin', 512, 96, (c) => {
    c.fillStyle = '#c9cacf';
    c.font = `400 58px ${FONT}`;
    c.textAlign = 'right';
    c.textBaseline = 'middle';
    c.fillText('Insert coin', 500, 50);
  });
  const print = printed(words);
  part(new PlaneGeometry(1.5, 0.28), print, { at: [-1.16, 0, 0.012], shadow: false }, coinSlot);
  return { coinSlot, coinLight };
}

function signboard(body: Group): Pick<Machine, 'sign' | 'writeSign'> {
  const width = 2048;
  const height = 400;
  let context: CanvasRenderingContext2D | null = null;
  const texture = drawnTexture('hub sign', width, height, (c) => {
    context = c;
  });
  const material = ownClay('#0B0C0D', { rough: 0.22, glow: '#FFFFFF', glowStrength: 0.92 });
  material.emissiveMap = texture;
  const sign = part(roundedBox(WIDTH, 1.25, 0.08, 0.03), material, { at: [0, 4.61, 1.02] }, body);
  sign.rotation.x = 0.157;
  // A rounded box repeats its picture on every side, so only the front may light up.
  const position = sign.geometry.getAttribute('position');
  const uv = sign.geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) {
    const front = position.getZ(i) > 0.02;
    uv.setXY(i, front ? position.getX(i) / WIDTH + 0.5 : 0, front ? position.getY(i) / 1.25 + 0.5 : 0);
  }

  const writeSign: Machine['writeSign'] = (text, lit = () => true) => {
    const c = context;
    if (!c) return;
    c.fillStyle = '#000';
    c.fillRect(0, 0, width, height);
    c.font = `700 292px ${FONT}`;
    c.letterSpacing = '-8px';
    c.textBaseline = 'middle';
    let x = 100;
    [...text].forEach((letter, i) => {
      c.fillStyle = lit(i) ? '#F7F7F2' : '#17181a';
      c.fillText(letter, x, height / 2 + 16);
      x += c.measureText(letter).width;
    });
    texture.needsUpdate = true;
  };
  return { sign, writeSign };
}

/** The arcade machine, seen from the player's side. Its foot is far below, out of the picture. */
export function buildMachine(): Machine {
  const body = group();
  const black = clay('#141517', { rough: 0.5 });
  const inner = clay('#08090A', { rough: 0.6 });
  sides(body, black);

  part(roundedBox(WIDTH, 0.1, 2.9, 0.04), black, { at: [0, 5.2, -0.5] }, body);
  part(roundedBox(WIDTH, 1.1, 0.1, 0.04), inner, { at: [0, 3.84, 0.5], turn: [1.3, 0, 0] }, body);
  const slot = clay('#010101', { rough: 1 });
  for (let i = 0; i < 9; i++) {
    for (const side of [-1, 1]) {
      const x = side * 1.7 + (i - 4) * 0.13;
      part(
        roundedBox(0.05, 0.5, 0.02, 0.01, 1),
        slot,
        { at: [x, 3.79, 0.6], turn: [1.3, 0, 0], shadow: false },
        body,
      );
    }
  }
  // Trim above and below the sign, round enough to catch a clean line of light.
  part(roundedBox(WIDTH, 0.13, 0.2, 0.06, 5), black, { at: [0, 5.23, 1.11] }, body);
  part(roundedBox(WIDTH, 0.13, 0.2, 0.06, 5), black, { at: [0, 3.99, 0.93] }, body);
  const [, screenY, screenZ] = SCREEN.at;
  part(
    roundedBox(WIDTH, 3.9, 0.1, 0.03),
    inner,
    { at: [0, screenY, screenZ - 0.1], turn: [SCREEN.lean, 0, 0] },
    body,
  );
  part(roundedBox(WIDTH, 8, 0.1, 0.03), black, { at: [0, -5, 1.75] }, body);

  return { body, ...deck(body, black), ...coinMech(body), ...signboard(body) };
}
