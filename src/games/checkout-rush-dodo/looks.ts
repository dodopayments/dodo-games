import type { Group } from 'three/webgpu';
import { clay, INK } from '../../engine/materials.ts';
import {
  capsule,
  cone,
  cylinder,
  group,
  part,
  roundedBox,
  sphere,
  torus,
} from '../../engine/models/shapes.ts';

/** Head centre, for hats and hair, is the origin. The head is 0.3 in radius. */
type Wear = (head: Group) => void;
/** Torso middle is the origin. It is about 0.33 in radius and 0.75 tall. */
type Dress = (torso: Group) => void;

export interface Look {
  skin: string;
  top: string;
  legs: string;
  shoes: string;
  /** Whole-body size, 1 for an average adult. */
  tall: number;
  wide: number;
  head: Wear[];
  body: Dress[];
}

const fabric = (color: string) => clay(color, { rough: 0.85 });

const crop =
  (color: string): Wear =>
  (head) => {
    part(sphere(0.31, 22), fabric(color), { at: [0, 0.075, -0.045], scale: [1.02, 0.92, 1] }, head);
  };
const afro =
  (color: string): Wear =>
  (head) => {
    part(sphere(0.42, 18), fabric(color), { at: [0, 0.13, -0.12], scale: [1.05, 0.98, 0.9] }, head);
  };
const bob =
  (color: string): Wear =>
  (head) => {
    crop(color)(head);
    for (const x of [-1, 1]) part(capsule(0.11, 0.24), fabric(color), { at: [x * 0.27, -0.09, -0.03] }, head);
    part(roundedBox(0.56, 0.44, 0.2, 0.09), fabric(color), { at: [0, -0.08, -0.2] }, head);
  };
const bun =
  (color: string): Wear =>
  (head) => {
    crop(color)(head);
    part(sphere(0.14, 16), fabric(color), { at: [0, 0.36, -0.14] }, head);
  };
const tail =
  (color: string): Wear =>
  (head) => {
    crop(color)(head);
    part(capsule(0.1, 0.3), fabric(color), { at: [0.16, 0.06, -0.36], turn: [0.7, 0, 0.5] }, head);
  };
const beard =
  (color: string): Wear =>
  (head) => {
    part(sphere(0.24, 18), fabric(color), { at: [0, -0.17, 0.08], scale: [1.08, 0.72, 0.88] }, head);
  };

const beanie =
  (color: string, bobble: string): Wear =>
  (head) => {
    part(sphere(0.33, 22), fabric(color), { at: [0, 0.12, -0.03], scale: [1, 0.86, 1] }, head);
    part(torus(0.29, 0.055), fabric(bobble), { at: [0, 0.13, -0.02], turn: [Math.PI / 2, 0, 0] }, head);
    part(sphere(0.09, 12), fabric(bobble), { at: [0, 0.43, -0.03] }, head);
  };
const cap =
  (color: string, peak: string): Wear =>
  (head) => {
    part(sphere(0.325, 22), fabric(color), { at: [0, 0.1, -0.02], scale: [1, 0.82, 1] }, head);
    part(
      roundedBox(0.4, 0.045, 0.28, 0.02),
      fabric(peak),
      { at: [0, 0.21, 0.36], turn: [-0.14, 0, 0] },
      head,
    );
  };
const sunHat =
  (color: string, band: string): Wear =>
  (head) => {
    part(cylinder(0.56, 0.6, 0.04, 30), fabric(color), { at: [0, 0.16, -0.03], turn: [-0.1, 0, 0] }, head);
    part(cylinder(0.24, 0.32, 0.24, 26), fabric(color), { at: [0, 0.28, -0.04] }, head);
    part(cylinder(0.315, 0.33, 0.07, 26), fabric(band), { at: [0, 0.2, -0.04] }, head);
  };
const headphones =
  (color: string): Wear =>
  (head) => {
    const shell = clay(color, { rough: 0.35 });
    part(torus(0.335, 0.035, Math.PI), shell, { at: [0, 0.02, -0.02] }, head);
    for (const x of [-1, 1]) {
      part(
        cylinder(0.12, 0.12, 0.1, 18),
        shell,
        { at: [x * 0.33, -0.01, -0.02], turn: [0, 0, Math.PI / 2] },
        head,
      );
    }
  };
