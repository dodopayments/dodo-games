import { Group, type Matrix4, Mesh, Vector3 } from 'three/webgpu';
import { clay } from '../../engine/materials.ts';
import { approach, clamp, easeOutBack, lerp } from '../../engine/math.ts';
import { group, part, sphere } from '../../engine/models/shapes.ts';
import { reducedMotion } from '../../engine/motion.ts';
import { createRng, random } from '../../engine/rng.ts';
import type { Plane } from './plane.ts';
import { UNIT } from './plane.ts';
import { ENEMIES, type Enemy, marchBeat, RULES, type State } from './sim.ts';
import { type Cell, LOOSE_CUBE, type Paint, sculpt, voxelGeometry, voxelSkin } from './voxels.ts';

/** A moving piece of a boss. */
interface PartDesign {
  drawing: string;
  /** Where its middle sits, in cubes. */
  at: [number, number, number];
  /** Drawn twice, the second one mirrored, for arms and wings. `at` is the right one. */
  pair?: boolean;
  role: 'body' | 'jaw' | 'arm' | 'wing';
}

interface BossDesign {
  paints: Record<string, Paint>;
  parts: PartDesign[];
}

const GLOVE = '.WWW. WWWWW WWWWW .WWW.';

/** The original has one boss that comes back every fifth wave. It returns in three guises. */
const DESIGNS: BossDesign[] = [
  {
    // A horned skull with a jaw that drops.
    paints: {
      V: { color: '#8B4DFF', side: '#5B27BF', from: -3, to: 2 },
      v: { color: '#6A35D8', side: '#5B27BF', from: -3, to: 1 },
      k: { color: '#1A1036', from: -3, to: 0 },
      r: { color: '#FF3B4E', side: '#1A1036', from: -2, to: 1, glow: 1.3 },
      W: { color: '#FFF1DC', side: '#CDB9A0', from: 0, to: 2 },
      w: { color: '#1A1036', from: 0, to: 1 },
      H: { color: '#FFE3B0', side: '#D9B27A', from: -1, to: 0 },
      A: { color: '#A978FF', side: '#5B27BF', from: -1, to: 1 },
      T: { color: '#FFF1DC', side: '#CDB9A0', from: 0, to: 1 },
    },
    parts: [
      {
        role: 'body',
        at: [0, 2, 0],
        drawing: `H.......... HH......... .HH..VVVVVV .HHVVVVVVVV ..VVVVVVVVV ..VvvvvVVVV ..VkkkkkVVV
          ..VkrrrkVVV ..VkrrrkVVv ..VkkkkkVkk ..vVVVVVVkk ...vVVVVVVV ....WWwWWwW`,
      },
      { role: 'jaw', at: [0, -6.5, 0], drawing: '....WwWWwWW ...VVVVVVVV ...vVVVVVVV .....vvvvvv' },
      { role: 'arm', pair: true, at: [12, -3, 1], drawing: 'T.. TA. .AA .AA' },
    ],
  },
  {
    // The queen of the bugs: striped, winged, with pincers.
    paints: {
      Y: { color: '#FFC21A', side: '#D98A00', from: -3, to: 2 },
      k: { color: '#231C3D', from: -3, to: 2 },
      n: { color: '#FFE98A', from: 0, to: 0 },
      r: { color: '#F0142E', side: '#231C3D', from: -1, to: 3, glow: 0.7 },
      c: { color: '#FF6FB5', from: -1, to: 0 },
      l: { color: '#231C3D', from: -1, to: 0 },
      w: { color: '#DDF4FF', side: '#9CC8F0', from: 0, to: 0, glow: 0.12 },
      m: { color: '#FF6A3D', side: '#B53A18', from: 0, to: 2 },
    },
    parts: [
      {
        role: 'body',
        at: [0, 0, 0],
        drawing: `n.......... .nn........ ...n...c.cc ....n.YYYYY .....YkkYYY .....krrkYY .....krrrkY
          .....YkrrkY ...l.YYkkYY l.lllkkkkkk ll..YYYYYYY .l.lYYYYYYY l.lllkkkkkk ll..YYYYYYY .l...YYYYYY
          ..lllkkkkkk ......YYYYY ........kkk`,
      },
      { role: 'wing', pair: true, at: [9.5, 2, -4], drawing: '.www wwww wwww wwww .www ..ww' },
      { role: 'jaw', pair: true, at: [3.6, -1.6, 4], drawing: '.m mm m.' },
    ],
  },
  {
    // The ringleader: top hat, mask, monocle, white gloves.
    paints: {
      h: { color: '#33265E', side: '#221A44', from: -3, to: 2 },
      H: { color: '#33265E', side: '#221A44', from: -5, to: 4 },
      b: { color: '#FF3B4E', side: '#B0202F', from: -3, to: 2 },
      f: { color: '#FFD9B0', side: '#E0AE7C', from: -3, to: 2 },
      k: { color: '#1A1036', from: -3, to: 2 },
      r: { color: '#FFE36B', side: '#1A1036', from: -1, to: 3, glow: 1.2 },
      m: { color: '#5A3418', from: 0, to: 4 },
      O: { color: '#FF8A1F', side: '#C75E06', from: -3, to: 2 },
      o: { color: '#D9660A', side: '#C75E06', from: -3, to: 1 },
      y: { color: '#FFD766', side: '#C75E06', from: -3, to: 3 },
      W: { color: '#FFFFFF', side: '#C9D3EA', from: -1, to: 1 },
    },
    parts: [
      {
        role: 'body',
        at: [0, 1, 0],
        drawing: `....hhhhhhh ....hhhhhhh ....hhhhhhh ....bbbbbbb .HHHHHHHHHH ....fffffff ...kkkkkkkk
          ...kkrrrkkk ...kkrrrkkk ...fkkkkkff ....fffffff ..mmmmmmmff ...oOOOOOOO ..OOOOOOOyO .OOOOOOOOOO
          .oOOOOOOOyO ..oooOOOOOO`,
      },
      { role: 'jaw', at: [0, -1.8, 1.5], drawing: '.kkk ..kk' },
      { role: 'arm', pair: true, at: [13, -4, 2], drawing: GLOVE },
    ],
  },
];

