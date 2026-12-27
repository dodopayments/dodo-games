import { Group } from 'three/webgpu';
import { drawnTexture, FONT } from '../../engine/labels.ts';
import { clay, INK, ownClay } from '../../engine/materials.ts';
import { bot } from '../../engine/models/props.ts';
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
import type { FoeKind } from './levels.ts';

/** All of them stand on y = 0. */
export interface FoeModel extends Group {
  /** `alarm` runs from 0 to 1 while it takes aim. */
  animate(time: number, alarm: number): void;
}

const RED = '#E8293F';

/** A bot in a burglar's jumper, on one big wheel. Faces +x, turned a little to the camera. */
function fraudBot(): FoeModel {
  const g = new Group();
  const wheel = group([0, 0.17, 0], g);
  part(cylinder(0.17, 0.17, 0.42, 20), clay('#23242B', { rough: 0.7 }), { turn: [Math.PI / 2, 0, 0] }, wheel);
  for (let i = 0; i < 3; i++) {
    part(
      roundedBox(0.3, 0.05, 0.44, 0.02, 1),
      clay('#8B90A0', { rough: 0.4 }),
      { turn: [0, 0, (i * Math.PI) / 3] },
      wheel,
    );
  }
  const top = group([0, 0.52, 0], g);
  const head = bot('#FF9A2E', { eyes: '#FFF3B0' });
  head.rotation.y = 0.95;
  const jumper = clay(INK, { rough: 0.8 });
  for (const y of [-0.2, -0.33])
    part(roundedBox(0.885, 0.075, 0.745, 0.035, 2), jumper, { at: [0, y, 0] }, head);
  for (const side of [-1, 1]) {
    part(
      roundedBox(0.24, 0.07, 0.07, 0.025, 2),
      jumper,
      { at: [side * 0.17, 0.2, 0.4], turn: [0, 0, side * 0.42] },
      head,
    );
  }
  const shell = bake(head);
  shell.scale.setScalar(0.92);
  top.add(shell);
  return Object.assign(g, {
    animate(time: number) {
      wheel.rotation.z = -time * 9;
      top.position.y = 0.52 + Math.abs(Math.sin(time * 9)) * 0.035;
      top.rotation.z = Math.sin(time * 9) * 0.05;
    },
  });
}

