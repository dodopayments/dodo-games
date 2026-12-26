import { Group, InstancedMesh, type Material, Matrix4, type Mesh, Quaternion, Vector3 } from 'three/webgpu';
import { clay, LIME } from '../../engine/materials.ts';
import { approach, easeOutBack, TAU } from '../../engine/math.ts';
import { bake, cylinder, group, part, roundedBox, sphere, torus } from '../../engine/models/shapes.ts';
import { reducedMotion } from '../../engine/motion.ts';
import type { Ground } from './plate.ts';
import { honeypotOf, type State, turretRange, UNIT } from './sim.ts';

const UP = new Vector3(0, 1, 0);
const DASHES = 72;

/** A dashed circle that follows the floor down the plate's edge. Shows how far a defence reaches. */
class ReachRing extends InstancedMesh {
  private drawn = '';
  private readonly matrix4 = new Matrix4();
  private readonly turn = new Quaternion();
  private readonly at = new Vector3();
  private readonly size = new Vector3();

  constructor(skin: Material) {
    super(roundedBox(1, 0.03, 0.09, 0.012, 1), skin, DASHES);
    this.frustumCulled = false;
    this.receiveShadow = true;
  }

  draw(ground: Ground, x: number, z: number, radius: number): void {
    const key = [x, z, radius, ground.roof.x].join();
    if (key === this.drawn) return;
    this.drawn = key;
    const length = ((TAU * radius) / DASHES) * 0.5;
    for (let i = 0; i < DASHES; i++) {
      const angle = (i / DASHES) * TAU;
      const px = x + Math.sin(angle) * radius;
      const pz = z + Math.cos(angle) * radius;
      const onRoof = Math.abs(px) < ground.roof.x - 0.5 && Math.abs(pz) < ground.roof.z - 0.5;
      this.at.set(px, ground.height(px, pz) + 0.02, pz);
      this.turn.setFromAxisAngle(UP, angle);
      this.size.set(onRoof ? length : 0, onRoof ? 1 : 0, onRoof ? 1 : 0);
      this.setMatrixAt(i, this.matrix4.compose(this.at, this.turn, this.size));
    }
    this.instanceMatrix.needsUpdate = true;
  }
}

/** A clay pot of honey with a gold rim for every level. */
function honeypotModel(): { pot: Group; bands: Mesh[] } {
  const pot = new Group();
  const still = new Group();
  const clayPot = clay('#F2A51E', { rough: 0.38 });
  const honey = clay('#FFC933', { rough: 0.12, glow: '#FFB020', glowStrength: 0.35 });
  const brown = clay('#7A4310', { rough: 0.5 });
  part(cylinder(0.62, 0.7, 0.12, 6), clay('#F6F9FC', { rough: 0.5 }), { at: [0, 0.06, 0] }, still);
  part(sphere(0.62, 28), clayPot, { at: [0, 0.6, 0], scale: [1, 0.86, 1] }, still);
  part(torus(0.4, 0.1), clayPot, { at: [0, 1.06, 0], turn: [Math.PI / 2, 0, 0] }, still);
  part(cylinder(0.38, 0.38, 0.06, 26), honey, { at: [0, 1.08, 0], shadow: false }, still);
  for (const [angle, drop] of [
    [0.4, 0.34],
    [-0.35, 0.2],
    [1.3, 0.24],
    [2.7, 0.3],
    [-1.5, 0.26],
  ] as const) {
    const run = group([Math.sin(angle) * 0.47, 1.06, Math.cos(angle) * 0.47], still);
    part(roundedBox(0.17, drop * 2, 0.13, 0.06), honey, { at: [0, -drop * 0.7, 0] }, run);
  }
  for (const [x, y] of [
    [0, 0.72],
    [-0.15, 0.47],
    [0.15, 0.47],
  ] as const) {
    part(
      cylinder(0.14, 0.14, 0.08, 6),
      brown,
      { at: [x, y, 0.58 - Math.abs(x) * 0.25], turn: [Math.PI / 2, 0, 0], shadow: false },
      still,
    );
  }
  part(cylinder(0.04, 0.04, 1, 10), brown, { at: [0.2, 1.4, -0.08], turn: [0.2, 0, -0.42] }, still);
  part(sphere(0.15, 14), brown, { at: [0.4, 1.86, -0.17], scale: [1, 1.2, 1] }, still);
  pot.add(bake(still));
  const gold = clay('#FFF2C4', { rough: 0.25, metal: 0.4 });
  const bands = [0.34, 0.24, 0.44].map((y, i) =>
    part(torus(0.6 - i * 0.02, 0.03), gold, { at: [0, y, 0], turn: [Math.PI / 2, 0, 0] }, pot),
  );
  return { pot, bands };
}

