import { CylinderGeometry, Fog, Group, type Mesh, Vector3 } from 'three/webgpu';
import { clay, INK, LIME, ownClay } from '../../engine/materials.ts';
import { approach, clamp, easeOutBack, lerp, smoothstep, TAU } from '../../engine/math.ts';
import { group, part, torus } from '../../engine/models/shapes.ts';
import { reducedMotion } from '../../engine/motion.ts';
import { Pool } from '../../engine/pool.ts';
import type { GameContext } from '../../engine/runtime.ts';
import { createCamera } from './camera.ts';
import { type FoeModel, foeModel } from './foes.ts';
import { createHeights } from './heights.ts';
import { Hero, moneyBag } from './hero.ts';
import { bubble, CashMachine, Coins, DepositBox, film, LaserGate, pop, receipt } from './items.ts';
import { type Level, levelAt } from './levels.ts';
import { type Place, REACH, type Sight } from './scenery.ts';
import { deckX, deckY, FOE_SIZE, type Foe, RULES, type State, type SuperEvent } from './sim.ts';
import { createStreet } from './street.ts';
import { createVault } from './vault.ts';

const PLACES: ((level: Level) => Place)[] = [createStreet, createVault, createHeights];
/** Turned a little to the camera, whichever way it runs. */
const THREE_QUARTER = 0.38;
/** Seconds that a knocked out foe stays in the picture. */
const TUMBLE = 0.75;

/** The things in a level that the rules know about, apart from decks, coins and foes. */
class Fixtures extends Group {
  private readonly gates: LaserGate[];
  private readonly receipts: Group[];
  private readonly bubbles: Group[];
  private readonly machine = new CashMachine();
  private readonly box = new DepositBox(moneyBag());
  private readonly gone = new Map<Group, number>();
  private readonly level: Level;

  constructor(level: Level) {
    super();
    this.level = level;
    this.gates = level.lasers.map((laser) => new LaserGate(laser));
    this.receipts = level.receipts.map(([x, y]) => Object.assign(receipt(), { name: `${x} ${y}` }));
    this.bubbles = level.bubbles.map(({ power }) => bubble(power));
    this.machine.position.set(level.checkpoint[0], level.checkpoint[1], -1.35);
    this.box.position.set(level.box[0], level.box[1], -0.9);
    this.add(...this.gates, ...this.receipts, ...this.bubbles, this.machine, this.box);
  }

  private float(model: Group, x: number, y: number, taken: boolean, time: number, dt: number): boolean {
    const since = taken ? (this.gone.get(model) ?? 0) + dt : 0;
    this.gone.set(model, since);
    const size = taken ? pop(since) : 1;
    model.visible = size > 0;
    model.scale.setScalar(Math.max(0.001, size));
    model.position.set(x, y + Math.sin(time * 2.2 + x) * 0.12 + since * 3, 0);
    return model.visible;
  }

  update(state: State, { time, x, half }: Sight, tick: number, dt: number): void {
    const near = (at: number) => Math.abs(at - x) < half + 4;
    for (const [i, { x: at }] of this.level.lasers.entries()) {
      const gate = this.gates[i];
      if (!gate) continue;
      gate.visible = near(at);
      if (gate.visible) gate.update(tick, time);
    }
    for (const [i, [at, y]] of this.level.receipts.entries()) {
      const model = this.receipts[i];
      if (model && this.float(model, at, y, state.receipts[i] ?? false, time, dt)) {
        model.rotation.y = Math.sin(time * 1.6) * 0.9;
      }
    }
    for (const [i, { x: at, y }] of this.level.bubbles.entries()) {
      const model = this.bubbles[i];
      if (!model || !this.float(model, at, y, state.bubbles[i] ?? false, time, dt)) continue;
      const inner = model.children[0];
      if (inner) inner.rotation.y = Math.sin(time * 1.8) * 0.7;
    }
    this.machine.visible = near(this.level.checkpoint[0]);
    if (this.machine.visible) this.machine.update(state.checkpoint, time, dt);
    this.box.visible = near(this.level.box[0]);
    if (!this.box.visible) return;
    const { dodo } = state;
    const from = { x: dodo.x - 0.4 - this.box.position.x, y: dodo.y + 0.7 - this.box.position.y };
    this.box.update(bankedFor(state), from, time, dt);
  }
}

/** Seconds since the payments were banked, or below zero. */
function bankedFor(state: State): number {
  if (state.phase === 'bank') return (RULES.bank - state.wait) / 60;
  return state.phase === 'over' && state.won ? 9 : -1;
}

