import { BackSide, CylinderGeometry, Group, Path, Shape, ShapeGeometry, Vector3 } from 'three/webgpu';
import { drawnTexture, FONT } from '../../engine/labels.ts';
import { clay, INK, ownClay } from '../../engine/materials.ts';
import { TAU } from '../../engine/math.ts';
import { bake, capsule, extruded, group, part, roundedBox, torus } from '../../engine/models/shapes.ts';
import { createSign, SIGN } from './sign.ts';
import { HOLES } from './sim.ts';

/** Slope of the deck towards the player, in radians. */
export const TILT = 0.3;
export const HOLE_RADIUS = 0.62;
/** Distance between holes across and down the deck. */
export const PITCH = { x: 1.8, z: 1.7 };
export const DECK = { w: PITCH.x * 3 + 0.3, d: PITCH.z * 3 + 0.25 };
/** Top of the shelf behind the deck, where the sign and the dodo stand. */
export const SHELF = { y: 1.02, z: -2.98 };

const MUSTARD = '#F0A23A';
const CORAL = '#DB4A30';
const CREAM = '#F6E8C8';

/** Middle of a hole in deck space, `height` above the deck. */
export function holeAt(hole: number, height: number, out: Vector3): Vector3 {
  return out.set(((hole % 3) - 1) * PITCH.x, height, (Math.floor(hole / 3) - 1) * PITCH.z);
}