const LIGHT_ON = [
  clay('#FF4757', { glow: '#FF4757', glowStrength: 1.4 }),
  clay('#FFB020', { glow: '#FFB020', glowStrength: 1.4 }),
  clay('#22C07A', { glow: '#22C07A', glowStrength: 1.2 }),
];
const LIGHT_OFF = clay('#3B4354', { rough: 0.5 });

interface Signal {
  root: Group;
  lamps: Mesh[];
  shown: number;
}

function trafficLight(): Signal {
  const root = new Group();
  const still = new Group();
  const ink = clay('#232A38', { rough: 0.5 });
  part(cylinder(0.26, 0.32, 0.12, 16), clay('#F6F9FC', { rough: 0.5 }), { at: [0, 0.06, 0] }, still);
  part(cylinder(0.055, 0.07, 0.8, 12), clay('#7488A2', { rough: 0.5 }), { at: [0, 0.5, 0] }, still);
  const tilted = group([0, 1.24, 0.02], still);
  tilted.rotation.x = -0.35;
  part(roundedBox(0.42, 1.02, 0.26, 0.1), ink, {}, tilted);
  root.add(bake(still));
  const head = group([0, 1.24, 0.02], root);
  head.rotation.x = -0.35;
  const lamps = [0.3, 0, -0.3].map((y) =>
    part(sphere(0.125, 16), LIGHT_OFF, { at: [0, y, 0.12], scale: [1, 1, 0.5], shadow: false }, head),
  );
  return { root, lamps, shown: 0 };
}

/** What the player has bought and put on the plate. */
export class Defenses extends Group {
  private readonly honey = honeypotModel();
  private readonly pull = new ReachRing(clay('#FFB020', { rough: 0.6 }));
  private readonly range = new ReachRing(clay(LIME, { rough: 0.6 }));
  private readonly signals: Signal[] = Array.from({ length: 5 }, trafficLight);
  private ground: Ground | null = null;
  private time = 0;
  private gulp = 0;
  private potShown = 0;

  constructor() {
    super();
    this.add(this.honey.pot, this.pull, this.range, ...this.signals.map((signal) => signal.root));
  }

  build(ground: Ground): void {
    this.ground = ground;
    // Far corners first, so the first ones bought never stand in front of the core.
    const order = [4, 5, 3, 0, 2];
    this.signals.forEach(({ root }, i) => {
      const [x, z] = ground.corners[order[i] ?? 0] ?? [0, 0];
      const far = Math.hypot(x, z);
      root.position.set(x * (1 - 1.1 / far), 0, z * (1 - 1.1 / far));
    });
  }

  /** The honeypot swallows a bot. */
  swallow(): void {
    this.gulp = 1;
  }

  /** Makes everything grow in again at the start of a run. */
  reset(): void {
    this.potShown = this.gulp = 0;
    for (const signal of this.signals) signal.shown = 0;
  }

  update(state: State, dt: number): void {
    const { ground } = this;
    if (!ground) return;
    this.time += dt;
    this.gulp = Math.max(0, this.gulp - dt * 3);
    const { levels } = state;

    const pot = honeypotOf(state);
    const { pot: model, bands } = this.honey;
    this.potShown = pot ? Math.min(1, this.potShown + dt * 2.6) : 0;
    model.visible = this.pull.visible = pot !== null;
    if (pot) {
      const x = pot.x / UNIT;
      const z = pot.y / UNIT;
      const swell = 1 + Math.sin(this.gulp * Math.PI) * 0.28;
      const size = (pot.r / UNIT / 0.68) * easeOutBack(this.potShown);
      model.position.set(x, 0, z);
      model.scale.set(size * swell, size * (2 - swell), size * swell);
      bands.forEach((band, i) => {
        band.visible = i < levels.honeypot;
      });
      this.pull.draw(ground, x, z, pot.reach / UNIT);
    }

    this.range.visible = levels.firewall > 0;
    if (levels.firewall > 0) this.range.draw(ground, 0, 0, turretRange(levels.firewall) / UNIT);

    const phase = reducedMotion() ? 1 : Math.floor(this.time * 1.4) % 3;
    this.signals.forEach((signal, i) => {
      const bought = i < levels.limiter;
      signal.shown = approach(signal.shown, bought ? 1 : 0, 9, dt);
      signal.root.visible = bought;
      signal.root.scale.setScalar(Math.max(0.01, signal.shown));
      signal.lamps.forEach((lamp, k) => {
        lamp.material = (k + i) % 3 === phase ? (LIGHT_ON[k] ?? LIGHT_OFF) : LIGHT_OFF;
      });
    });
  }
}