const glasses =
  (color: string): Wear =>
  (head) => {
    const frame = clay(color, { rough: 0.3 });
    for (const x of [-1, 1]) part(torus(0.085, 0.018), frame, { at: [x * 0.105, 0.03, 0.285] }, head);
    part(roundedBox(0.06, 0.02, 0.02, 0.008, 1), frame, { at: [0, 0.03, 0.3] }, head);
  };

const scarf =
  (color: string): Dress =>
  (torso) => {
    part(
      torus(0.2, 0.08),
      fabric(color),
      { at: [0, 0.34, 0.02], turn: [Math.PI / 2, 0, 0], scale: [1.1, 1, 1] },
      torso,
    );
    part(roundedBox(0.14, 0.42, 0.07, 0.03), fabric(color), { at: [0.12, 0.13, 0.31] }, torso);
  };
const backpack =
  (color: string): Dress =>
  (torso) => {
    part(roundedBox(0.5, 0.58, 0.28, 0.1), fabric(color), { at: [0, 0.06, -0.38] }, torso);
    for (const x of [-1, 1])
      part(roundedBox(0.08, 0.5, 0.06, 0.02), fabric(color), { at: [x * 0.19, 0.12, 0.29] }, torso);
  };
const satchel =
  (color: string): Dress =>
  (torso) => {
    part(roundedBox(0.14, 0.34, 0.4, 0.05), fabric(color), { at: [-0.42, -0.22, 0.02] }, torso);
    part(
      roundedBox(0.07, 0.84, 0.05, 0.02),
      fabric(color),
      { at: [-0.03, 0.06, 0.32], turn: [0, 0, -0.7] },
      torso,
    );
  };
const stripes =
  (color: string): Dress =>
  (torso) => {
    for (const [y, r] of [
      [0.2, 0.31],
      [0.02, 0.335],
      [-0.16, 0.335],
    ] as const) {
      part(cylinder(r, r, 0.075, 26), fabric(color), { at: [0, y, 0] }, torso);
    }
  };
const jacket =
  (color: string): Dress =>
  (torso) => {
    for (const x of [-1, 1]) {
      part(
        roundedBox(0.27, 0.72, 0.5, 0.1),
        fabric(color),
        { at: [x * 0.22, -0.02, -0.01], turn: [0, x * 0.1, 0] },
        torso,
      );
    }
  };

