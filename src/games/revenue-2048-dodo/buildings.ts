import { float, mix } from 'three/tsl';
import { Group, type Material, type MeshStandardNodeMaterial, type Node, PlaneGeometry } from 'three/webgpu';
import { drawnTexture, FONT } from '../../engine/labels.ts';
import { clay, INK, LIME, ownClay } from '../../engine/materials.ts';
import { lerp } from '../../engine/math.ts';
import { bake, cone, cylinder, group, part, roundedBox, sphere } from '../../engine/models/shapes.ts';
import { labelFor, TOP_LEVEL } from './sim.ts';

/** Every building stands on the same square, so the board stays a grid whatever is built on it. */
export const FOOT = 1.04;
/** Level of the 2048 tile, the first one with a crown. */
export const CROWN_LEVEL = 11;

/**
 * Low enough that, from the play camera, a tower never covers the label of the block behind it.
 * Growth slows down after the crowned tower for the same reason.
 */
export const heightOf = (level: number) =>
  level <= CROWN_LEVEL
    ? lerp(0.36, 1.24, level / CROWN_LEVEL)
    : lerp(1.24, 1.3, (level - CROWN_LEVEL) / (TOP_LEVEL - CROWN_LEVEL));

interface Paint {
  wall: string;
  roof: string;
  /** Lettering, ink when left out. */
  text?: string;
}

/** Paper, sand and brick for small sums, then glass, then brand lime at a billion. */
const PAINT: Paint[] = [
  { wall: '#EFE0C2', roof: '#FFF9EA' },
  { wall: '#EDBE55', roof: '#FFE28F' },
  { wall: '#EC9236', roof: '#FFBD6B' },
  { wall: '#E06A38', roof: '#FF9F70' },
  { wall: '#CF4848', roof: '#FF8F86' },
  { wall: '#C03E76', roof: '#FF97BF' },
  { wall: '#924BB8', roof: '#D9A5F7' },
  { wall: '#5F4EC4', roof: '#B3A7FF' },
  { wall: '#3768CC', roof: '#93B9FF' },
  { wall: '#218AB0', roof: '#86E0F7' },
  { wall: '#1C946C', roof: '#7FEDC4' },
  { wall: '#262B18', roof: LIME },
  { wall: '#4E5A78', roof: '#C3CDE2' },
  { wall: '#B9822A', roof: '#FFD45C' },
  { wall: '#A84335', roof: '#FFA48F' },
  { wall: '#2E2A3A', roof: '#F6F2FF' },
  { wall: '#15160F', roof: INK, text: LIME },
];

const paintOf = (level: number) => PAINT[level] ?? { wall: '#EFE0C2', roof: '#FFF9EA' };
export const roofColor = (level: number) => paintOf(level).roof;
export const wallColor = (level: number) => paintOf(level).wall;

const glass = clay('#33415E', { rough: 0.18, metal: 0.35 });
/** Windows with the light on. The view turns them up as evening falls. */
export const LIT = clay('#FFE3A8', { rough: 0.6, glow: '#FFBE5C', glowStrength: 0.55 });
const plaster = clay('#FFF6E4', { rough: 0.8 });
const timber = clay('#7A4B2C', { rough: 0.75 });

/** Runs `build` for the three sides a player can see. In each group the wall faces +z. */
function sides(parent: Group, build: (side: Group, turn: number) => void): void {
  [0, 1, -1].forEach((turn, i) => {
    const side = group([0, 0, 0], parent);
    side.rotation.y = (turn * Math.PI) / 2;
    build(side, i);
  });
}

/** Whether a given window has its light on. Fixed, so a building always looks the same. */
const lightOn = (level: number, a: number, b: number) => ((level * 7 + a * 5 + b * 11) * 13) % 7 < 3;

/** A striped canopy sloping down from the wall. */
function awning(side: Group, y: number, width: number, stripes: number, color: Material): void {
  const w = width / stripes;
  for (let i = 0; i < stripes; i++) {
    part(
      roundedBox(w, 0.035, 0.17, 0.012, 1),
      i % 2 ? plaster : color,
      { at: [(i - (stripes - 1) / 2) * w, y, FOOT / 2 + 0.015], turn: [0.62, 0, 0] },
      side,
    );
  }
}

