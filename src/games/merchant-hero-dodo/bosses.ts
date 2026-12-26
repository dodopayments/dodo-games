import { Group, InstancedMesh, Matrix4, type Object3D, Vector3 } from 'three/webgpu';
import { labelTexture } from '../../engine/labels.ts';
import { clay } from '../../engine/materials.ts';
import { lerp, TAU } from '../../engine/math.ts';
import { bot, card } from '../../engine/models/props.ts';
import {
  bake,
  capsule,
  cone,
  cylinder,
  extruded,
  group,
  part,
  roundedBox,
  sphere,
  torus,
} from '../../engine/models/shapes.ts';
import { blinker } from './models.ts';

/** `charge` climbs from 0 to 1 while an attack is being aimed. */
type Animate = (time: number, charge: number) => void;

/** One unit is the width of the hit box. Limbs reach further. Faces -x, turned towards the camera. */
export class BossModel extends Group {
  readonly blink: (on: boolean) => void;
  readonly animate: Animate;

  constructor(body: Object3D, animate: Animate) {
    super();
    this.add(body);
    this.blink = blinker(this);
    this.animate = animate;
  }
}

const EYE = { glow: '#FFE45C', glowStrength: 1.8 };

/** A suit of armour with a furnace in its chest, floating fists and a stolen card for an axe. */
function titan(): BossModel {
  const root = new Group();
  root.rotation.y = 0.55;
  const plate = clay('#E8432F', { rough: 0.42 });
  const iron = clay('#3A2C38', { rough: 0.5, metal: 0.2 });
  const bone = clay('#FFE9C9', { rough: 0.5 });
  const fire = clay('#FFD36A', { glow: '#FFB02E', glowStrength: 1.6 });

  const torso = new Group();
  part(roundedBox(0.72, 0.62, 0.86, 0.17, 4), plate, { at: [0, 0.02, 0] }, torso);
  part(roundedBox(0.5, 0.3, 0.6, 0.1), iron, { at: [0.02, -0.38, 0] }, torso);
  part(cylinder(0.24, 0.27, 0.1, 28), iron, { at: [-0.36, 0.03, 0], turn: [0, 0, Math.PI / 2] }, torso);
  for (const side of [1, -1]) {
    part(sphere(0.27, 22), plate, { at: [0.02, 0.24, side * 0.55], scale: [1.05, 0.95, 0.95] }, torso);
    part(torus(0.24, 0.045), iron, { at: [0.02, 0.18, side * 0.55], turn: [Math.PI / 2, 0, 0] }, torso);
    part(cone(0.075, 0.26, 12), bone, { at: [0.02, 0.55, side * 0.6], turn: [side * 0.35, 0, 0] }, torso);
  }
  for (const y of [-0.24, 0.27])
    part(roundedBox(0.05, 0.05, 0.7, 0.02, 1), iron, { at: [-0.36, y, 0] }, torso);
  root.add(bake(torso));

  const head = group([-0.08, 0.5, 0], root);
  part(roundedBox(0.42, 0.34, 0.42, 0.1), plate, {}, head);
  part(roundedBox(0.1, 0.13, 0.36, 0.03), iron, { at: [-0.19, 0.01, 0] }, head);
  for (const side of [1, -1]) {
    part(
      roundedBox(0.04, 0.06, 0.11, 0.015, 1),
      fire,
      { at: [-0.24, 0.02, side * 0.09], turn: [side * 0.4, 0, 0], shadow: false },
      head,
    );
    part(cone(0.075, 0.36, 12), bone, { at: [0.02, 0.26, side * 0.2], turn: [side * 0.55, 0, 0.35] }, head);
  }
  const heart = part(sphere(0.17, 22), fire, { at: [-0.4, 0.03, 0], shadow: false }, root);
  const jet = part(
    cone(0.22, 0.7, 16),
    clay('#FF8A3D', { glow: '#FF6A1F', glowStrength: 1.2, opacity: 0.8 }),
    { at: [0.04, -0.82, 0], turn: [Math.PI, 0, 0], shadow: false },
    root,
  );

  const fist = () => {
    const g = new Group();
    part(roundedBox(0.34, 0.34, 0.32, 0.09), plate, {}, g);
    part(cylinder(0.15, 0.18, 0.2, 20), iron, { at: [0.24, 0, 0], turn: [0, 0, Math.PI / 2] }, g);
    for (let i = 0; i < 4; i++)
      part(roundedBox(0.12, 0.075, 0.3, 0.03), iron, { at: [-0.17, 0.12 - i * 0.08, 0] }, g);
    return bake(g);
  };
  const near = group([-0.42, -0.3, 0.68], root);
  const far = group([-0.42, -0.2, -0.68], root);
  near.add(fist());
  far.add(fist());
  const axe = card('#2F6BFF');
  axe.scale.setScalar(1.05);
  axe.position.set(-0.12, 0.52, 0);
  axe.rotation.set(0, -0.4, 0.25);
  near.add(bake(axe));

  return new BossModel(root, (time, charge) => {
    heart.scale.setScalar(1 + charge * 0.9 + Math.sin(time * 6) * 0.05);
    jet.scale.y = 1 + Math.sin(time * 29) * 0.1;
    head.rotation.z = Math.sin(time * 1.3) * 0.07 + charge * 0.12;
    near.position.y = -0.3 + Math.sin(time * 1.9) * 0.07 + charge * 0.5;
    near.rotation.z = -charge * 0.7;
    far.position.y = -0.2 + Math.sin(time * 1.9 + 2) * 0.07 + charge * 0.2;
  });
}