const deckTexture = (numbers: boolean) =>
  drawnTexture(`fw-deck-${numbers}`, 1140, 1070, (ctx, w, h) => {
    const unit = w / DECK.w;
    ctx.fillStyle = '#5B45B0';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#6650BF';
    for (let i = 0; i < 16; i++) {
      const angle = (i / 16) * TAU;
      ctx.beginPath();
      ctx.moveTo(w / 2, h / 2);
      ctx.arc(w / 2, h / 2, w, angle, angle + TAU / 32);
      ctx.fill();
    }
    ctx.lineWidth = 0.05 * unit;
    ctx.strokeStyle = '#F0A23A';
    ctx.beginPath();
    ctx.roundRect(0.1 * unit, 0.1 * unit, w - 0.2 * unit, h - 0.2 * unit, 0.3 * unit);
    ctx.stroke();
    const at = new Vector3();
    for (let hole = 0; hole < HOLES; hole++) {
      holeAt(hole, 0, at);
      const x = w / 2 + at.x * unit;
      const y = h / 2 + at.z * unit;
      ctx.fillStyle = '#4A3796';
      ctx.beginPath();
      ctx.arc(x, y, 0.84 * unit, 0, TAU);
      ctx.fill();
      if (!numbers) continue;
      const nx = x - 0.7 * unit;
      const ny = y + 0.62 * unit;
      ctx.fillStyle = CREAM;
      ctx.beginPath();
      ctx.arc(nx, ny, 0.16 * unit, 0, TAU);
      ctx.fill();
      ctx.fillStyle = INK;
      ctx.font = `800 ${0.23 * unit}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText(String(hole + 1), nx, ny + 0.082 * unit);
    }
  });

/** The play surface with nine real holes cut through it. */
function deckTop(numbers: boolean) {
  const { w, d } = DECK;
  const shape = new Shape();
  shape
    .moveTo(-w / 2, -d / 2)
    .lineTo(w / 2, -d / 2)
    .lineTo(w / 2, d / 2)
    .lineTo(-w / 2, d / 2)
    .closePath();
  const at = new Vector3();
  for (let hole = 0; hole < HOLES; hole++) {
    holeAt(hole, 0, at);
    shape.holes.push(new Path().absarc(at.x, -at.z, HOLE_RADIUS, 0, TAU, true));
  }
  const geometry = new ShapeGeometry(shape, 40);
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / w + 0.5, uv.getY(i) / d + 0.5);
  const paint = clay('#FFFFFF', { rough: 0.5, map: deckTexture(numbers) });
  const top = part(geometry, paint, { turn: [-TAU / 4, 0, 0] });
  // The deck only has a top side, so it cannot shade the holes. The dark tubes do that.
  top.castShadow = false;
  return top;
}

function tubes(): Group {
  const g = new Group();
  const wall = clay('#2A1C4A', { rough: 0.9, side: BackSide });
  const tube = new CylinderGeometry(HOLE_RADIUS, HOLE_RADIUS, 1.7, 36);
  const at = new Vector3();
  for (let hole = 0; hole < HOLES; hole++) {
    holeAt(hole, -0.85, at);
    // No lid: the top cap faces up, and only back faces are drawn.
    part(tube, wall, { at: [at.x, at.y, at.z], shadow: false }, g);
  }
  return bake(g);
}

/** Height of the deck surface above z, seen from the side. */
const slope = (z: number) => -z * Math.tan(TILT);
type Outline = [number, number][];

/** Outlines are drawn as [z, y] from the side and turned to stand along the cabinet. */
function sidePanel(side: 1 | -1): Group {
  const g = group([side * (DECK.w / 2 + 0.17), 0, 0]);
  g.rotation.y = TAU / 4;
  const flip = (outline: Outline): Outline => outline.map(([z, y]) => [-z, y]);
  const profile: Outline = [
    [2.72, -4.4],
    [3.02, -1.3],
    [2.98, slope(2.98) + 0.3],
    [2.8, slope(2.8) + 0.42],
    [-2.3, slope(-2.3) + 0.42],
    [-2.7, 1.42],
    [-3.5, 1.42],
    [-3.5, -4.4],
  ];
  part(extruded('fw-side', flip(profile), 0.16, 0.05), clay(MUSTARD, { rough: 0.5 }), {}, g);
  const stripe = (key: string, from: number, to: number, color: string) => {
    const outline: Outline = [
      [2.88, slope(2.88) - from],
      [-3.42, slope(-3.42) - from],
      [-3.42, slope(-3.42) - to],
      [2.84, slope(2.84) - to],
    ];
    part(extruded(key, flip(outline), 0.17, 0.052), clay(color, { rough: 0.5 }), {}, g);
  };
  stripe('fw-stripe-1', 0.25, 0.75, CORAL);
  stripe('fw-stripe-2', 0.95, 1.2, CREAM);
  stripe('fw-stripe-3', 1.4, 1.52, '#5B45B0');
  const burst: Outline = Array.from({ length: 20 }, (_, i) => {
    const radius = i % 2 ? 0.52 : 0.86;
    return [Math.cos((i / 20) * TAU) * radius - 0.4, Math.sin((i / 20) * TAU) * radius - 2.35];
  });
  part(extruded('fw-burst', flip(burst), 0.17, 0.055), clay(CREAM, { rough: 0.5 }), {}, g);
  return g;
}

function body(): Group {
  const g = new Group();
  const { w } = DECK;
  const coral = clay(CORAL, { rough: 0.5 });
  const ink = clay(INK, { rough: 0.5 });
  part(roundedBox(w + 0.2, 3.5, 0.4, 0.1), coral, { at: [0, -2.72, 2.62] }, g);
  // The shelf ends above the bottoms of the back row's tubes, which lean in under it.
  part(roundedBox(w + 0.2, 1.35, 0.86, 0.1), coral, { at: [0, SHELF.y - 0.675, SHELF.z] }, g);
  part(capsule(0.17, w - 0.1), ink, { at: [0, slope(2.72) + 0.06, 2.78], turn: [0, 0, TAU / 4] }, g);
  // Coin door
  part(roundedBox(1.9, 1.5, 0.1, 0.08), ink, { at: [0, -2.3, 2.84] }, g);
  const slot = clay('#FFFFFF', { glow: '#FF6A2B', glowStrength: 1 });
  for (const x of [-0.42, 0.42]) {
    part(roundedBox(0.56, 0.78, 0.08, 0.06), clay('#3A3C48', { rough: 0.4 }), { at: [x, -2.2, 2.9] }, g);
    part(roundedBox(0.07, 0.34, 0.04, 0.015, 1), slot, { at: [x, -2.12, 2.95], shadow: false }, g);
  }
  part(roundedBox(w, 0.24, 0.06, 0.02, 1), clay(MUSTARD), { at: [0, -1.25, 2.82] }, g);
  part(roundedBox(w, 0.1, 0.06, 0.02, 1), clay(CREAM), { at: [0, -1.48, 2.82] }, g);
  g.add(sidePanel(1), sidePanel(-1));
  return bake(g);
}

export function createCabinet(numbers: boolean) {
  const root = new Group();
  root.add(body());
  const deck = group([0, 0, 0], root);
  deck.rotation.x = TILT;
  deck.add(deckTop(numbers), tubes());

  const pads = {
    plain: clay(CREAM, { rough: 0.45 }),
    aim: clay('#C6FE1E', { rough: 0.45, glow: '#C6FE1E', glowStrength: 0.25 }),
    danger: clay('#FF7A00', { rough: 0.45, glow: '#FF6A00', glowStrength: 0.22 }),
  };
  const at = new Vector3();
  const rims = Array.from({ length: HOLES }, (_, hole) => {
    holeAt(hole, 0.03, at);
    return part(
      torus(HOLE_RADIUS + 0.07, 0.1),
      pads.plain,
      { at: [at.x, at.y, at.z], turn: [TAU / 4, 0, 0] },
      deck,
    );
  });

  const strip = ownClay('#1A1015', { glow: '#FFB45A', glowStrength: 1 });
  for (const side of [-1, 1]) {
    const at: [number, number, number] = [side * (DECK.w / 2 + 0.17), 0.48, 0];
    part(capsule(0.065, DECK.d - 0.2), strip, { at, turn: [TAU / 4, 0, 0], shadow: false }, deck);
  }

  const sign = createSign();
  sign.root.position.set(-0.62, SHELF.y + SIGN.h / 2 + 0.02, SHELF.z + 0.12);
  sign.root.rotation.x = -0.24;
  root.add(sign.root);

  return {
    root,
    deck,
    rims,
    pads,
    strip,
    sign,
  };
}
