import { Color, Euler, Group, Matrix4, Quaternion, Vector3 } from 'three/webgpu';
import { clamp, easeOutBack, lerp } from '../../engine/math.ts';
import { reducedMotion } from '../../engine/motion.ts';
import type { Plane } from './plane.ts';
import { UNIT } from './plane.ts';
import { ENEMIES, type Enemy, type EnemyKind, marchBeat, RULES, type State } from './sim.ts';
import { Batch, type Cell, type Paint, sculpt, voxelGeometry } from './voxels.ts';

type Foe = Exclude<EnemyKind, 'boss'>;

const EYE: Paint = { color: '#FFFFFF', side: '#10131F', from: 0, to: 2, glow: 0.9 };
const DARK = '#1B1E33';

/** Drawings are the left half of each rank and file, see `sculpt`. Two steps of the march, like the classic. */
interface Design {
  paints: Record<string, Paint>;
  steps: [string, string];
  /** The same without what the first hit knocks off. */
  hurt?: [string, string];
  /** Cubes across, which sets the size of one cube. */
  across: number;
}

const HAT = '...hhh ...bbb .hhhhh ';
const HAIR = '...... ...... ...ddd ';
const COAT: [string, string] = [
  '..kekk ..ffff .OOOOO aOOOOt a.OOOt ..O... .ll...',
  'a.kekk a.ffff aOOOOO .OOOOt ..OOOt ..O... ..ll..',
];
const PLUME = '....pp ...ppp ..VVVV ';
const HELM = '...... ...... ..VVVV ';
const ARMOUR: [string, string] = [
  '..kkek ..VVVV .WVVVV aWVVVg a.VVgg ..V... .ll...',
  'a.kkek a.VVVV aWVVVV .WVVVg ..VVgg ..V... ..ll..',
];

export const DESIGNS: Record<Foe, Design> = {
  /** A bank card on the attack: magnetic stripe, snapping claws. */
  chargeback: {
    across: 11,
    paints: {
      X: { color: '#FF4757', side: '#C9283F', from: -1, to: 1 },
      a: { color: '#FF6B77', side: '#C9283F', from: 0, to: 1 },
      s: { color: DARK, side: '#C9283F', from: -1, to: 1 },
      l: { color: '#C9283F', from: 0, to: 0 },
      e: EYE,
    },
    steps: [
      'a..... a..XXX aXXXXX .XXeXX .sssss .XXXXX ..l..l .ll...',
      '...... ...XXX .XXXXX aXXeXX asssss aXXXXX ..l..l ...l..',
    ],
  },
  /** Masked, with a hat that the first hit takes off. */
  fraudster: {
    across: 11,
    paints: {
      h: { color: '#3A2A5E', from: -1, to: 1 },
      b: { color: '#FF4757', from: -1, to: 1 },
      d: { color: '#5A3418', from: -1, to: 1 },
      k: { color: DARK, from: -1, to: 1 },
      f: { color: '#FFD9B0', from: -1, to: 1 },
      O: { color: '#FF8A1F', side: '#D9660A', from: -1, to: 1 },
      a: { color: '#FFA24A', side: '#D9660A', from: 0, to: 1 },
      t: { color: '#FFF1DC', side: '#D9660A', from: -1, to: 1 },
      l: { color: '#3A2A5E', from: 0, to: 1 },
      e: EYE,
    },
    steps: [HAT + COAT[0], HAT + COAT[1]],
    hurt: [HAIR + COAT[0], HAIR + COAT[1]],
  },
  /** The bug that takes the checkout down: a striped beetle on six legs. */
  bug: {
    across: 9,
    paints: {
      Y: { color: '#FFD02E', side: '#E09E00', from: -1, to: 2 },
      k: { color: DARK, from: -1, to: 2 },
      l: { color: '#4A3B12', from: 0, to: 0 },
      n: { color: '#FFE98A', from: 1, to: 1 },
      e: { ...EYE, from: 1, to: 3 },
    },
    steps: [
      '.n... ..n.. ..YYY l.YeY .lkkk l.YYY .lkkk l..YY',
      'n.... ..n.. ..YYY ..YeY llkkk ..YYY llkkk ...YY',
    ],
  },
  /** A fraudster in plate armour. The front shield is a model of its own. */
  shielded: {
    across: 11,
    paints: {
      p: { color: '#FF6FB5', from: 0, to: 0 },
      V: { color: '#A06BFF', side: '#6F3FD0', from: -1, to: 1 },
      W: { color: '#C9A8FF', side: '#6F3FD0', from: -2, to: 2 },
      a: { color: '#C9A8FF', side: '#6F3FD0', from: 0, to: 1 },
      k: { color: DARK, from: -1, to: 1 },
      g: { color: '#FFD766', from: -1, to: 1 },
      l: { color: '#4A2C94', from: 0, to: 1 },
      e: { ...EYE, color: '#8FFFF0' },
    },
    steps: [PLUME + ARMOUR[0], PLUME + ARMOUR[1]],
    hurt: [HELM + ARMOUR[0], HELM + ARMOUR[1]],
  },
};

