import {
  mix,
  mx_noise_float,
  positionWorld,
  smoothstep,
  color as tslColor,
  uniform,
  uv,
  vec3,
} from 'three/tsl';
import { Color, Group, type Mesh, type MeshStandardNodeMaterial, PlaneGeometry } from 'three/webgpu';
import { labelTexture } from '../../engine/labels.ts';
import { clay, ownClay } from '../../engine/materials.ts';
import { bake, cylinder, group, part, roundedBox, sphere, torus } from '../../engine/models/shapes.ts';
import { COLS, ROWS, RULES } from './sim.ts';

export const brass = clay('#D8A23C', { rough: 0.26, metal: 0.72 });
const oldBrass = clay('#A87A2C', { rough: 0.4, metal: 0.65 });

/** Polished wood. The grain runs up unless `lying`. */
export function wood(dark: string, light: string, lying = false): MeshStandardNodeMaterial {
  const material = ownClay('#FFFFFF', { rough: 0.42 });
  const { x, y, z } = positionWorld;
  const [along, across] = lying ? [x, y] : [y, x];
  const grain = mx_noise_float(vec3(across.mul(2.6), along.mul(0.16), z.mul(1.4)));
  const fine = mx_noise_float(vec3(across.mul(14), along.mul(0.5), z.mul(6)));
  const tone = grain.mul(0.5).add(0.5).add(fine.mul(0.16)).clamp(0, 1);
  material.colorNode = mix(tslColor(dark), tslColor(light), tone);
  return material;
}

const walnut = wood('#4A2413', '#7A4122');
const walnutBeam = wood('#4A2413', '#7A4122', true);
/** Leather of the preview boxes. */
const lining = clay('#0F2F25', { rough: 0.85 });

/** The leather back of the well: a quiet grid to count by, and a red blush at the top when it gets tight. */
function leather() {
  const danger = uniform(0);
  const accent = uniform(new Color('#C6FE1E'));
  const material = ownClay('#FFFFFF', { rough: 0.78 });
  const cell = uv().mul(vec3(COLS, ROWS, 1).xy);
  const grain = mx_noise_float(vec3(cell.mul(5), 0))
    .mul(0.5)
    .add(0.5);
  const cloud = mx_noise_float(vec3(cell.mul(0.35), 3))
    .mul(0.5)
    .add(0.5);
  const hide = mix(tslColor('#0B2E23'), tslColor('#154736'), cloud.mul(0.7).add(grain.mul(0.3)));
  const stripe = cell.x.mul(0.5).fract().step(0.5).mul(0.07).add(1);
  const toEdge = cell.fract().sub(0.5).abs();
  const line = smoothstep(0.462, 0.492, toEdge.x.max(toEdge.y));
  const stitched = mix(hide.mul(stripe), mix(tslColor('#4F8C70'), accent, 0.22), line.mul(0.26));
  const high = smoothstep(ROWS - RULES.dangerRows - 1.5, ROWS, cell.y).mul(danger);
  material.colorNode = mix(stitched, tslColor('#B3202A'), high.mul(0.62));
  material.emissiveNode = tslColor('#B3202A').mul(high.mul(0.22));
  return { material, danger, accent };
}

function plate(text: string, w: number, h: number): Group {
  const g = new Group();
  part(roundedBox(w + 0.12, h + 0.12, 0.12, 0.05, 2), oldBrass, {}, g);
  const face = clay('#FFFFFF', {
    rough: 0.4,
    metal: 0.25,
    map: labelTexture(text, {
      color: '#3A1F08',
      background: '#EFC468',
      width: Math.round((w / h) * 128),
      height: 128,
      size: 96,
    }),
  });
  part(new PlaneGeometry(w, h), face, { at: [0, 0, 0.065], shadow: false }, g);
  return g;
}

/** A shallow wooden box with a brass rim, open to the front, for the pieces beside the well. */
function niche(w: number, h: number): Group {
  const g = new Group();
  part(new PlaneGeometry(w, h), lining, { at: [0, 0, -0.42] }, g);
  for (const side of [-1, 1]) {
    part(roundedBox(0.36, h + 0.72, 1.1, 0.1), walnut, { at: [side * (w / 2 + 0.18), 0, 0] }, g);
    part(roundedBox(w + 0.72, 0.36, 1.1, 0.1), walnutBeam, { at: [0, side * (h / 2 + 0.18), 0] }, g);
    part(roundedBox(0.1, h, 0.16, 0.04, 2), brass, { at: [side * (w / 2 - 0.04), 0, 0.5] }, g);
    part(roundedBox(w, 0.1, 0.16, 0.04, 2), brass, { at: [0, side * (h / 2 - 0.04), 0.5] }, g);
  }
  return g;
}

/** Where a preview piece hangs, and how large it is. */
export interface Peg {
  x: number;
  y: number;
  size: number;
}
interface Pegs {
  hold: Peg;
  next: [Peg, Peg, Peg];
}

/** Beside the well on wide screens. */
const BESIDE: Pegs = {
  hold: { x: -8.35, y: 17.25, size: 0.82 },
  next: [
    { x: 8.35, y: 17.25, size: 0.82 },
    { x: 8.35, y: 14.35, size: 0.62 },
    { x: 8.35, y: 11.95, size: 0.62 },
  ],
};
/** In a strip on top of it on narrow ones. */
const ABOVE: Pegs = {
  hold: { x: -4.2, y: 22.32, size: 0.62 },
  next: [
    { x: -0.52, y: 22.32, size: 0.62 },
    { x: 2.02, y: 22.32, size: 0.55 },
    { x: 4.44, y: 22.32, size: 0.55 },
  ],
};