/** Height of whatever is under the dodo, for the mark that shows where it will come down. */
function groundBelow(state: State, x: number, y: number, tick: number): number {
  const level = levelAt(state.level);
  let top = -Infinity;
  const consider = (left: number, w: number, at: number) => {
    if (x > left - 0.2 && x < left + w + 0.2 && at <= y + 0.1 && at > top) top = at;
  };
  for (const { x: left, y: at, w } of level.blocks) consider(left, w, at);
  for (const [i, deck] of level.decks.entries()) {
    if ((state.crumbled[i] ?? 0) <= RULES.crumble) consider(deckX(deck, tick), deck.w, deckY(deck, tick));
  }
  return top;
}

export function createView(ctx: GameContext) {
  const { stage, fx } = ctx;
  const camera = createCamera(ctx);
  const world = group([0, 0, 0], stage.scene);
  const sets = PLACES.map((create, i) => {
    const level = levelAt(i);
    const place = create(level);
    const fixtures = new Fixtures(level);
    const root = group([0, 0, 0], world);
    root.add(place.root, fixtures);
    root.visible = false;
    return { level, place, fixtures, root, dips: level.decks.map(() => 0), shown: level.decks.map(() => 1) };
  });

  const hero = new Hero();
  hero.scale.setScalar(0.84);
  const coins = new Coins();
  const foes = new Pool<Foe, FoeModel>(
    ({ kind }) => foeModel(kind),
    ({ kind }) => kind,
  );
  /** Seconds since each foe was knocked out, and whether it was thrown or bopped flat. */
  const knocked = new Map<number, { since: number; thrown: boolean }>();
  const ward = film(0.98, '#8FD0FF', 0.13);
  const spark = new Group();
  const rings = [0, 1].map((i) =>
    part(
      torus(0.78, 0.035),
      clay(LIME, { glow: LIME, glowStrength: 1.5 }),
      { turn: [0, i * 1.6, 0], shadow: false },
      spark,
    ),
  );
  const markCloth = ownClay(INK, { opacity: 0.3, rough: 1 });
  const mark: Mesh = part(new CylinderGeometry(0.46, 0.46, 0.012, 28), markCloth, { shadow: false }, world);
  world.add(hero, coins, foes, ward, spark);

  const at = new Vector3();
  let current = -1;
  let time = 0;
  let turn = -THREE_QUARTER;
  let spin = 0;
  let dustIn = 0;
  let litX = Infinity;
  let litY = Infinity;

  function enter(index: number): void {
    current = index;
    for (const [i, { root }] of sets.entries()) root.visible = i === index;
    const place = sets[index]?.place;
    if (!place) return;
    // A new fog would make every material compile again, so the first one stays and takes on the new colours.
    const { fog } = stage.scene;
    stage.sun.target.position.set(0, 0, 0);
    stage.setLook(place.look);
    if (fog && place.look.fog) {
      stage.scene.fog = fog;
      fog.color.set(place.look.fog.color);
    }
    ctx.shell.root.dataset.tone = place.tone;
    litX = Infinity;
  }

  /** Upright phones see the lane from further away. The haze must not reach it there. */
  function haze({ distance }: Sight): void {
    const { fog } = stage.scene;
    const look = sets[current]?.place.look.fog;
    if (!look || !(fog instanceof Fog)) return;
    fog.near = look.near + distance - REACH;
    fog.far = look.far + distance - REACH;
  }

  /** The shadow map follows in steps, because shadows shimmer when it glides. */
  function light(sight: Sight): void {
    const x = Math.round(sight.x / 3) * 3;
    const y = Math.round(sight.y / 3) * 3;
    if (x === litX && y === litY) return;
    litX = x;
    litY = y;
    stage.shadowArea(at.set(x, y - 1, -2), clamp(sight.half + 5, 13, 22));
  }

  function drawDecks(state: State, tick: number, dt: number): void {
    const set = sets[state.level];
    if (!set) return;
    for (const [i, deck] of set.level.decks.entries()) {
      const model = set.place.decks[i];
      if (!model) continue;
      const crumbled = state.crumbled[i] ?? 0;
      const falling = crumbled - RULES.crumble;
      const dip = approach(set.dips[i] ?? 0, 0, 7, dt);
      set.dips[i] = dip;
      let x = deckX(deck, tick) + deck.w / 2;
      let y = deckY(deck, tick) - dip * Math.cos((0.3 - dip) * 40) * 0.6;
      let tilt = 0;
      if (falling > 0) {
        const t = falling / 60;
        y -= 21 * t * t;
        tilt = t * 0.9 * (i % 2 ? 1 : -1);
        set.shown[i] = 0;
      } else {
        set.shown[i] = approach(set.shown[i] ?? 1, 1, 9, dt);
        if (crumbled > 0) {
          x += Math.sin(time * 70) * 0.035;
          tilt = Math.sin(time * 53) * 0.02;
        }
      }
      model.visible = falling < 60;
      model.position.set(x, y, 0);
      model.rotation.z = tilt;
      const size = falling > 0 ? 1 : (set.shown[i] ?? 1);
      model.scale.set(size, size * (deck.kind === 'spring' ? 1 - dip * 0.9 : 1), size);
    }
  }

  function drawFoes(prev: State, curr: State, alpha: number, sight: Sight, dt: number): void {
    const near = curr.foes.filter(({ id, x, out }) => {
      if (!out) knocked.delete(id);
      else {
        const was = knocked.get(id) ?? { since: 0, thrown: curr.payout > 0 };
        was.since += dt;
        knocked.set(id, was);
        if (was.since > TUMBLE) return false;
      }
      return Math.abs(x - sight.x) < sight.half + 4;
    });
    foes.sync(prev.foes, near, (model, foe, before) => {
      const x = lerp(before.x, foe.x, alpha);
      const y = lerp(before.y, foe.y, alpha);
      const alarm = foe.mode === 'aim' ? clamp(foe.steps / 30, 0, 1) : foe.mode === 'dive' ? 0.6 : 0;
      model.animate(time + foe.phase * 9, alarm);
      const blow = knocked.get(foe.id);
      const facing = foe.facing > 0 ? -0.3 : 0.3 - Math.PI;
      model.rotation.y = foe.kind === 'parcel' ? 0 : approach(model.rotation.y, facing, 9, dt);
      if (!blow) {
        model.position.set(x, y, 0);
        model.scale.set(1, 1, 1);
        model.rotation.z = foe.mode === 'dive' ? Math.cos((foe.steps / 78) * Math.PI) * -0.7 : 0;
        return;
      }
      const { since, thrown } = blow;
      if (thrown) {
        model.position.set(x + since * 13, y + since * 9 - 16 * since * since, since * 3);
        model.rotation.z = -since * 15;
        return;
      }
      const flat = 1 - easeOutBack(clamp(since / 0.12, 0, 1)) * 0.68;
      const sink = Math.max(0, since - 0.16);
      model.scale.set(1 + (1 - flat) * 0.45, flat, 1 + (1 - flat) * 0.45);
      model.position.set(x, y - 22 * sink * sink, sink * 5);
      model.rotation.z = sink * 1.8;
    });
  }

  function drawHero(prev: State, curr: State, alpha: number, tick: number, dt: number): void {
    const { dodo: d, phase } = curr;
    const x = lerp(prev.dodo.x, d.x, alpha);
    const y = lerp(prev.dodo.y, d.y, alpha);
    const { dodo } = hero;
    const speed = Math.abs(d.vx);
    if (phase === 'hurt' || (phase === 'over' && !curr.won)) dodo.pose = 'hit';
    else if (phase !== 'run') dodo.pose = d.grounded && speed < 1 ? 'cheer' : 'run';
    else if (!d.grounded) dodo.pose = 'fly';
    else dodo.pose = speed > 0.6 ? 'run' : 'idle';
    dodo.pace = dodo.pose === 'run' ? 1.1 + speed * 0.3 : d.gliding ? 0.7 : dodo.pose === 'fly' ? 2.6 : 2.2;

    const side =
      phase === 'bank' || (phase === 'over' && curr.won)
        ? -0.9
        : d.facing > 0
          ? -THREE_QUARTER
          : THREE_QUARTER - Math.PI;
    turn = approach(turn, side, 13, dt);
    // Head over heels after a hit.
    spin = dodo.pose === 'hit' ? spin + dt * 9 * d.facing : 0;
    hero.rotation.set(0, turn, 0);
    if (spin !== 0) hero.rotation.z = Math.min(Math.abs(spin), TAU * 0.6);
    const lean = d.gliding ? -0.2 : clamp(d.vy * 0.018, -0.3, 0.22);
    dodo.rotation.z = approach(dodo.rotation.z, d.grounded ? 0 : lean, 10, dt);
    hero.position.set(x, y, 0);
    hero.update(ctx.phase === 'paused' ? 0 : dt, { vx: d.vx, vy: d.vy, gliding: d.gliding });
    hero.bag.visible = bankedFor(curr) < 0.3;
    // Slow enough to be no strobe for those who asked for less motion.
    const beat = reducedMotion() ? 24 : 7;
    hero.visible = curr.safe === 0 || phase !== 'run' || curr.tick % (beat * 2) < beat || curr.safe < 4;

    ward.visible = curr.shield;
    ward.position.set(x, y + 0.66, 0);
    ward.scale.setScalar(1 + Math.sin(time * 4) * 0.025);
    ward.rotation.z = time * 0.4;
    const ending = curr.payout < 70 && curr.payout % 16 < 8;
    spark.visible = curr.payout > 0 && !ending;
    spark.position.set(x, y + 0.62, 0);
    for (const [i, ring] of rings.entries()) ring.rotation.set(time * (5 - i), time * (3 + i * 2), 0);

    const ground = groundBelow(curr, x, y, tick);
    const height = y - ground;
    mark.visible = height > 0.15 && height < 14 && phase === 'run';
    mark.position.set(x, ground + 0.02, 0);
    mark.scale.setScalar(clamp(1.15 - height * 0.07, 0.45, 1));
    markCloth.opacity = 0.34 * smoothstep(0.15, 0.9, height);
  }

  function trail(state: State, dt: number): void {
    const { dodo: d } = state;
    dustIn -= dt;
    if (dustIn > 0 || state.phase !== 'run' || ctx.phase === 'paused') return;
    if (state.payout > 0) {
      dustIn = 0.03;
      fx.burst(at.set(d.x - d.facing * 0.4, d.y + 0.6, 0), {
        count: 2,
        color: [LIME, '#FFFFFF'],
        speed: 0.8,
        life: 0.45,
        size: 0.15,
        spread: 0.35,
        glow: 1.2,
      });
      return;
    }
    if (!d.grounded || Math.abs(d.vx) < 4) return;
    dustIn = 0.11;
    fx.burst(at.set(d.x - d.facing * 0.2, d.y + 0.08, 0.1), {
      count: 1,
      color: '#FFF6E4',
      speed: 0.6,
      life: 0.45,
      size: 0.16,
      toward: [-d.facing * 1.4, 0.8, 0],
      drag: 2.4,
    });
  }

  return {
    /** A new state: cut to it. */
    layout(state: State): void {
      if (state.level !== current) enter(state.level);
      camera.cut(state);
    },

    render(prev: State, curr: State, alpha: number, dt: number): void {
      time += dt;
      if (curr.level !== current) {
        enter(curr.level);
        camera.cut(curr);
      }
      const tick = curr.tick - 1 + alpha;
      camera.follow(curr, dt);
      const sight = camera.sight(time);
      light(sight);
      haze(sight);
      const set = sets[curr.level];
      if (!set) return;
      set.place.update(sight, tick, dt);
      set.fixtures.update(curr, sight, tick, dt);
      coins.show(set.level.coins, curr.taken, sight, dt);
      drawDecks(curr, tick, dt);
      drawFoes(prev, curr, alpha, sight, dt);
      drawHero(prev, curr, alpha, tick, dt);
      trail(curr, dt);
    },

    /** The parts of an event that move something in the picture. */
    react(event: SuperEvent, state: State): void {
      const { dodo } = hero;
      const set = sets[state.level];
      switch (event.type) {
        case 'jump':
          dodo.bounce(-0.8);
          break;
        case 'land':
          dodo.bounce(clamp(event.speed / 14, 0.25, 1));
          if (set && state.dodo.deck >= 0) set.dips[state.dodo.deck] = clamp(event.speed / 60, 0.05, 0.25);
          break;
        case 'spring': {
          dodo.bounce(-1.2);
          const deck = set?.level.decks.findIndex(
            ({ kind, x, y, w }) =>
              kind === 'spring' && y === event.y && event.x > x - 1 && event.x < x + w + 1,
          );
          if (set && deck !== undefined && deck >= 0) set.dips[deck] = 0.5;
          break;
        }
        case 'respawn':
          camera.cut(state);
          break;
      }
    },

    /** World position of the middle of the dodo. */
    dodoAt: (state: State) => at.set(state.dodo.x, state.dodo.y + 0.6, 0).clone(),
    /** World position above a foe. */
    above: (kind: Foe['kind'], x: number, y: number) => at.set(x, y + FOE_SIZE[kind].h + 0.4, 0).clone(),
  };
}