/** Riot shield, carried low so that the visor stays in sight. */
const GUARD = sculpt('.ggggg ggwwww ggwwkk ggwwkk ggwwww .ggggg', {
  g: { color: '#2FE0CB', side: '#149C8C', from: 0, to: 0, glow: 0.18 },
  w: { color: '#B9FFF5', side: '#149C8C', from: 0, to: 0, glow: 0.12 },
  k: { color: '#0F6F64', from: 0, to: 0 },
});

/** Models are drawn a little larger than what can be hit, so they fill their place in the ranks. */
const OVERSIZE = 1.14;
export const HOVER = 0.62;
/** Seconds for a new wave to fly in. A laser needs longer than that to reach the front rank. */
const ENTRANCE = 0.42;
const BRIGHT = new Color(1, 1, 1);
const FLASH = new Color(3.4, 3.4, 3.4);
const WARNING = new Color(2.6, 1.5, 0.1);

interface Look {
  cells: Cell[];
  batch: Batch;
}

/** Every ordinary invader, drawn with one instanced mesh per pose. */
export class Fleet extends Group {
  /** How far the models lean back to face the camera, in radians. */
  lean = 0.5;
  /** Extra size on small screens. */
  boost = 1;
  private readonly looks = new Map<string, Look>();
  private readonly guards = new Batch(voxelGeometry(GUARD), 32);
  private readonly flashes = new Map<number, number>();
  private readonly plane: Plane;
  private waveAge = 0;
  private slide = 0;
  private readonly placed = new Matrix4();
  private readonly local = new Matrix4();
  private readonly at = new Vector3();
  private readonly turn = new Quaternion();
  private readonly angles = new Euler();
  private readonly size = new Vector3();
  private readonly tint = new Color();

  constructor(plane: Plane) {
    super();
    this.plane = plane;
    for (const [kind, design] of Object.entries(DESIGNS)) {
      for (const [state, steps] of Object.entries({ whole: design.steps, hurt: design.hurt })) {
        steps?.forEach((drawing, i) => {
          const cells = sculpt(drawing, design.paints);
          const batch = new Batch(voxelGeometry(cells), 64);
          this.looks.set(`${kind} ${state} ${i}`, { cells, batch });
          this.add(batch);
        });
      }
    }
    this.add(this.guards);
  }

  private look(enemy: Enemy, beat: number): Look | undefined {
    const kind = enemy.kind as Foe;
    const hurt = DESIGNS[kind].hurt && enemy.health < ENEMIES[kind].health;
    return this.looks.get(`${kind} ${hurt ? 'hurt' : 'whole'} ${Math.floor(beat) % 2}`);
  }

  /** Fresh ranks fly in from behind the horizon. */
  arrive(): void {
    this.waveAge = reducedMotion() ? 1 : 0;
    this.slide = 0;
    this.flashes.clear();
  }

