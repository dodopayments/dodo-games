import { Box3, Group, Matrix4, Vector3 } from 'three/webgpu';
import { labelTexture } from '../../engine/labels.ts';
import { clay } from '../../engine/materials.ts';
import { bake, cylinder, group, part, roundedBox } from '../../engine/models/shapes.ts';
import { BLOCK, cellX, cellZ } from './blocks.ts';
import { RULES } from './sim.ts';

/** How far the tray leans towards the player. */
const LEAN = 0.3;
const RAIL = 0.34;
const LIP = 0.66;
/** Room between the outer cells and the rails. */
const GAP = 0.06;
const FLOOR = -BLOCK.tall / 2;
const THICK = 0.4;
const HALF_X = RULES.letters / 2 + GAP;
const HALF_Z = RULES.guesses / 2 + GAP;
const BASE = FLOOR - THICK;
const FRONT = HALF_Z + LIP;
const BACK = -HALF_Z - RAIL;

/**
 * The tray, leaning on a stack of books. Its own space has the blocks at rest on y = 0; `root` puts the front
 * edge on the desk.
 */
export function createTray() {
  const root = new Group();
  root.rotation.x = LEAN;
  root.position.y = FRONT * Math.sin(LEAN) - BASE * Math.cos(LEAN);

  const lacquer = clay('#1C5A68', { rough: 0.35 });
  const felt = clay('#133C47', { rough: 1 });
  const ribs = clay('#2B7384', { rough: 0.5 });
  const brass = clay('#E8B64C', { rough: 0.25, metal: 0.8 });

  const still = group();
  const inner = { x: HALF_X * 2, z: HALF_Z * 2 };
  part(roundedBox(inner.x + 0.2, THICK, inner.z + 0.2, 0.05), felt, { at: [0, FLOOR - THICK / 2, 0] }, still);
  const ribTall = -FLOOR;
  for (let col = 0; col < RULES.letters - 1; col++) {
    const rib = roundedBox(0.09, ribTall, inner.z, 0.03, 2);
    part(rib, ribs, { at: [cellX(col) + 0.5, FLOOR / 2, 0] }, still);
  }
  for (let row = 0; row < RULES.guesses - 1; row++) {
    const rib = roundedBox(inner.x, ribTall, 0.09, 0.03, 2);
    part(rib, ribs, { at: [0, FLOOR / 2 - 0.004, cellZ(row) + 0.5] }, still);
  }
  const tall = 0.16 - BASE;
  const middle = (0.16 + BASE) / 2;
  const whole = FRONT - BACK;
  for (const side of [-1, 1]) {
    const rail = roundedBox(RAIL, tall, whole, 0.12, 4);
    part(rail, lacquer, { at: [side * (HALF_X + RAIL / 2), middle, (FRONT + BACK) / 2] }, still);
    for (const z of [BACK + RAIL / 2, FRONT - LIP / 2]) {
      part(
        cylinder(0.06, 0.06, 0.03, 16),
        brass,
        { at: [side * (HALF_X + RAIL / 2), 0.165, z], shadow: false },
        still,
      );
    }
  }
  const across = inner.x + RAIL;
  part(roundedBox(across, tall, RAIL, 0.12, 4), lacquer, { at: [0, middle, BACK + RAIL / 2] }, still);
  part(
    roundedBox(across, tall - 0.06, LIP, 0.12, 4),
    lacquer,
    { at: [0, middle - 0.03, FRONT - LIP / 2] },
    still,
  );
  root.add(bake(still));

  const plateAt: [number, number, number] = [0, 0.1, FRONT - LIP / 2];
  part(roundedBox(2.5, 0.05, 0.4, 0.02, 2), brass, { at: plateAt }, root);
  const face = part(
    roundedBox(2.4, 0.02, 0.32, 0.008, 1),
    brass,
    { at: [0, 0.122, plateAt[2]], shadow: false },
    root,
  );

  root.updateMatrixWorld();
  const outline = new Box3(new Vector3(-HALF_X - RAIL, BASE, BACK), new Vector3(HALF_X + RAIL, 0.6, FRONT));

  return {
    root,
    /** World height and depth of the tray's upper back edge, where things can lean or stand. */
    rear: new Vector3(0, BASE, BACK).applyMatrix4(root.matrixWorld),
    /** The tray in its own space, and how to get from there to the world. */
    outline,
    toWorld: new Matrix4().copy(root.matrixWorld),
    /** The brass plate on the front edge. */
    label(text: string) {
      face.material = clay('#FFFFFF', {
        rough: 0.4,
        metal: 0.15,
        map: labelTexture(text, {
          color: '#3A2A08',
          background: '#F2CE74',
          width: 768,
          height: 102,
          size: 74,
        }),
      });
    },
  };
}