/** World size of one cube. */
const CUBE = 0.142;
/** Share of the cubes still there when the last hit lands. */
const LEFTOVER = 0.42;
const ENTRANCE = 0.55;

interface Piece {
  design: PartDesign;
  root: Group;
  mesh: Mesh;
  /** In the order they hold out: the last ones go first. */
  cells: Cell[];
  side: 1 | -1;
}

interface Model {
  root: Group;
  pieces: Piece[];
  skin: ReturnType<typeof voxelSkin>;
}

const mirrored = (cells: Cell[]) => cells.map((cell) => ({ ...cell, x: -cell.x }));

/** A one-sided drawing, centred, for parts that come in pairs. */
function half(drawing: string, paints: Record<string, Paint>): Cell[] {
  const cells = sculpt(drawing, paints).filter((cell) => cell.x <= 0);
  const middle = (Math.min(...cells.map((c) => c.x)) + Math.max(...cells.map((c) => c.x))) / 2;
  return cells.map((cell) => ({ ...cell, x: cell.x - middle }));
}

function build(design: BossDesign, seed: number): Model {
  const root = new Group();
  const skin = voxelSkin();
  const rng = createRng(seed);
  const pieces = design.parts.flatMap((part): Piece[] => {
    const { drawing, pair, at } = part;
    const drawn = pair ? half(drawing, design.paints) : sculpt(drawing, design.paints);
    const order = new Map(
      drawn.map((cell) => [cell, (cell.glow > 0.5 ? -9 : 0) + random(rng) * 7 + Math.hypot(cell.x, cell.y)]),
    );
    const cells = drawn.sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
    return (pair ? ([-1, 1] as const) : ([1] as const)).map((side) => {
      const holder = group([at[0] * side, at[1], at[2]], root);
      const own = pair && side === 1 ? mirrored(cells) : cells;
      const mesh = new Mesh(voxelGeometry(own, true), skin.material);
      mesh.castShadow = mesh.receiveShadow = true;
      holder.add(mesh);
      return { design: part, root: holder, mesh, cells: own, side };
    });
  });
  root.scale.setScalar(CUBE);
  root.visible = false;
  return { root, pieces, skin };
}

const standing = (cells: number, health: number) =>
  Math.round(cells * lerp(LEFTOVER, 1, clamp(health / ENEMIES.boss.health, 0, 1)));

export const bossName = (wave: number) => {
  const visit = Math.floor(wave / RULES.bossEvery);
  return visit > 1 ? `Mega Breach ${visit}` : 'Mega Breach';
};

/** The boss in its guises. It loses cubes with every hit and opens up before it fires. */
export class Bosses extends Group {
  lean = 0.4;
  boost = 1;
  private readonly models = DESIGNS.map((design, i) => build(design, 11 + i));
  private readonly muzzles: Mesh[] = [];
  private readonly plane: Plane;
  private age = 0;
  private flash = 0;
  private open = 0;
  private readonly at = new Vector3();

  constructor(plane: Plane) {
    super();
    this.plane = plane;
    for (const { root } of this.models) this.add(root);
    const hot = clay('#FFB199', { glow: '#FF3B4E', glowStrength: 2.4 });
    for (let i = 0; i < 3; i++) {
      const orb = part(sphere(0.2, 18), hot, { shadow: false }, this);
      orb.visible = false;
      this.muzzles.push(orb);
    }
  }