/** A masked emperor in a long cloak. Stolen cards circle around it. */
function overlord(): BossModel {
  const root = new Group();
  root.rotation.y = 0.6;
  const cloak = clay('#5B2A9E', { rough: 0.6 });
  const lining = clay('#E0457B', { rough: 0.6 });
  const gold = clay('#FFC93D', { rough: 0.25, metal: 0.55 });
  const mask = clay('#FBF6EA', { rough: 0.35 });
  const dark = clay('#1A0E26', { rough: 0.4 });

  const robe = new Group();
  part(cylinder(0.24, 0.62, 1.05, 14), cloak, { at: [0.1, -0.38, 0] }, robe);
  part(cylinder(0.2, 0.42, 0.95, 14), dark, { at: [-0.02, -0.4, 0] }, robe);
  part(sphere(0.42, 24), cloak, { at: [0.08, 0.05, 0], scale: [0.85, 0.72, 1.18] }, robe);
  for (const [i, angle] of [-1, -0.5, 0, 0.5, 1].entries()) {
    const at: [number, number, number] = [0.26 + Math.cos(angle) * 0.12, 0.42, Math.sin(angle) * 0.42];
    part(
      roundedBox(0.05, i === 2 ? 0.72 : 0.6, 0.24, 0.024, 2),
      lining,
      { at, turn: [angle * 0.35, -angle, -0.18] },
      robe,
    );
  }
  part(
    torus(0.3, 0.045),
    gold,
    { at: [-0.04, 0.2, 0], turn: [Math.PI / 2, 0.2, 0], scale: [1, 1.2, 1] },
    robe,
  );
  for (const y of [-0.12, -0.36, -0.6])
    part(sphere(0.045, 12), gold, { at: [-0.3 - (0.2 + y) * -0.12, y, 0] }, robe);
  root.add(bake(robe));

  const head = group([-0.1, 0.42, 0], root);
  const face = new Group();
  part(sphere(0.3, 28), mask, { scale: [0.92, 1.08, 0.92] }, face);
  part(cone(0.09, 0.22, 12), mask, { at: [-0.24, -0.26, 0], turn: [0, 0, 0.5] }, face);
  part(cylinder(0.26, 0.24, 0.13, 24), gold, { at: [0.02, 0.29, 0] }, face);
  for (let i = 0; i < 7; i++) {
    const angle = (i / 7) * TAU;
    part(
      cone(0.055, 0.22, 8),
      gold,
      { at: [0.02 + Math.cos(angle) * 0.22, 0.44, Math.sin(angle) * 0.22] },
      face,
    );
  }
  for (const side of [1, -1]) {
    part(
      sphere(0.1, 16),
      dark,
      { at: [-0.23, 0.05, side * 0.12], scale: [0.6, 0.7, 1], turn: [side * 0.5, 0, 0] },
      face,
    );
  }
  part(roundedBox(0.03, 0.035, 0.2, 0.012, 1), dark, { at: [-0.27, -0.13, 0.01], turn: [0.15, 0, 0] }, face);
  head.add(bake(face));
  const eyes = [1, -1].map((side) =>
    part(sphere(0.045, 12), clay('#FFF6C9', EYE), { at: [-0.29, 0.05, side * 0.115], shadow: false }, head),
  );
  const orb = part(sphere(0.12, 20), clay('#FFE9A6', EYE), { at: [-0.62, 0.02, 0], shadow: false }, root);
  const hands = [1, -1].map((side) => {
    const hand = group([-0.55, -0.08, side * 0.3], root);
    const glove = new Group();
    part(sphere(0.12, 18), mask, { scale: [1, 0.8, 0.9] }, glove);
    for (let i = 0; i < 3; i++) {
      part(
        capsule(0.032, 0.12),
        mask,
        { at: [-0.12, 0.06, (i - 1) * 0.07], turn: [0, 0, Math.PI / 2 - 0.5] },
        glove,
      );
    }
    part(torus(0.09, 0.035), gold, { at: [0.11, 0, 0], turn: [0, Math.PI / 2, 0] }, glove);
    hand.add(bake(glove));
    return hand;
  });
  const ring = group([0, -0.05, 0], root);
  ring.rotation.set(0.28, 0, 0.2);
  const cards = ['#2F6BFF', '#FF4757', '#22C07A', '#FFB020', '#4DA3FF', '#F06AA6'].map((color, i) => {
    const stolen = bake(card(color));
    stolen.scale.setScalar(0.42);
    const pivot = group([0, 0, 0], ring);
    pivot.rotation.y = (i / 6) * TAU;
    stolen.position.x = 1.05;
    stolen.rotation.y = Math.PI / 2;
    pivot.add(stolen);
    return stolen;
  });

  return new BossModel(root, (time, charge) => {
    ring.rotation.y = time * 0.9;
    cards.forEach((stolen, i) => {
      stolen.position.x = 1.05 - charge * 0.22;
      stolen.position.y = Math.sin(time * 2 + i) * 0.08;
      stolen.rotation.z = Math.sin(time * 1.6 + i * 2) * 0.35;
    });
    orb.scale.setScalar(0.45 + charge * 1.7 + Math.sin(time * 9) * 0.05);
    for (const eye of eyes) eye.scale.setScalar(1 + charge * 0.8);
    head.rotation.z = Math.sin(time * 1.4) * 0.06 + charge * 0.1;
    hands.forEach((hand, i) => {
      hand.position.y = -0.08 + Math.sin(time * 2 + i * 2.4) * 0.05 + charge * 0.1;
      hand.position.z = (i ? -1 : 1) * (0.3 - charge * 0.12);
    });
  });
}

