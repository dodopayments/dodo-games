import { Group, type Mesh, PlaneGeometry, type Vector3 } from 'three/webgpu';
import { labelTexture } from '../../engine/labels.ts';
import { clay, INK, LIME } from '../../engine/materials.ts';
import { approach, clamp, easeOutBack } from '../../engine/math.ts';
import { Dodo } from '../../engine/models/dodo.ts';
import { bake, cylinder, group, part, roundedBox, sphere } from '../../engine/models/shapes.ts';
import { reducedMotion } from '../../engine/motion.ts';
import { RULES } from './sim.ts';

export const COUNTER = { z: 2.15, depth: 1.15, height: 0.92 } as const;
/** How long the drawer stays out after a sale. */
const DRAWER_SECONDS = 0.34;
const RECEIPT_SECONDS = 0.75;
/** The charge lamps chase each other for this long after an Instant Settlement. */
const PARTY_SECONDS = 1.6;

function counter(): Group {
  const g = new Group();
  const { z, depth, height } = COUNTER;
  const wide = 26;
  part(
    roundedBox(wide, height - 0.08, depth - 0.2, 0.04, 2),
    clay('#B4513C', { rough: 0.75 }),
    { at: [0, (height - 0.08) / 2, z] },
    g,
  );
  part(
    roundedBox(wide, 0.12, depth, 0.05, 3),
    clay('#D9A468', { rough: 0.5 }),
    { at: [0, height - 0.06, z] },
    g,
  );
  const trim = clay('#8E3B2C', { rough: 0.8 });
  for (let i = 0; i < 18; i++) {
    part(roundedBox(1.1, 0.5, 0.05, 0.02, 1), trim, { at: [i * 1.4 - 11.9, 0.42, z + depth / 2 - 0.1] }, g);
  }
  return g;
}

function clutter(): Group {
  const g = new Group();
  const top = COUNTER.height;
  // A jar of sweets and a tray of chocolate bars for people who cannot wait.
  const jar = group([1.95, top, COUNTER.z - 0.08], g);
  part(cylinder(0.2, 0.2, 0.34, 24), clay('#F3E7D2', { rough: 0.3 }), { at: [0, 0.17, 0] }, jar);
  part(cylinder(0.17, 0.17, 0.08, 24), clay('#B4483C', { rough: 0.5 }), { at: [0, 0.38, 0] }, jar);
  const tray = group([2.75, top, COUNTER.z - 0.05], g);
  part(roundedBox(0.8, 0.12, 0.5, 0.03), clay('#8A5A34', { rough: 0.8 }), { at: [0, 0.07, 0] }, tray);
  for (let i = 0; i < 6; i++) {
    const wrap = clay(['#7E3F47', '#D9A441', '#EFE4CF'][i % 3] ?? '#7E3F47', { rough: 0.5 });
    part(
      roundedBox(0.1, 0.22, 0.38, 0.02, 1),
      wrap,
      { at: [(i - 2.5) * 0.12, 0.2, 0], turn: [0, 0, 0.14] },
      tray,
    );
  }
  return g;
}

export class Till extends Group {
  readonly dodo = new Dodo();
  private readonly register = group([0, COUNTER.height, COUNTER.z], this);
  private readonly drawer = group([0, 0.16, 0.2], this.register);
  private readonly paper: Mesh;
  private readonly bulbs: Mesh[] = [];
  private readonly on = clay(LIME, { glow: LIME, glowStrength: 1.1 });
  private readonly gold = clay('#FFC629', { glow: '#FFC629', glowStrength: 1.6 });
  private readonly off = clay('#5B5D52', { rough: 0.4 });
  private open = 0;
  private slide = 0;
  private printed = RECEIPT_SECONDS;
  private squash = 0;
  private party = 0;
  private time = 0;
  private mood: 'cheer' | 'hit' = 'cheer';
  private moodFor = 0;