function kiosk(level: number, h: number): Group {
  const g = new Group();
  const wall = clay(paintOf(level).wall, { rough: 0.7 });
  part(roundedBox(FOOT, 0.05, FOOT, 0.02, 1), plaster, { at: [0, 0.025, 0] }, g);
  part(roundedBox(FOOT * 0.88, h - 0.06, FOOT * 0.88, 0.03, 2), wall, { at: [0, h / 2 - 0.01, 0] }, g);
  sides(g, (side) => {
    part(roundedBox(0.6, h * 0.4, 0.03, 0.01, 1), glass, { at: [0, h * 0.46, FOOT * 0.44] }, side);
    part(roundedBox(0.68, 0.035, 0.12, 0.012, 1), timber, { at: [0, h * 0.26, FOOT * 0.46] }, side);
    awning(
      side,
      h - 0.09,
      FOOT * 0.94,
      7,
      clay(level === 0 ? '#E2574C' : paintOf(level).wall, { rough: 0.7 }),
    );
  });
  return g;
}

function shop(level: number, h: number): Group {
  const g = new Group();
  const wall = clay(paintOf(level).wall, { rough: 0.75 });
  part(roundedBox(FOOT, h - 0.04, FOOT, 0.04, 2), wall, { at: [0, h / 2 - 0.02, 0] }, g);
  sides(g, (side, i) => {
    const front = FOOT / 2;
    part(roundedBox(0.56, 0.19, 0.03, 0.01, 1), LIT, { at: [-0.16, 0.14, front] }, side);
    part(roundedBox(0.18, 0.25, 0.03, 0.01, 1), timber, { at: [0.3, 0.125, front] }, side);
    awning(side, 0.29, FOOT * 0.92, 7, clay(paintOf(level).roof, { rough: 0.7 }));
    const floors = level - 2;
    const room = (h - 0.4) / floors;
    for (let floor = 0; floor < floors; floor++) {
      for (let n = -1; n <= 1; n++) {
        const at: [number, number, number] = [n * 0.3, 0.38 + room * (floor + 0.5), front];
        part(
          roundedBox(0.17, Math.min(0.15, room * 0.8), 0.03, 0.01, 1),
          lightOn(level, floor + i, n + 1) ? LIT : glass,
          { at },
          side,
        );
      }
    }
  });
  return g;
}

function office(level: number, h: number): Group {
  const g = new Group();
  const wall = clay(paintOf(level).wall, { rough: 0.6 });
  part(roundedBox(FOOT, h - 0.04, FOOT, 0.035, 2), wall, { at: [0, h / 2 - 0.02, 0] }, g);
  const floors = level - 2;
  const room = (h - 0.14) / floors;
  sides(g, (side, i) => {
    for (let floor = 0; floor < floors; floor++) {
      const y = 0.06 + room * (floor + 0.5);
      part(roundedBox(FOOT * 0.9, room * 0.56, 0.03, 0.01, 1), glass, { at: [0, y, FOOT / 2] }, side);
      for (let n = 0; n < 5; n++) {
        if (!lightOn(level, floor * 2 + i, n)) continue;
        const at: [number, number, number] = [(n - 2) * 0.18, y, FOOT / 2 + 0.004];
        part(roundedBox(0.13, room * 0.44, 0.03, 0.01, 1), LIT, { at }, side);
      }
    }
  });
  return g;
}

function tower(level: number, h: number): Group {
  const g = new Group();
  const { wall, roof } = paintOf(level);
  const frame = clay(wall, { rough: 0.45, metal: 0.1 });
  const fin = clay(roof, { rough: 0.5 });
  part(roundedBox(FOOT * 0.95, h - 0.04, FOOT * 0.95, 0.03, 2), glass, { at: [0, h / 2 - 0.02, 0] }, g);
  part(roundedBox(FOOT, 0.2, FOOT, 0.03, 2), frame, { at: [0, 0.1, 0] }, g);
  part(roundedBox(FOOT, 0.08, FOOT, 0.03, 2), frame, { at: [0, h * 0.58, 0] }, g);
  sides(g, (side, i) => {
    part(roundedBox(0.34, 0.13, 0.03, 0.01, 1), LIT, { at: [0, 0.075, FOOT / 2] }, side);
    for (let n = 0; n < 6; n++) {
      const x = (n - 2.5) * 0.196;
      part(roundedBox(0.05, h - 0.1, 0.05, 0.015, 1), fin, { at: [x, h / 2, FOOT * 0.475] }, side);
    }
    for (let floor = 0; floor < 7; floor++) {
      for (let n = 0; n < 5; n++) {
        if (!lightOn(level, floor + i * 3, n)) continue;
        const at: [number, number, number] = [(n - 2) * 0.196, 0.27 + (floor * (h - 0.4)) / 6.4, FOOT * 0.47];
        part(roundedBox(0.12, 0.075, 0.02, 0.008, 1), LIT, { at }, side);
      }
    }
  });
  if (level >= CROWN_LEVEL) crown(g, level, h);
  return g;
}

