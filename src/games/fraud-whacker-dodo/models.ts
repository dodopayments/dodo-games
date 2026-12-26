import { Group } from 'three/webgpu';
import { clay, INK } from '../../engine/materials.ts';
import { TAU } from '../../engine/math.ts';
import {
  cone,
  cylinder,
  extruded,
  group,
  part,
  roundedBox,
  sphere,
  torus,
} from '../../engine/models/shapes.ts';

/** Targets stand on the deck at y = 0, about one unit wide, with their faces turned up to the player. */
export const LOOK_UP = 0.42;

export const steel = clay('#8F94A3', { rough: 0.35, metal: 0.6 });
const dark = clay('#1C1D22', { rough: 0.4 });
const white = clay('#FFFFFF', { rough: 0.4 });

/** The piston every target rides on, and a head that looks up at the player. */
export function onPiston(collar: string): { whole: Group; head: Group } {
  const whole = new Group();
  part(cylinder(0.16, 0.16, 1.1, 14), steel, { at: [0, -0.62, 0] }, whole);
  part(cylinder(0.4, 0.44, 0.16), clay(collar, { rough: 0.5 }), { at: [0, -0.02, 0] }, whole);
  const head = group([0, 0.06, 0], whole);
  head.rotation.x = -LOOK_UP;
  return { whole, head };
}

/** Slanted eyes that say "hit me". Shared by both villains. */
function angryEyes(head: Group, color: string, y: number, z: number): void {
  const eye = clay(color, { glow: color, glowStrength: 0.9 });
  for (const side of [-1, 1]) {
    const at: [number, number, number] = [side * 0.17, y, z];
    part(roundedBox(0.2, 0.12, 0.05, 0.022, 2), eye, { at, turn: [0, 0, side * 0.42], shadow: false }, head);
  }
}

export function fraudBot(): Group {
  const { whole, head } = onPiston('#8E1F31');
  const shell = clay('#FF4757', { rough: 0.45 });
  part(roundedBox(0.92, 0.72, 0.72, 0.13, 4), shell, { at: [0, 0.4, 0] }, head);
  part(roundedBox(0.76, 0.28, 0.1, 0.05), dark, { at: [0, 0.5, 0.35] }, head);
  angryEyes(head, '#FFE45C', 0.5, 0.41);
  part(roundedBox(0.56, 0.16, 0.08, 0.03), dark, { at: [0, 0.2, 0.35] }, head);
  for (const x of [-0.18, -0.06, 0.06, 0.18]) {
    part(roundedBox(0.09, 0.09, 0.05, 0.015, 2), white, { at: [x, 0.2, 0.39], shadow: false }, head);
  }
  const tip = clay('#FFFFFF', { glow: '#FFE45C', glowStrength: 1.2 });
  for (const side of [-1, 1]) {
    part(cylinder(0.13, 0.17, 0.16, 6), dark, { at: [side * 0.52, 0.42, 0], turn: [0, 0, TAU / 4] }, head);
    part(
      cylinder(0.035, 0.045, 0.36, 10),
      dark,
      { at: [side * 0.32, 0.9, 0], turn: [0, 0, side * -0.4] },
      head,
    );
    part(sphere(0.09, 14), tip, { at: [side * 0.4, 1.08, 0], shadow: false }, head);
  }
  return whole;
}

export function goldenFraud(): Group {
  const { whole, head } = onPiston('#A8760A');
  const gold = clay('#FFD02E', { rough: 0.3, metal: 0.25, glow: '#A87A00', glowStrength: 0.3 });
  part(sphere(0.47, 32), gold, { at: [0, 0.42, 0], scale: [1, 0.94, 0.94] }, head);
  part(roundedBox(0.72, 0.25, 0.34, 0.11, 4), dark, { at: [0, 0.48, 0.3] }, head);
  angryEyes(head, '#FF1500', 0.48, 0.46);
  part(torus(0.15, 0.04, Math.PI), dark, { at: [0, 0.27, 0.41], turn: [0.4, 0, Math.PI] }, head);
  part(cylinder(0.4, 0.33, 0.2, 30), gold, { at: [0, 0.84, 0] }, head);
  part(torus(0.35, 0.04), clay('#E0213A', { rough: 0.3 }), { at: [0, 0.79, 0], turn: [TAU / 4, 0, 0] }, head);
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * TAU + TAU / 4;
    const x = Math.cos(angle) * 0.34;
    const z = Math.sin(angle) * 0.34;
    part(cone(0.12, 0.3, 12), gold, { at: [x, 1.05, z] }, head);
    part(sphere(0.06, 12), white, { at: [x, 1.21, z] }, head);
  }
  return whole;
}

const TICK: [number, number][] = [
  [-0.36, 0.04],
  [-0.22, 0.18],
  [-0.07, 0.03],
  [0.26, 0.38],
  [0.41, 0.24],
  [-0.07, -0.26],
];

export function legitPayment(): Group {
  const { whole, head } = onPiston('#1E8F5C');
  part(roundedBox(1.12, 0.78, 0.13, 0.055, 4), clay('#3D8BFF', { rough: 0.4 }), { at: [0, 0.4, 0] }, head);
  part(roundedBox(1, 0.66, 0.04, 0.018, 3), clay('#F6FAFF', { rough: 0.5 }), { at: [0, 0.4, 0.06] }, head);
  part(roundedBox(1, 0.11, 0.03, 0.01, 1), clay('#3D8BFF'), { at: [0, 0.61, 0.075], shadow: false }, head);
  const ink = clay(INK, { rough: 0.5 });
  const cheek = clay('#FF9FB2', { rough: 0.7 });
  for (const side of [-1, 1]) {
    part(torus(0.072, 0.02, Math.PI), ink, { at: [side * 0.22, 0.4, 0.09], shadow: false }, head);
    part(sphere(0.07, 12), cheek, { at: [side * 0.36, 0.3, 0.07], scale: [1, 0.7, 0.4] }, head);
  }
  part(torus(0.12, 0.028, Math.PI), ink, { at: [0, 0.32, 0.09], turn: [0, 0, Math.PI], shadow: false }, head);
  const green = clay('#19C46F', { rough: 0.35, glow: '#0B7A42', glowStrength: 0.5 });
  part(extruded('fw-tick', TICK, 0.12, 0.035), green, { at: [0.02, 1.02, 0], scale: 1.05 }, head);
  return whole;
}

/** Four-pointed star, for gold and for sparks. */
const GLINT: [number, number][] = Array.from({ length: 8 }, (_, i) => {
  const radius = i % 2 ? 0.045 : 0.17;
  return [Math.cos((i / 8) * TAU) * radius, Math.sin((i / 8) * TAU) * radius];
});

export const glint = () => extruded('fw-glint', GLINT, 0.02, 0.008);