export const LOOKS: Look[] = [
  {
    skin: '#F0BE96',
    top: '#EFE6D3',
    legs: '#39465E',
    shoes: '#8C4A34',
    tall: 1.05,
    wide: 1,
    head: [crop('#4A2E20'), glasses('#26272C')],
    body: [satchel('#8C5A3A')],
  },
  {
    skin: '#7B4B30',
    top: '#B4483C',
    legs: '#2E3340',
    shoes: '#EDE6D8',
    tall: 1,
    wide: 1.04,
    head: [afro('#1F1614')],
    body: [],
  },
  {
    skin: '#FFD7B5',
    top: '#56694A',
    legs: '#6E5B49',
    shoes: '#3A2F28',
    tall: 0.86,
    wide: 1.05,
    head: [beanie('#C7604B', '#F1E8D6')],
    body: [backpack('#8E3B34')],
  },
  {
    skin: '#C98E66',
    top: '#E9D9C2',
    legs: '#7C3F39',
    shoes: '#2B2B30',
    tall: 0.96,
    wide: 0.94,
    head: [bob('#2A1B18')],
    body: [scarf('#B4483C')],
  },
  {
    skin: '#EDB48C',
    top: '#3C4A63',
    legs: '#8B8577',
    shoes: '#4B352A',
    tall: 1.12,
    wide: 1.12,
    head: [beard('#A6532F'), cap('#4E5F43', '#39482F')],
    body: [],
  },
  {
    skin: '#9A623F',
    top: '#D98E7C',
    legs: '#EDE3D0',
    shoes: '#7B3B30',
    tall: 0.98,
    wide: 1,
    head: [sunHat('#EBDDBE', '#A8443A'), bob('#211614')],
    body: [],
  },
  {
    skin: '#F6CDA8',
    top: '#EFE8DA',
    legs: '#3C3F49',
    shoes: '#A8443A',
    tall: 0.9,
    wide: 0.95,
    head: [tail('#B8622F')],
    body: [stripes('#3C4A63')],
  },
  {
    skin: '#5F3A26',
    top: '#E7DCC8',
    legs: '#4F5F48',
    shoes: '#26262B',
    tall: 1.07,
    wide: 0.98,
    head: [crop('#171110'), headphones('#EFE8DA')],
    body: [jacket('#5A6B4D')],
  },
  {
    skin: '#E8B08A',
    top: '#8F8AA0',
    legs: '#4A4038',
    shoes: '#2A2A2F',
    tall: 0.93,
    wide: 1.1,
    head: [bun('#C9C5BE'), glasses('#8C4A34')],
    body: [satchel('#6B3B31')],
  },
  {
    skin: '#B57B52',
    top: '#EDE3D0',
    legs: '#27303F',
    shoes: '#8C5A3A',
    tall: 1.09,
    wide: 1,
    head: [crop('#14100F'), beard('#14100F')],
    body: [jacket('#7E3A33')],
  },
  {
    skin: '#FFD2AE',
    top: '#C9866F',
    legs: '#5B6270',
    shoes: '#EDE6D8',
    tall: 0.84,
    wide: 0.98,
    head: [crop('#D9A45A'), cap('#EDE3D0', '#A8443A')],
    body: [backpack('#4A5A72')],
  },
];

/** The VIP wears gold from head to toe, with a crown, shades and black lapels. Nobody else wears any of it. */
const GOLD = '#FFC629';
const gold = () => clay(GOLD, { rough: 0.28, metal: 0.45, glow: GOLD, glowStrength: 0.16 });

const crown: Wear = (head) => {
  part(cylinder(0.27, 0.24, 0.13, 24), gold(), { at: [0, 0.3, -0.02] }, head);
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const x = Math.cos(angle) * 0.23;
    const z = Math.sin(angle) * 0.23 - 0.02;
    part(cone(0.075, 0.2, 10), gold(), { at: [x, 0.45, z] }, head);
    part(sphere(0.035, 10), clay('#FF4757', { rough: 0.25 }), { at: [x, 0.56, z] }, head);
  }
};

const shades: Wear = (head) => {
  const lens = clay(INK, { rough: 0.12, metal: 0.3 });
  for (const x of [-1, 1])
    part(roundedBox(0.19, 0.13, 0.05, 0.022), lens, { at: [x * 0.115, 0.035, 0.285] }, head);
  part(roundedBox(0.6, 0.03, 0.3, 0.012, 1), lens, { at: [0, 0.07, 0.13] }, head);
};

const lapels: Dress = (torso) => {
  const silk = clay(INK, { rough: 0.35 });
  part(roundedBox(0.2, 0.5, 0.06, 0.02), clay('#FFFFFF', { rough: 0.7 }), { at: [0, 0.12, 0.3] }, torso);
  for (const x of [-1, 1]) {
    part(
      roundedBox(0.1, 0.5, 0.07, 0.02),
      silk,
      { at: [x * 0.13, 0.13, 0.315], turn: [0, 0, x * -0.24] },
      torso,
    );
    part(cone(0.075, 0.13, 12), silk, { at: [x * 0.06, 0.36, 0.33], turn: [0, 0, x * 1.57] }, torso);
  }
};

export const VIP: Look = {
  skin: '#D9A07A',
  top: GOLD,
  legs: INK,
  shoes: GOLD,
  tall: 1.1,
  wide: 1.05,
  head: [crop('#1B1412'), crown, shades],
  body: [lapels],
};

export const VIP_GOLD = GOLD;

/** An empty head or torso for the parts above to be pinned to. */
export function dress(pieces: ((on: Group) => void)[]): Group {
  const on = group();
  for (const piece of pieces) piece(on);
  return on;
}