/** A mechanical sea serpent whose body is a chain of hijacked bots. */
function leviathan(): BossModel {
  const root = new Group();
  root.rotation.y = 0.45;
  const plate = clay('#FF8A2B', { rough: 0.42 });
  const steel = clay('#33405C', { rough: 0.4, metal: 0.25 });
  const tooth = clay('#FFF4DC', { rough: 0.4 });
  const eye = clay('#D8FBFF', { glow: '#5CE6FF', glowStrength: 1.7 });

  const head = group([0, 0, 0], root);
  const skull = new Group();
  part(sphere(0.46, 28), plate, { at: [0.1, 0.1, 0], scale: [1.15, 0.82, 0.95] }, skull);
  part(roundedBox(0.72, 0.24, 0.6, 0.1), plate, { at: [-0.34, 0.13, 0], turn: [0, 0, 0.06] }, skull);
  part(roundedBox(0.7, 0.07, 0.5, 0.03), steel, { at: [-0.34, 0, 0], turn: [0, 0, 0.06] }, skull);
  for (const side of [1, -1]) {
    part(sphere(0.15, 18), steel, { at: [-0.1, 0.29, side * 0.27] }, skull);
    part(cone(0.1, 0.6, 10), steel, { at: [0.42, 0.42, side * 0.26], turn: [side * 0.3, 0, -1] }, skull);
    part(sphere(0.035, 10), steel, { at: [-0.69, 0.2, side * 0.12] }, skull);
    for (let i = 0; i < 4; i++) {
      part(
        cone(0.045, 0.15, 8),
        tooth,
        { at: [-0.62 + i * 0.15, -0.07, side * 0.22], turn: [Math.PI, 0, 0] },
        skull,
      );
    }
  }
  const crest: [number, number][] = [
    [-0.3, 0],
    [0.12, 0.34],
    [0.2, 0.12],
    [0.42, 0.3],
    [0.4, 0],
  ];
  part(extruded('leviathan-crest', crest, 0.05, 0.015), steel, { at: [0.08, 0.42, 0] }, skull);
  head.add(bake(skull));
  const eyes = [1, -1].map((side) =>
    part(sphere(0.1, 16), eye, { at: [-0.17, 0.32, side * 0.31], shadow: false }, head),
  );
  const jaw = group([0.05, -0.1, 0], head);
  const chin = new Group();
  part(roundedBox(0.76, 0.15, 0.52, 0.06), plate, { at: [-0.34, -0.12, 0] }, chin);
  for (const side of [1, -1]) {
    for (let i = 0; i < 3; i++)
      part(cone(0.04, 0.13, 8), tooth, { at: [-0.6 + i * 0.17, 0, side * 0.18] }, chin);
  }
  jaw.add(bake(chin));
  const throat = part(sphere(0.15, 20), clay('#FFE9A6', EYE), { at: [-0.3, -0.07, 0], shadow: false }, head);

  const link = bake(bot('#FF8A2B', { eyes: '#5CE6FF' }));
  const chain = Array.from({ length: 6 }, (_, i) => {
    const segment = group([0, 0, 0], root);
    const body = link.clone();
    const size = 0.78 - i * 0.09;
    body.scale.setScalar(size);
    body.rotation.y = -0.35;
    segment.add(body);
    if (i < 5)
      part(
        cylinder(0.09, 0.09, 0.4, 12),
        steel,
        { at: [0.38 * size, 0, 0], turn: [0, 0, Math.PI / 2] },
        segment,
      );
    return segment;
  });
  const tail = group([0, 0, 0], root);
  for (const side of [1, -1]) {
    part(
      cone(0.13, 0.5, 8),
      steel,
      { at: [0.24, side * 0.14, 0], turn: [0, 0, -Math.PI / 2 + side * 0.5] },
      tail,
    );
  }

  return new BossModel(root, (time, charge) => {
    head.rotation.z = Math.sin(time * 1.7) * 0.07 - charge * 0.1;
    jaw.rotation.z = 0.12 + charge * 0.5 + Math.sin(time * 1.7) * 0.05;
    throat.scale.setScalar(0.3 + charge * 1.15);
    for (const e of eyes) e.scale.setScalar(1 + charge * 0.35);
    let x = 0.2;
    chain.forEach((segment, i) => {
      x += 0.55 - i * 0.045;
      const swing = Math.sin(time * 2.1 - i * 0.85);
      segment.position.set(x, swing * (0.1 + i * 0.075) + 0.05, 0);
      segment.rotation.z = Math.cos(time * 2.1 - i * 0.85) * 0.3;
    });
    tail.position.set(x + 0.3, Math.sin(time * 2.1 - 5.1) * 0.55 + 0.05, 0);
  });
}