/** A glowing rim and four beacons, kept to the edge so the label stays clear. */
function crown(g: Group, level: number, h: number): void {
  const color = level === CROWN_LEVEL || level === TOP_LEVEL ? LIME : paintOf(level).roof;
  const glow = clay(color, { glow: color, glowStrength: 0.75 });
  const half = FOOT / 2;
  for (let i = 0; i < 4; i++) {
    const arm = group([0, 0, 0], g);
    arm.rotation.y = (i * Math.PI) / 2;
    part(roundedBox(FOOT * 0.94, 0.07, 0.05, 0.02, 2), glow, { at: [0, h + 0.03, half], shadow: false }, arm);
    part(cylinder(0.05, 0.07, 0.16, 12), clay(paintOf(level).wall), { at: [half, h + 0.04, half] }, arm);
    part(cone(0.055, 0.2, 12), glow, { at: [half, h + 0.21, half], shadow: false }, arm);
    part(sphere(0.03, 8), glow, { at: [half, h + 0.32, half], shadow: false }, arm);
  }
}

/** Roof sign: the label as large as the roof allows, in the same place on every building. */
function signTexture(level: number) {
  const { wall, roof, text = INK } = paintOf(level);
  const label = labelFor(2 ** level);
  return drawnTexture(`roof ${label}`, 320, 320, (ctx, w, h) => {
    ctx.fillStyle = wall;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = roof;
    ctx.beginPath();
    ctx.roundRect(w * 0.035, h * 0.035, w * 0.93, h * 0.93, w * 0.1);
    ctx.fill();
    ctx.fillStyle = text;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.letterSpacing = '-0.03em';
    const tall = h * 0.46;
    ctx.font = `900 ${tall}px ${FONT}`;
    const size = Math.min(tall, (tall * w * 0.86) / ctx.measureText(label).width);
    ctx.font = `900 ${size}px ${FONT}`;
    const box = ctx.measureText(label);
    // The camera looks down at a slant, which flattens letters, so long labels are drawn taller.
    const stretch = Math.min(1.45, tall / size);
    // A little above the middle, clear of a taller block in front.
    ctx.translate(w / 2, h * 0.455);
    ctx.scale(1, stretch);
    ctx.fillText(label, -size * 0.015, (box.actualBoundingBoxAscent - box.actualBoundingBoxDescent) / 2);
  });
}

const signs: MeshStandardNodeMaterial[] = [];
function signMaterial(level: number): MeshStandardNodeMaterial {
  const made = signs[level];
  if (made) return made;
  const material = ownClay('#FFFFFF', { rough: 0.75, map: signTexture(level) });
  // Neighbours throw long shadows. On a sign they stay faint, or labels would be hard to read.
  material.receivedShadowNode = (shadow: Node<'float'> = float(1)) => mix(shadow, float(1), 0.6);
  signs[level] = material;
  return material;
}

/** One building with its base at y = 0. Clone it: clones share everything. */
export function building(level: number): Group {
  const h = heightOf(level);
  const make = level < 3 ? kiosk : level < 6 ? shop : level < 9 ? office : tower;
  const model = make(level, h);
  const edge = clay(paintOf(level).wall, { rough: 0.6 });
  part(roundedBox(FOOT, 0.07, FOOT, 0.03, 2), edge, { at: [0, h - 0.035, 0] }, model);
  const baked = bake(model);
  const sign = part(
    new PlaneGeometry(FOOT * 0.965, FOOT * 0.965),
    signMaterial(level),
    { at: [0, h + 0.004, 0], turn: [-Math.PI / 2, 0, 0] },
    baked,
  );
  sign.castShadow = false;
  return baked;
}