function wings(): Group {
  const g = new Group();
  const box = (x: number, top: number, bottom: number, label: string) => {
    const model = niche(4.1, top - bottom);
    model.position.set(x, (top + bottom) / 2, 0);
    g.add(model);
    const sign = plate(label, 1.9, 0.72);
    sign.position.set(x, top + 0.2, 0.62);
    g.add(sign);
    for (const y of [top - 1, bottom + 1]) {
      part(roundedBox(0.7, 0.34, 0.5, 0.08), brass, { at: [Math.sign(x) * 5.98, y, 0.1] }, g);
    }
  };
  box(BESIDE.hold.x, 19.2, 15.4, 'Hold');
  box(BESIDE.hold.x * -1, 19.2, 10.6, 'Next');
  return g;
}

function cornice(): Group {
  const g = group([0, 21, 0]);
  part(roundedBox(12.6, 0.4, 2.1, 0.12), walnutBeam, { at: [0, 0.2, 0] }, g);
  part(roundedBox(13.2, 0.3, 2.5, 0.12), walnutBeam, { at: [0, 0.52, 0] }, g);
  part(roundedBox(13.3, 0.1, 2.6, 0.04, 2), brass, { at: [0, 0.7, 0] }, g);
  const crest = plate('Ledger', 3.4, 0.86);
  crest.position.set(0, -0.48, 0.92);
  g.add(crest);
  for (const side of [-1, 1]) {
    part(cylinder(0.24, 0.34, 0.3, 24), brass, { at: [side * 5.8, 0.88, 0.3] }, g);
    part(sphere(0.36, 22), brass, { at: [side * 5.8, 1.28, 0.3] }, g);
  }
  return g;
}

function strip(): Group {
  const g = new Group();
  const hold = niche(3, 1.9);
  hold.position.set(ABOVE.hold.x, 22.32, 0);
  const next = niche(7.6, 1.9);
  next.position.set(1.98, 22.32, 0);
  g.add(hold, next);
  for (const [text, x] of [
    ['Hold', ABOVE.hold.x],
    ['Next', 1.98],
  ] as const) {
    const sign = plate(text, 2.1, 0.78);
    sign.position.set(x, 20.52, 0.92);
    g.add(sign);
  }
  return g;
}

/** Posts, sill and beam around the well itself. */
function frame(): Group {
  const g = new Group();
  for (const side of [-1, 1]) {
    part(roundedBox(0.86, 22.6, 1.7, 0.14), walnut, { at: [side * 5.52, 10, 0] }, g);
    part(roundedBox(0.12, ROWS, 1.1, 0.04, 2), brass, { at: [side * 5.07, 10, 0.1] }, g);
    part(cylinder(0.2, 0.2, 19.4, 20), brass, { at: [side * 5.52, 10, 0.86] }, g);
    for (const y of [0.3, 19.7]) {
      part(cylinder(0.32, 0.32, 0.34, 24), brass, { at: [side * 5.52, y, 0.86] }, g);
      part(torus(0.3, 0.07), oldBrass, { at: [side * 5.52, y, 0.86], turn: [Math.PI / 2, 0, 0] }, g);
    }
  }
  part(roundedBox(11.9, 1, 1.9, 0.12), walnutBeam, { at: [0, 20.52, 0] }, g);
  part(roundedBox(10.2, 0.12, 1.3, 0.04, 2), brass, { at: [0, 20.04, 0.24] }, g);
  part(roundedBox(10.2, 0.12, 1.3, 0.04, 2), brass, { at: [0, -0.07, 0.1] }, g);
  part(roundedBox(12.4, 1.1, 2.2, 0.14), walnutBeam, { at: [0, -0.68, 0] }, g);
  part(roundedBox(12.6, 0.12, 2.3, 0.05, 2), brass, { at: [0, -1.12, 0] }, g);
  return g;
}

export function createCabinet() {
  const root = new Group();
  const { material, danger, accent } = leather();
  const back = part(new PlaneGeometry(COLS, ROWS), material, { at: [0, ROWS / 2, -0.5] });
  back.castShadow = false;
  const beside = bake(new Group().add(wings(), cornice()));
  const above = bake(strip());
  root.add(back, bake(frame()), beside, above);

  // One glass bead under each column: they light up line by line until the next level.
  const lit = ownClay('#C6FE1E', { rough: 0.3, glow: '#C6FE1E', glowStrength: 0.9 });
  const unlit = clay('#3B2A1C', { rough: 0.25 });
  const beads: Mesh[] = [];
  for (let col = 0; col < COLS; col++) {
    const x = col - COLS / 2 + 0.5;
    part(cylinder(0.25, 0.25, 0.1, 24), oldBrass, { at: [x, -0.6, 1.1], turn: [Math.PI / 2, 0, 0] }, root);
    beads.push(
      part(sphere(0.18, 16), unlit, { at: [x, -0.6, 1.14], scale: [1, 1, 0.6], shadow: false }, root),
    );
  }

  return {
    root,
    /** 0 calm, 1 the full red blush. */
    danger,
    /** Shows the previews beside the well or above it. */
    arrange(wide: boolean): Pegs {
      beside.visible = wide;
      above.visible = !wide;
      return wide ? BESIDE : ABOVE;
    },
    setLevel(color: string, linesDone: number) {
      accent.value.set(color);
      lit.color.set(color);
      lit.emissive.set(color);
      beads.forEach((bead, i) => {
        bead.material = i < linesDone ? lit : unlit;
      });
    },
  };
}