  constructor() {
    super();
    this.add(bake(counter()), bake(clutter()));

    const { register, drawer, dodo } = this;
    const shell = clay('#F3E8D2', { rough: 0.45 });
    const trim = clay('#B4513C', { rough: 0.5 });
    const steel = clay('#C9C4B8', { rough: 0.3, metal: 0.6 });
    const body = new Group();
    part(roundedBox(1.16, 0.32, 0.8, 0.06), trim, { at: [0, 0.16, 0] }, body);
    part(roundedBox(1.06, 0.42, 0.56, 0.1), shell, { at: [0, 0.5, -0.1] }, body);
    // Keys face the cashier.
    const pad = group([0, 0.52, 0.22], body);
    pad.rotation.x = -0.62;
    part(roundedBox(0.94, 0.42, 0.08, 0.03), shell, {}, pad);
    for (let i = 0; i < 12; i++) {
      const paint = i % 4 === 3 ? trim : clay('#FFFFFF', { rough: 0.5 });
      part(
        roundedBox(0.14, 0.085, 0.07, 0.02, 2),
        paint,
        { at: [((i % 4) - 1.5) * 0.19, (1 - Math.floor(i / 4)) * 0.12, 0.05] },
        pad,
      );
    }
    // A lamp board on top shows the Instant Settlement charge, one lamp per correct answer in a row.
    part(cylinder(0.05, 0.05, 0.2, 14), steel, { at: [0, 0.78, -0.12] }, body);
    part(roundedBox(1.5, 0.4, 0.14, 0.06), clay(INK, { rough: 0.45 }), { at: [0, 0.98, -0.12] }, body);
    const name = clay('#FFFFFF', {
      map: labelTexture('Dodo Pay', { color: '#F7F7F2', background: INK, width: 512, height: 96, size: 78 }),
    });
    part(new PlaneGeometry(0.96, 0.18), name, { at: [0, 1.05, -0.045], shadow: false }, body);
    register.add(bake(body));
    for (let i = 0; i < RULES.settleCombo; i++) {
      this.bulbs.push(
        part(sphere(0.048, 14), this.off, { at: [(i - 4.5) * 0.136, 0.88, -0.04], shadow: false }, register),
      );
    }

    const tray = new Group();
    part(roundedBox(1, 0.2, 0.62, 0.03), clay('#8E3B2C', { rough: 0.6 }), {}, tray);
    part(roundedBox(0.92, 0.04, 0.5, 0.01, 1), clay('#3B2A22'), { at: [0, 0.09, 0], shadow: false }, tray);
    for (let i = 0; i < 9; i++) {
      const coin = clay('#FFC53D', { rough: 0.3, metal: 0.5 });
      part(
        cylinder(0.075, 0.075, 0.03, 16),
        coin,
        { at: [((i % 5) - 2) * 0.17, 0.12, i < 5 ? 0.12 : -0.05] },
        tray,
      );
    }
    part(roundedBox(0.26, 0.06, 0.05, 0.02, 2), steel, { at: [0, 0, 0.33] }, tray);
    drawer.add(bake(tray));

    this.paper = part(
      roundedBox(0.3, 0.5, 0.012, 0.005, 1),
      clay('#FFFEF8', { rough: 0.9 }),
      { at: [0.38, 0.8, -0.2] },
      register,
    );
    this.paper.visible = false;

    dodo.pace = 1.2;
    const box = part(
      roundedBox(1.1, 0.26, 1, 0.06),
      clay('#A9713F', { rough: 0.8 }),
      { at: [0, -0.13, 0] },
      dodo,
    );
    box.castShadow = false;
    // The cashier's apron and paper hat.
    const cloth = clay('#FBF6EA', { rough: 0.9 });
    const band = clay('#B4513C', { rough: 0.8 });
    const hat = group([0.17, 1.6, 0], dodo);
    part(roundedBox(0.5, 0.2, 0.3, 0.07), cloth, { at: [0, 0.03, 0] }, hat);
    part(roundedBox(0.52, 0.07, 0.32, 0.03), band, { at: [0, -0.05, 0] }, hat);
    this.add(dodo);
  }

  /** Where money comes out, in world units. */
  mouth(out: Vector3): Vector3 {
    return this.register.localToWorld(out.set(0, 0.5, 0.35));
  }

  /** Stands the till and the cashier along the counter. `turn` faces the dodo towards the queue. */
  place(x: number, dodoX: number, turn: number): void {
    this.register.position.x = x;
    this.dodo.position.set(dodoX, 0.26, COUNTER.z + 1.05);
    this.dodo.rotation.y = turn;
  }

  ring(): void {
    this.open = DRAWER_SECONDS;
    this.printed = 0;
    this.squash = 1;
    this.react('cheer', 0.45);
    this.dodo.bounce(-0.6);
  }

  refuse(): void {
    this.react('hit', 0.4);
  }

  celebrate(): void {
    this.party = PARTY_SECONDS;
    this.react('cheer', PARTY_SECONDS);
  }

  private react(mood: 'cheer' | 'hit', seconds: number): void {
    this.mood = mood;
    this.moodFor = seconds;
  }

  update(charge: number, closed: boolean, dt: number): void {
    this.time += dt;
    const { dodo, drawer, paper, register } = this;
    this.open = Math.max(0, this.open - dt);
    this.party = Math.max(0, this.party - dt);
    this.moodFor = Math.max(0, this.moodFor - dt);
    this.printed += dt;
    this.slide = approach(this.slide, this.open > 0 || this.party > 0 ? 1 : 0, 26, dt);
    drawer.position.z = 0.1 + this.slide * 0.42;
    this.squash = approach(this.squash, 0, 14, dt);
    const press = reducedMotion() ? 0 : this.squash;
    register.scale.set(1 + press * 0.05, 1 - press * 0.09, 1 + press * 0.05);

    // Each sale prints a slip that shoots up out of the till and curls away.
    paper.visible = this.printed < RECEIPT_SECONDS;
    if (paper.visible) {
      const t = this.printed / RECEIPT_SECONDS;
      const rise = easeOutBack(clamp(t / 0.35, 0, 1), 1.4);
      const away = clamp((t - 0.5) / 0.5, 0, 1);
      paper.position.set(0.38 + away * 0.25, 0.55 + rise * 0.55 + away * 0.6, -0.2);
      paper.rotation.set(-away * 0.8, 0, -away * 0.9);
      paper.scale.setScalar(1 - away * away);
    }

    const chase = Math.floor(this.time * 14);
    this.bulbs.forEach((bulb, i) => {
      if (this.party > 0) bulb.material = reducedMotion() || (i + chase) % 3 ? this.gold : this.off;
      else bulb.material = i < charge ? this.on : this.off;
      bulb.scale.setScalar(i < charge || this.party > 0 ? 1.25 : 1);
    });

    dodo.pose = closed ? 'hit' : this.moodFor > 0 ? this.mood : 'idle';
    dodo.pace = dodo.pose === 'cheer' ? 2.6 : 1.2;
    dodo.update(dt);
  }
}