const stamp = () =>
  drawnTexture('super-return', 256, 160, (ctx, w, h) => {
    ctx.fillStyle = '#FFF7EA';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = RED;
    ctx.lineWidth = 9;
    ctx.strokeRect(13, 13, w - 26, h - 26);
    ctx.fillStyle = RED;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 50px ${FONT}`;
    ctx.fillText('RETURN', w / 2, 58, w - 48);
    ctx.font = `900 38px ${FONT}`;
    ctx.fillText('TO SENDER', w / 2, 108, w - 48);
  });

/** A chargeback: a parcel that somebody sent back, and it is furious about it. */
function parcel(): FoeModel {
  const g = new Group();
  const box = new Group();
  part(roundedBox(1.04, 0.98, 0.98, 0.09, 3), clay(RED, { rough: 0.5 }), { at: [0, 0.5, 0] }, box);
  const tape = clay('#A80F27', { rough: 0.35 });
  part(roundedBox(1.055, 0.2, 0.995, 0.05, 2), tape, { at: [0, 0.76, 0] }, box);
  part(roundedBox(0.2, 0.995, 0.995, 0.05, 2), tape, { at: [-0.3, 0.5, 0] }, box);
  part(
    roundedBox(0.8, 0.46, 0.03, 0.012, 1),
    clay('#FFFFFF', { map: stamp(), rough: 0.7 }),
    { at: [0.04, 0.3, 0.5], turn: [0, 0, 0.05], shadow: false },
    box,
  );
  const white = clay('#FFFFFF', { rough: 0.25 });
  const ink = clay(INK, { rough: 0.35 });
  for (const side of [-1, 1]) {
    part(sphere(0.13, 16), white, { at: [side * 0.17 + 0.04, 0.72, 0.46], scale: [1, 1, 0.55] }, box);
    part(sphere(0.062, 12), ink, { at: [side * 0.15 + 0.04, 0.7, 0.53], shadow: false }, box);
    part(
      roundedBox(0.3, 0.09, 0.1, 0.03, 2),
      ink,
      { at: [side * 0.18 + 0.04, 0.85, 0.5], turn: [0, 0, side * 0.4] },
      box,
    );
  }
  g.add(bake(box));
  const runners = clay('#FFD23F', { glow: '#FF9D1E', glowStrength: 0.7 });
  part(roundedBox(0.94, 0.06, 0.9, 0.025, 1), runners, { at: [0, 0.03, 0], shadow: false }, g);
  return Object.assign(g, {
    animate(time: number) {
      const box = g.children[0];
      if (box) box.rotation.z = Math.sin(time * 26) * 0.022;
    },
  });
}

const envelope = () =>
  drawnTexture('super-envelope', 256, 160, (ctx, w, h) => {
    ctx.fillStyle = '#EAF4FF';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#7FB2E8';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(w * 0.4, h * 0.5);
    ctx.moveTo(w, h);
    ctx.lineTo(w * 0.6, h * 0.5);
    ctx.stroke();
    ctx.fillStyle = '#CFE3FA';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(w / 2, h * 0.66);
    ctx.lineTo(w, 0);
    ctx.fill();
    ctx.stroke();
  });

/** A phish: an email with fins and a hook. Faces +x. */
function phish(): FoeModel {
  const g = new Group();
  const swim = group([0, 0.36, 0], g);
  const body = new Group();
  const skin = clay('#5AA2EE', { rough: 0.45 });
  const mail = clay('#FFFFFF', { rough: 0.6, map: envelope() });
  part(roundedBox(1.02, 0.64, 0.34, 0.12, 3), skin, {}, body);
  part(roundedBox(0.8, 0.5, 0.37, 0.02, 1), mail, { at: [-0.06, 0, 0] }, body);
  part(sphere(0.3, 20), skin, { at: [0.45, -0.01, 0], scale: [0.95, 0.98, 0.6] }, body);
  part(
    extruded(
      'super-fin',
      [
        [-0.2, 0],
        [0.24, 0],
        [-0.16, 0.36],
      ],
      0.06,
      0.02,
    ),
    skin,
    { at: [-0.02, 0.3, 0] },
    body,
  );
  const white = clay('#FFFFFF', { rough: 0.25 });
  const ink = clay(INK, { rough: 0.35 });
  for (const side of [-1, 1]) {
    part(sphere(0.105, 16), white, { at: [0.45, 0.11, side * 0.15] }, body);
    part(sphere(0.055, 12), ink, { at: [0.5, 0.11, side * 0.22], shadow: false }, body);
    part(
      roundedBox(0.24, 0.06, 0.06, 0.02, 1),
      ink,
      { at: [0.46, 0.23, side * 0.18], turn: [0, 0, -0.45] },
      body,
    );
  }
  swim.add(bake(body));
  const tail = group([-0.5, 0, 0], swim);
  part(
    extruded(
      'super-tail',
      [
        [0.06, 0],
        [-0.4, 0.36],
        [-0.28, 0],
        [-0.4, -0.36],
      ],
      0.07,
      0.025,
    ),
    skin,
    {},
    tail,
  );
  const fins = [-1, 1].map((side) => {
    const fin = group([0.02, -0.12, side * 0.17], swim);
    part(
      cone(0.13, 0.42, 14),
      skin,
      { at: [-0.1, -0.02, side * 0.16], turn: [side * 1.35, 0, 0.5], scale: [1, 1, 0.4] },
      fin,
    );
    return fin;
  });
  const steel = clay('#C9D2DE', { rough: 0.25, metal: 0.6 });
  const line = group([0.66, -0.12, 0], swim);
  part(capsule(0.018, 0.42), steel, { at: [0, -0.22, 0] }, line);
  part(
    torus(0.12, 0.034, Math.PI * 1.25),
    steel,
    { at: [-0.12, -0.46, 0], turn: [0, 0, Math.PI * 0.95] },
    line,
  );
  part(cone(0.06, 0.13, 10), steel, { at: [-0.235, -0.39, 0], turn: [0, 0, 0.2] }, line);
  const lamp = ownClay('#FFE0E0', { glow: '#FF2E45', glowStrength: 0 });
  part(sphere(0.075, 12), lamp, { at: [0.02, 0.66, 0], shadow: false }, swim);
  return Object.assign(g, {
    animate(time: number, alarm: number) {
      tail.rotation.y = Math.sin(time * (8 + alarm * 20)) * 0.55;
      for (const [i, fin] of fins.entries()) fin.rotation.x = Math.sin(time * 6) * (i ? 0.4 : -0.4);
      line.rotation.z = Math.sin(time * 3) * 0.16;
      swim.rotation.x = Math.sin(time * 46) * 0.16 * alarm;
      lamp.emissiveIntensity = alarm * 2.4;
    },
  });
}

const MAKERS: Record<FoeKind, () => FoeModel> = { bot: fraudBot, parcel, phish };

export const foeModel = (kind: FoeKind): FoeModel => MAKERS[kind]();