  /** The ranks step towards the ship. The picture glides there instead of jumping. */
  drop(): void {
    this.slide = RULES.drop;
  }

  hit(id: number): void {
    this.flashes.set(id, 1);
  }

  /** Cubes of an invader and where they are, for when it breaks. */
  wreck(enemy: Enemy, state: State): { cells: Cell[]; model: Matrix4 } | null {
    const look = this.look(enemy, marchBeat(state));
    if (!look) return null;
    this.pose(enemy, enemy.x, enemy.y, 0, state);
    return { cells: look.cells, model: this.placed.clone() };
  }

  private pose(enemy: Enemy, x: number, y: number, time: number, state: State): void {
    const { w, h } = ENEMIES[enemy.kind];
    const beat = marchBeat(state) % 1;
    const wobble = Math.sin(time * 5 + enemy.id * 2.4) * (3 / UNIT);
    const rank = clamp((y - 50) / 250, 0, 1);
    const entered = clamp((this.waveAge - (1 - rank) * 0.05 - ((enemy.id * 7) % 5) * 0.012) / ENTRANCE, 0, 1);
    const come = 1 - easeOutBack(entered, 0.7);
    const flash = this.flashes.get(enemy.id) ?? 0;
    this.plane.place(this.at, x + w / 2, HOVER + wobble + come * 5, y + h / 2 - this.slide - flash * 9);
    this.at.z -= come * 13;
    this.angles.set(-this.lean - come * 0.7 - flash * 0.35, 0, -state.march.direction * 0.07 + come * 0.6);
    this.turn.setFromEuler(this.angles);
    const cube = ((w / UNIT) * OVERSIZE * this.boost) / DESIGNS[enemy.kind as Foe].across;
    const hop = Math.exp(-beat * 7) * 0.1;
    this.size.set(cube * (1 + hop * 0.6), cube * (1 - hop), cube);
    this.placed.compose(this.at, this.turn, this.size);
  }

  render(prev: State, curr: State, alpha: number, time: number, dt: number): void {
    this.waveAge += dt;
    this.slide *= Math.exp(-dt * 14);
    for (const [id, left] of this.flashes) {
      if (left <= 0.02) this.flashes.delete(id);
      else this.flashes.set(id, left * Math.exp(-dt * 13));
    }
    for (const { batch } of this.looks.values()) batch.begin();
    this.guards.begin();
    const before = new Map(prev.enemies.map((e) => [e.id, e]));
    for (const enemy of curr.enemies) {
      if (enemy.kind === 'boss') continue;
      const look = this.look(enemy, marchBeat(curr));
      if (!look) continue;
      const old = before.get(enemy.id) ?? enemy;
      this.pose(enemy, lerp(old.x, enemy.x, alpha), lerp(old.y, enemy.y, alpha), time, curr);
      const flash = this.flashes.get(enemy.id) ?? 0;
      look.batch.put(this.placed, this.tint.lerpColors(BRIGHT, FLASH, flash));
      if (enemy.kind === 'shielded') this.guard(enemy, time);
    }
    for (const { batch } of this.looks.values()) batch.end();
    this.guards.end();
  }

  /** Held out in front while it works, folded down at the feet while it does not. */
  private guard(enemy: Enemy, time: number): void {
    const since = (enemy.guarded ? RULES.guardUp : RULES.guardDown) - enemy.guardLeft;
    const moved = clamp(since / 9, 0, 1);
    const down = enemy.guarded ? 1 - moved : moved;
    const warning = enemy.guarded && enemy.guardLeft < RULES.guardWarning;
    const flicker = warning && (reducedMotion() || Math.sin(time * 34) > -0.2);
    this.angles.set(-down * 1.35, 0, 0);
    this.turn.setFromEuler(this.angles);
    this.local.compose(
      this.at.set(0, -1.6 - down * 3.4, 3.6 + down * 1.5),
      this.turn,
      this.size.setScalar(1 - down * 0.45),
    );
    this.guards.put(this.local.premultiply(this.placed), flicker ? WARNING : BRIGHT);
  }
}
