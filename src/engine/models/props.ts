import { Group } from 'three/webgpu';
import { labelTexture } from '../labels.ts';
import { clay, INK } from '../materials.ts';
import { cylinder, extruded, part, roundedBox, sphere, torus } from './shapes.ts';

/** Everything here is about one unit across, centred on the origin, facing +z. */

export function coin(options: { color?: string; symbol?: string } = {}): Group {
  const g = new Group();
  const gold = clay(options.color ?? '#FFC53D', { rough: 0.28, metal: 0.55 });
  part(cylinder(0.48, 0.48, 0.12, 40), gold, { turn: [Math.PI / 2, 0, 0] }, g);
  part(torus(0.43, 0.055), gold, { at: [0, 0, 0.055] }, g);
  part(torus(0.43, 0.055), gold, { at: [0, 0, -0.055] }, g);
  const face = clay('#FFFFFF', {
    rough: 0.35,
    metal: 0.2,
    map: labelTexture(options.symbol ?? '$', { color: '#7A4B00', background: '#FFD766' }),
  });
  for (const side of [1, -1]) {
    part(
      cylinder(0.38, 0.38, 0.01, 36),
      [gold, face, face],
      {
        at: [0, 0, side * 0.062],
        turn: [Math.PI / 2, side > 0 ? Math.PI / 2 : -Math.PI / 2, 0],
        shadow: false,
      },
      g,
    );
  }
  return g;
}

/** Bank card with a stripe and chip. */
export function card(color = '#3D6BFF'): Group {
  const g = new Group();
  part(roundedBox(1.1, 0.7, 0.06, 0.028), clay(color, { rough: 0.35 }), {}, g);
  part(roundedBox(1.1, 0.13, 0.012, 0.004, 1), clay(INK), { at: [0, 0.16, 0.031] }, g);
  part(
    roundedBox(0.18, 0.14, 0.02, 0.008, 2),
    clay('#FFD766', { metal: 0.6, rough: 0.3 }),
    { at: [-0.36, -0.08, 0.032] },
    g,
  );
  return g;
}

const SHIELD: [number, number][] = [
  [0, 0.56],
  [0.24, 0.46],
  [0.46, 0.42],
  [0.45, 0.02],
  [0.34, -0.26],
  [0, -0.56],
  [-0.34, -0.26],
  [-0.45, 0.02],
  [-0.46, 0.42],
  [-0.24, 0.46],
];

export function shield(color = '#4DA3FF'): Group {
  const g = new Group();
  part(extruded('shield', SHIELD, 0.14, 0.04), clay(color, { rough: 0.35, metal: 0.15 }), {}, g);
  const inner = part(extruded('shield', SHIELD, 0.14, 0.04), clay('#FFFFFF', { rough: 0.4 }), {}, g);
  inner.scale.set(0.62, 0.62, 1.25);
  return g;
}

/** Hostile bot: a boxy head with glowing eyes and an antenna. */
export function bot(color = '#FF4757', options: { eyes?: string } = {}): Group {
  const g = new Group();
  const shell = clay(color, { rough: 0.45 });
  const dark = clay('#1C1D22', { rough: 0.35 });
  part(roundedBox(0.86, 0.72, 0.72, 0.18, 4), shell, {}, g);
  part(roundedBox(0.66, 0.34, 0.1, 0.05), dark, { at: [0, 0.04, 0.35] }, g);
  const eye = clay('#FFFFFF', { glow: options.eyes ?? '#FFF3B0', glowStrength: 1.6 });
  for (const x of [-0.16, 0.16]) {
    part(roundedBox(0.13, 0.16, 0.05, 0.022), eye, { at: [x, 0.04, 0.4], shadow: false }, g);
  }
  part(cylinder(0.025, 0.025, 0.2, 8), dark, { at: [0, 0.45, 0] }, g);
  part(sphere(0.07, 12), eye, { at: [0, 0.57, 0], shadow: false }, g);
  for (const x of [-0.47, 0.47]) part(roundedBox(0.12, 0.3, 0.3, 0.05), dark, { at: [x, -0.02, 0] }, g);
  return g;
}

export function magnet(): Group {
  const g = new Group();
  part(torus(0.32, 0.13, Math.PI), clay('#FF4757', { rough: 0.4 }), { at: [0, 0.06, 0] }, g);
  for (const x of [-0.32, 0.32]) {
    part(cylinder(0.13, 0.13, 0.24, 18), clay('#FF4757', { rough: 0.4 }), { at: [x, -0.05, 0] }, g);
    part(
      cylinder(0.131, 0.131, 0.16, 18),
      clay('#F4F5F7', { metal: 0.5, rough: 0.3 }),
      { at: [x, -0.24, 0] },
      g,
    );
  }
  return g;
}