  arrive(): void {
    this.age = reducedMotion() ? 1 : 0;
    this.flash = this.open = 0;
  }

  private model(state: State): Model | undefined {
    return this.models[(Math.max(1, Math.floor(state.wave / RULES.bossEvery)) - 1) % this.models.length];
  }

  /** Cubes that come loose with this hit, one list for each part of the model. */
  hit(state: State, health: number): { cells: Cell[]; model: Matrix4 }[] {
    this.flash = 1;
    return this.loose(state, (count) => [standing(count, health), standing(count, health + 1)]);
  }

  /** Everything that is still there. */
  wreck(state: State): { cells: Cell[]; model: Matrix4 }[] {
    return this.loose(state, (count) => [0, standing(count, 1)]);
  }

  private loose(state: State, range: (count: number) => [number, number]) {
    return (this.model(state)?.pieces ?? []).map(({ cells, mesh }) => ({
      cells: cells.slice(...range(cells.length)),
      model: mesh.matrixWorld,
    }));
  }

  render(prev: State, curr: State, alpha: number, time: number, dt: number): void {
    const boss = curr.enemies.find((e) => e.kind === 'boss');
    const model = this.model(curr);
    for (const { root } of this.models) root.visible = boss !== undefined && root === model?.root;
    const next = boss?.charges[0];
    for (const [i, orb] of this.muzzles.entries()) this.muzzle(orb, i - 1, boss, next, time);
    if (!boss || !model) return;
    this.age += dt;
    this.flash = approach(this.flash, 0, 14, dt);
    const old = prev.enemies.find((e) => e.id === boss.id) ?? boss;
    const { w, h } = ENEMIES.boss;
    const come = 1 - easeOutBack(clamp(this.age / ENTRANCE, 0, 1), 1.1);
    const bob = reducedMotion() ? 0 : Math.sin(time * 3.33) * (6 / UNIT);
    this.plane.place(
      this.at,
      lerp(old.x, boss.x, alpha) + w / 2,
      1.35 + bob + come * 9,
      lerp(old.y, boss.y, alpha) + h / 2 - this.flash * 6,
    );
    const { root, skin } = model;
    root.position.copy(this.at);
    root.position.z -= come * 12;
    root.scale.setScalar(CUBE * this.boost);
    root.rotation.set(-this.lean - this.flash * 0.12, come * 2.4, -curr.march.direction * 0.05);

    const roar = this.age < 1.3 ? 1 : 0;
    const wound = next === undefined ? 0 : 1 - next / RULES.bossTell;
    this.open = approach(this.open, Math.max(roar, wound > 0 ? 1 : 0), 12, dt);
    skin.gain.value = 0.7 + this.open * 1.1 + wound * 0.8;
    skin.flash.value = this.flash * 0.55;
    const beat = Math.floor(marchBeat(curr)) % 2;
    for (const piece of model.pieces) this.move(piece, beat, boss.health, time, dt);
  }

  private move(
    { design, root, mesh, cells, side }: Piece,
    beat: number,
    health: number,
    time: number,
    dt: number,
  ) {
    const [x, y, z] = design.at;
    const { open } = this;
    mesh.geometry.setDrawRange(0, standing(cells.length, health) * LOOSE_CUBE);
    if (design.role === 'jaw' && design.pair) {
      root.rotation.z = side * open * 0.7;
      root.position.set(x * side + side * open * 1.2, y, z);
    } else if (design.role === 'jaw') {
      root.position.set(x, y - open * 2.6, z);
      root.rotation.x = open * 0.22;
    } else if (design.role === 'arm') {
      const lift = (beat === (side === 1 ? 0 : 1) ? 2.2 : -0.6) + open * 3;
      root.position.y = approach(root.position.y, y + lift, 14, dt);
      root.rotation.z = approach(root.rotation.z, side * (0.25 + open * 0.45), 10, dt);
    } else if (design.role === 'wing') {
      const flap = reducedMotion() ? 0.3 : Math.sin(time * 26) * 0.35 + 0.25;
      root.rotation.y = side * flap;
      root.rotation.z = side * (0.3 + open * 0.3);
    }
  }

  /** Three lights grow where the shots of the next volley will come from. */
  private muzzle(orb: Mesh, slot: number, boss: Enemy | undefined, next: number | undefined, time: number) {
    orb.visible = boss !== undefined && next !== undefined;
    if (!boss || next === undefined) return;
    const { w, h } = ENEMIES.boss;
    const grown = 1 - next / RULES.bossTell;
    this.plane.place(orb.position, boss.x + w / 2 + slot * 22, 0.5, boss.y + h);
    orb.position.x += slot * 0.35 * (1 - grown);
    const pulse = reducedMotion() ? 0 : Math.sin(time * 40) * 0.12;
    orb.scale.setScalar(this.boost * (0.25 + grown * 1.15 + pulse * grown));
  }
}