const ARMS = 6;
const JOINTS = 15;

/** A giant squid that has pulled somebody's plug. */
function kraken(): BossModel {
  const root = new Group();
  root.rotation.y = 0.6;
  const skin = clay('#D9376E', { rough: 0.38 });
  const spot = clay('#A81F55', { rough: 0.45 });
  const white = clay('#FFFFFF', { rough: 0.2 });
  const dark = clay('#1A0E26', { rough: 0.3 });

  const body = new Group();
  part(sphere(0.5, 30), skin, { at: [0.12, 0.22, 0], scale: [0.95, 1.12, 0.95] }, body);
  part(cone(0.4, 0.95, 26), skin, { at: [0.36, 0.92, 0], turn: [0, 0, -0.4] }, body);
  for (const side of [1, -1]) {
    part(
      roundedBox(0.34, 0.42, 0.07, 0.03),
      skin,
      { at: [0.5, 1.12, side * 0.24], turn: [side * 0.9, 0, -0.4] },
      body,
    );
  }
  for (const [x, y, z, size] of [
    [0.16, 0.76, 0.3, 0.09],
    [0.36, 0.6, 0.36, 0.12],
    [0.46, 0.96, 0.2, 0.08],
    [0.1, 0.98, 0.12, 0.07],
    [0.42, 0.24, 0.38, 0.1],
  ] as const) {
    part(sphere(size, 14), spot, { at: [x, y, z], scale: [1, 1, 0.6] }, body);
  }
  part(sphere(0.34, 22), spot, { at: [0.02, -0.2, 0], scale: [1.1, 0.7, 1.1] }, body);
  const plate = clay('#FFFFFF', {
    map: labelTexture('503', { color: '#FFFFFF', background: '#2A2C36', width: 256, height: 128, size: 100 }),
  });
  part(roundedBox(0.4, 0.2, 0.04, 0.02, 1), plate, { at: [-0.22, 0.66, 0.13], turn: [0, -1.05, 0.12] }, body);
  root.add(bake(body));

  const eyes = [1, -1].map((side) => {
    const socket = group([-0.28, 0.2, side * 0.24], root);
    part(sphere(0.18, 22), white, { scale: [0.8, 1, 1] }, socket);
    part(
      roundedBox(0.2, 0.12, 0.4, 0.05),
      spot,
      { at: [-0.04, 0.15, 0], turn: [side * -0.42, 0, 0.1] },
      socket,
    );
    return part(sphere(0.085, 16), dark, { at: [-0.12, 0, side * 0.01] }, socket);
  });
  const beak = part(sphere(0.13, 18), clay('#FFE9A6', EYE), { at: [-0.4, -0.05, 0], shadow: false }, root);

  const arms = new InstancedMesh(sphere(1, 12), skin, ARMS * JOINTS);
  const suckers = new InstancedMesh(sphere(1, 8), clay('#FFD3DF', { rough: 0.5 }), ARMS * JOINTS);
  arms.castShadow = true;
  for (const mesh of [arms, suckers]) {
    mesh.frustumCulled = false;
    root.add(mesh);
  }
  const plug = new Group();
  part(roundedBox(0.26, 0.2, 0.18, 0.05), clay('#F4F5F7', { rough: 0.4 }), {}, plug);
  for (const y of [-0.05, 0.05])
    part(
      roundedBox(0.14, 0.03, 0.05, 0.01, 1),
      clay('#FFC93D', { metal: 0.5, rough: 0.3 }),
      { at: [-0.18, y, 0] },
      plug,
    );
  const grip = group([0, 0, 0], root);
  grip.add(bake(plug));

  const spine = new Vector3();
  const placed = new Matrix4();
  return new BossModel(root, (time, charge) => {
    for (let a = 0; a < ARMS; a++) {
      const angle = (a / ARMS) * TAU + 0.35;
      const outX = Math.cos(angle);
      const outZ = Math.sin(angle);
      for (let j = 0; j < JOINTS; j++) {
        const t = j / (JOINTS - 1);
        const wave = Math.sin(time * 2.4 - t * 4 + a * 1.9);
        const reach = 0.24 + t * 0.85;
        spine.set(
          outX * reach - t * t * (0.35 + charge * 0.5) + wave * 0.07 * t,
          -0.3 - Math.sin(t * 2.5) * 0.55 + t * t * (0.5 + charge * 0.35) + wave * 0.12 * t,
          outZ * reach * 0.95 + Math.cos(time * 1.9 + a - t * 3) * 0.08 * t,
        );
        const radius = lerp(0.17, 0.055, t);
        placed.makeScale(radius, radius, radius).setPosition(spine);
        arms.setMatrixAt(a * JOINTS + j, placed);
        if (a === 2 && j === JOINTS - 1) grip.position.copy(spine);
        const small = radius * 0.48;
        placed
          .makeScale(small, small, small)
          .setPosition(spine.x - radius * 0.72, spine.y + radius * 0.35, spine.z);
        suckers.setMatrixAt(a * JOINTS + j, placed);
      }
    }
    arms.instanceMatrix.needsUpdate = suckers.instanceMatrix.needsUpdate = true;
    grip.rotation.z = Math.sin(time * 2.4) * 0.3;
    beak.scale.setScalar(0.4 + charge * 1.35);
    for (const pupil of eyes) pupil.scale.setScalar(1 - charge * 0.35);
    root.position.y = Math.sin(time * 1.6) * 0.04 - 0.1;
  });
}

/** In the order of `BOSSES`. */
export const bossModels = (): BossModel[] => [titan(), overlord(), leviathan(), kraken()];
