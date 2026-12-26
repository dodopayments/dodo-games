import { Group, type Mesh } from 'three/webgpu';
import type { Slug } from '../../manifest.ts';
import { type IconName, iconTexture, labelTexture } from '../labels.ts';
import { clay, INK, LIME } from '../materials.ts';
import { Dodo } from './dodo.ts';
import { capsule, cone, cylinder, extruded, group, part, roundedBox, sphere, torus } from './shapes.ts';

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

export function invoice(text = 'OVERDUE', color = '#FF4757'): Group {
  const g = new Group();
  part(roundedBox(0.78, 1, 0.05, 0.02), clay('#FFFDF5', { rough: 0.85 }), {}, g);
  const ink = clay('#C9CBD3');
  for (const [y, w] of [
    [0.3, 0.52],
    [0.18, 0.4],
    [0.06, 0.52],
  ] as const) {
    part(roundedBox(w, 0.045, 0.012, 0.004, 1), ink, { at: [(w - 0.56) / 2, y, 0.026], shadow: false }, g);
  }
  const stamp = clay('#FFFFFF', {
    map: labelTexture(text, { color: '#FFFFFF', background: color, width: 256, height: 96, size: 56 }),
  });
  part(roundedBox(0.62, 0.22, 0.03, 0.01, 1), stamp, { at: [0, -0.24, 0.03], turn: [0, 0, 0.12] }, g);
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

/** Rounded tile with an icon on its front face. */
export function iconTile(icon: IconName, color: string, ink = INK): Group {
  const g = new Group();
  part(roundedBox(0.92, 0.92, 0.28, 0.12, 4), clay(color, { rough: 0.45 }), {}, g);
  const face = clay('#FFFFFF', { map: iconTexture(icon, { color: ink, background: color }) });
  part(roundedBox(0.76, 0.76, 0.02, 0.008, 1), face, { at: [0, 0, 0.14], shadow: false }, g);
  return g;
}

/** Letter or number on a chunky block. */
export function letterBlock(text: string, color: string, ink = INK): Group {
  const g = new Group();
  part(roundedBox(0.92, 0.92, 0.92, 0.1, 4), clay(color, { rough: 0.55 }), {}, g);
  const face = clay('#FFFFFF', { map: labelTexture(text, { color: ink, background: color }) });
  part(roundedBox(0.74, 0.74, 0.02, 0.008, 1), face, { at: [0, 0, 0.455], shadow: false }, g);
  return g;
}

export function mallet(): Group {
  const g = new Group();
  part(cylinder(0.24, 0.24, 0.62, 28), clay('#FF4757', { rough: 0.5 }), { turn: [0, 0, Math.PI / 2] }, g);
  for (const x of [-0.28, 0.28]) {
    part(
      cylinder(0.26, 0.26, 0.09, 28),
      clay('#FFD766', { rough: 0.4 }),
      { at: [x, 0, 0], turn: [0, 0, Math.PI / 2] },
      g,
    );
  }
  part(capsule(0.06, 0.95), clay('#B4763C', { rough: 0.7 }), { at: [0, -0.62, 0] }, g);
  return g;
}

export function rocket(): Group {
  const g = new Group();
  const hull = clay('#F4F5F7', { rough: 0.35 });
  const lime = clay(LIME, { rough: 0.45 });
  part(capsule(0.2, 0.5), hull, { turn: [0, 0, Math.PI / 2] }, g);
  part(cone(0.2, 0.34, 24), lime, { at: [0.5, 0, 0], turn: [0, 0, -Math.PI / 2] }, g);
  part(
    sphere(0.14, 18),
    clay('#4DA3FF', { rough: 0.12, metal: 0.2 }),
    { at: [0.14, 0.12, 0], scale: [1.3, 0.9, 1] },
    g,
  );
  for (const z of [-1, 1]) {
    part(
      roundedBox(0.34, 0.06, 0.34, 0.025),
      lime,
      { at: [-0.22, -0.03, z * 0.27], turn: [0, z * 0.4, 0] },
      g,
    );
  }
  part(roundedBox(0.24, 0.3, 0.05, 0.022), lime, { at: [-0.32, 0.22, 0], turn: [0, 0, 0.4] }, g);
  part(cylinder(0.13, 0.17, 0.12, 20), clay('#1C1D22'), { at: [-0.5, 0, 0], turn: [0, 0, Math.PI / 2] }, g);
  return g;
}

function row(count: number, build: (i: number) => Mesh | Group): Group {
  const g = new Group();
  for (let i = 0; i < count; i++) g.add(build(i));
  return g;
}

/** One small emblem per game for the hub's 3D ring. Each fits a 1.4 unit cube standing on y = 0. */
export const EMBLEMS: Record<Slug, () => Group> = {
  'flappy-dodo': () => {
    const g = new Group();
    const pipe = clay('#22B573', { rough: 0.4 });
    part(cylinder(0.26, 0.26, 0.55), pipe, { at: [0, 0.27, 0] }, g);
    part(cylinder(0.33, 0.33, 0.18), pipe, { at: [0, 0.62, 0] }, g);
    const bird = new Dodo();
    bird.pose = 'fly';
    bird.scale.setScalar(0.5);
    bird.position.y = 0.78;
    bird.update(0.05);
    g.add(bird);
    return g;
  },
  'ddos-defense-dodo': () => {
    const g = new Group();
    part(cylinder(0.62, 0.68, 0.16, 6), clay('#2B3A67'), { at: [0, 0.08, 0] }, g);
    part(cylinder(0.24, 0.3, 0.6, 6), clay('#F4F5F7'), { at: [0, 0.46, 0] }, g);
    part(sphere(0.2, 20), clay(LIME, { glow: LIME, glowStrength: 0.8 }), { at: [0, 0.9, 0] }, g);
    return g;
  },
  'payment-invaders-dodo': () => {
    const g = group([0, 0.7, 0]);
    const b = bot('#8B5CF6');
    b.scale.setScalar(1.05);
    g.add(b);
    return row(1, () => g);
  },
  'snake-game-dodo': () =>
    row(5, (i) => {
      const angle = (i / 5) * Math.PI * 1.5;
      const c = i === 4 ? sphereHead() : coin({ color: '#C6FE1E' });
      c.scale.setScalar(i === 4 ? 0.55 : 0.5);
      c.position.set(Math.cos(angle) * 0.42, 0.25 + i * 0.16, Math.sin(angle) * 0.42);
      return c;
    }),
  'checkout-rush-dodo': () => {
    const g = new Group();
    part(roundedBox(1, 0.5, 0.7, 0.08), clay('#E2574C'), { at: [0, 0.27, 0] }, g);
    part(roundedBox(0.5, 0.4, 0.1, 0.04), clay('#1C1D22'), { at: [0, 0.78, 0], turn: [-0.3, 0, 0] }, g);
    const c = card();
    c.scale.setScalar(0.5);
    c.position.set(0.3, 0.6, 0.4);
    c.rotation.set(-0.6, 0.3, 0.1);
    g.add(c);
    return g;
  },
  'dodo-dash': () => {
    const g = new Group();
    const runner = new Dodo();
    runner.pose = 'run';
    runner.scale.setScalar(0.78);
    runner.update(0.12);
    g.add(runner);
    return g;
  },
  'merchant-hero-dodo': () => {
    const g = new Group();
    const r = rocket();
    r.position.y = 0.7;
    r.rotation.z = 0.5;
    g.add(r);
    return g;
  },
  'fraud-whacker-dodo': () => {
    const g = new Group();
    const m = mallet();
    m.position.y = 0.95;
    m.rotation.z = -0.35;
    m.scale.setScalar(0.95);
    g.add(m);
    return g;
  },
  'revenue-2048-dodo': () =>
    row(3, (i) =>
      part(roundedBox(0.4, 0.4 + i * 0.4, 0.4, 0.06), clay(['#FFB020', '#FF7A45', LIME][i] ?? LIME), {
        at: [(i - 1) * 0.44, 0.2 + i * 0.2, 0],
      }),
    ),
  'token-match-dodo': () =>
    row(2, (i) => {
      const t = iconTile(i ? 'shield' : 'key', i ? '#4DA3FF' : LIME);
      t.scale.set(0.8, 1.05, 0.5);
      t.position.set(i * 0.4 - 0.2, 0.6, i * 0.25);
      t.rotation.z = i ? -0.16 : 0.16;
      return t;
    }),
  'dodo-pong': () => {
    const g = new Group();
    part(cylinder(0.4, 0.4, 0.09, 32), clay('#E2574C'), { at: [-0.1, 0.8, 0], turn: [Math.PI / 2, 0, 0] }, g);
    part(roundedBox(0.14, 0.42, 0.1, 0.04), clay('#B4763C'), { at: [-0.1, 0.24, 0] }, g);
    part(sphere(0.14, 18), clay('#FFFFFF'), { at: [0.44, 0.95, 0.15] }, g);
    return g;
  },
  'firewall-breaker-dodo': () =>
    row(6, (i) =>
      part(
        roundedBox(0.6, 0.26, 0.3, 0.05),
        clay(['#FF4757', '#FF8C00', '#FFB020'][Math.floor(i / 2)] ?? '#FFB020'),
        {
          at: [(i % 2) * 0.64 - 0.32 + (Math.floor(i / 2) % 2 ? 0.12 : 0), 0.2 + Math.floor(i / 2) * 0.3, 0],
        },
      ),
    ),
  'api-wordle-dodo': () =>
    row(3, (i) => {
      const b = letterBlock(['A', 'P', 'I'][i] ?? 'A', [LIME, '#FFB020', '#F4F5F7'][i] ?? LIME);
      b.scale.setScalar(0.52);
      b.position.set((i - 1) * 0.5, i === 1 ? 0.75 : 0.26, 0);
      b.rotation.y = (i - 1) * 0.15;
      return b;
    }),
  'ledger-blocks-dodo': () =>
    row(4, (i) => {
      const [x, y] = ([
        [-1, 0],
        [0, 0],
        [1, 0],
        [0, 1],
      ][i] ?? [0, 0]) as [number, number];
      return part(roundedBox(0.4, 0.4, 0.4, 0.06), clay('#A06BFF'), { at: [x * 0.42, 0.22 + y * 0.42, 0] });
    }),
};

function sphereHead(): Group {
  const g = new Group();
  part(sphere(0.5, 22), clay(LIME), {}, g);
  for (const z of [-0.2, 0.2]) part(sphere(0.12, 12), clay(INK), { at: [0.4, 0.15, z] }, g);
  return g;
}
