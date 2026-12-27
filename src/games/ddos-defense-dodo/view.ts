import { Box3, Color, Fog, Group, Vector3 } from 'three/webgpu';
import { clay, INK, LIME } from '../../engine/materials.ts';
import { approach, clamp, damp, easeOutCubic, lerp, TAU } from '../../engine/math.ts';
import { cone, group, part, roundedBox, torus } from '../../engine/models/shapes.ts';
import { reducedMotion } from '../../engine/motion.ts';
import { Pool } from '../../engine/pool.ts';
import { pickTarget, pointerOnPlane, type Target, toScreen } from '../../engine/project.ts';
import type { GameContext } from '../../engine/runtime.ts';
import { BOT_COLORS, BotModel, botMiddle, botRadius, drawnDistance } from './bots.ts';
import { Core } from './core.ts';
import { Defenses } from './defenses.ts';
import { bolt, Effects } from './effects.ts';
import { buildGround, type Ground, groundFor, rimMaterial } from './plate.ts';
import {
  type Bot,
  type BotKind,
  type DefenseEvent,
  damageStage,
  honeypotOf,
  type Shot,
  type State,
  UNIT,
} from './sim.ts';
import { World } from './world.ts';

const UP = new Vector3(0, 1, 0);
const TAP_SLACK = 18;
const ENTER_SECONDS = 0.6;
const SPLIT_SECONDS = 0.5;
const DANGER = '#FF4757';
/** Height of the HUD with the combo badge showing. Always kept free, so the badge never moves the camera. */
const HUD_ROOM = 152;
/** A phone held sideways, where style.css puts the whole HUD in one row. */
const sideways = matchMedia('(max-height: 560px) and (orientation: landscape)');

/** Four corner brackets around a target, dark with a lime inlay so they read on the pale plate. */
function brackets(): Group {
  const g = new Group();
  const ink = clay(INK, { rough: 0.6 });
  const lime = clay(LIME, { glow: LIME, glowStrength: 0.5 });
  for (let i = 0; i < 4; i++) {
    const corner = group([0, 0, 0], g);
    corner.rotation.y = (i / 4) * TAU;
    for (const [w, d, x, z] of [
      [0.5, 0.16, 0.75, 0.92],
      [0.16, 0.5, 0.92, 0.75],
    ] as const) {
      part(roundedBox(w, 0.06, d, 0.02, 1), ink, { at: [x, 0, z], shadow: false }, corner);
      part(roundedBox(w - 0.1, 0.07, d - 0.1, 0.01, 1), lime, { at: [x, 0.01, z], shadow: false }, corner);
    }
  }
  return g;
}

/** Aiming ring that lies on the plate under the mouse. */
function aimRing(): Group {
  const g = new Group();
  const ink = clay(INK, { rough: 0.6 });
  const lime = clay(LIME, { glow: LIME, glowStrength: 0.5 });
  const flat = Math.PI / 2;
  part(torus(0.56, 0.075), ink, { turn: [flat, 0, 0], shadow: false }, g);
  part(torus(0.56, 0.04), lime, { at: [0, 0.05, 0], turn: [flat, 0, 0], shadow: false }, g);
  for (let i = 0; i < 4; i++) {
    const tick = group([0, 0, 0], g);
    tick.rotation.y = (i / 4) * TAU;
    part(roundedBox(0.11, 0.08, 0.32, 0.03, 1), ink, { at: [0, 0, 0.66], shadow: false }, tick);
  }
  part(roundedBox(0.13, 0.08, 0.13, 0.05, 2), ink, { shadow: false }, g);
  return g;
}

export function createView(ctx: GameContext) {
  const { stage, fx } = ctx;
  const { scene } = stage;
  const world = new World();
  const core = new Core();
  const defenses = new Defenses();
  const effects = new Effects(stage);
  const bots = new Pool<Bot, BotModel>(
    (bot) => new BotModel(bot.kind),
    (bot) => bot.kind,
  );
  const shots = new Pool<Shot, Group>(bolt);
  const cursor = aimRing();
  const marker = brackets();
  const arrow = group();
  part(cone(0.52, 0.78, 4), clay(INK, { rough: 0.6 }), { turn: [Math.PI, 0, 0], shadow: false }, arrow);
  part(
    cone(0.36, 0.56, 4),
    clay(LIME, { glow: LIME, glowStrength: 0.6 }),
    {
      at: [0, 0.14, 0.14],
      turn: [Math.PI, 0, 0],
      shadow: false,
    },
    arrow,
  );
  cursor.visible = marker.visible = arrow.visible = false;
  scene.add(world, core, defenses, effects, bots, shots, cursor, marker, arrow);

  const haze = scene.fog instanceof Fog ? { fog: scene.fog, near: scene.fog.near, far: scene.fog.far } : null;
  const rim = rimMaterial();
  const lime = new Color(LIME);
  const danger = new Color(DANGER);
  let ground: Ground = groundFor({ w: 1, h: 1 });
  let floor: Group | null = null;
  let shape = '';

  /** When each bot was first drawn, and where it came from if a boss split. */
  const born = new Map<number, { at: number; from: Vector3 | null; drawn: boolean }>();
  const box = new Box3();
  const at = new Vector3();
  const spot = new Vector3();
  let time = 0;
  let smokeIn = 0;
  let alarm = 0;
  let press = 0;
  /** Mouse position while a mouse is aiming. */
  let aim: { x: number; y: number } | null = null;
  let marked: number | null = null;
  let headroom = HUD_ROOM;

  /** The spot a bot stands on as drawn right now. */
  const spotOf = (bot: Bot, out = at) => {
    const model = bots.get(bot.id);
    if (model) return out.copy(model.position);
    return out.set(bot.x / UNIT, ground.height(bot.x / UNIT, bot.y / UNIT), bot.y / UNIT);
  };

  /** Middle of a bot as drawn right now. */
  const middleOf = (bot: Bot, out = at) => {
    spotOf(bot, out).y += botMiddle(bot.kind);
    return out;
  };

  /** How many times further from the core a bot at this distance is drawn. */
  const stretch = (kind: BotKind, distance: number) =>
    drawnDistance(kind, distance, core.front) / Math.max(distance, 0.01);

  const target = (bot: Bot, radius: number): Target<number> => ({
    id: bot.id,
    position: middleOf(bot, spot),
    radius,
  });

  function* middles(bots: Bot[]): Generator<Target<number>> {
    for (const bot of bots) yield target(bot, 0);
  }

  /** Of the bots a tap can reach, the one whose middle is nearest, so a big bot never hides a small one. */
  function botAt(state: State, x: number, y: number): number | null {
    const near = state.bots.filter(
      (bot) => pickTarget(stage, x, y, [target(bot, botRadius(bot.kind))], TAP_SLACK) !== null,
    );
    return pickTarget(stage, x, y, middles(near), Infinity);
  }

  function furnish(state: State): void {
    const key = `${state.field.w}x${state.field.h}`;
    if (key === shape) return;
    shape = key;
    ground = groundFor(state.field);
    floor?.removeFromParent();
    floor = buildGround(ground, rim);
    scene.add(floor);
    world.build(ground);
    defenses.build(ground);
  }

  function placeBot(model: BotModel, bot: Bot, before: Bot, alpha: number, dt: number): void {
    let x = lerp(before.x, bot.x, alpha) / UNIT;
    let z = lerp(before.y, bot.y, alpha) / UNIT;
    const further = stretch(bot.kind, Math.hypot(x, z));
    x *= further;
    z *= further;
    const birth = born.get(bot.id) ?? { at: time, from: null, drawn: false };
    const fresh = !birth.drawn;
    birth.drawn = true;
    born.set(bot.id, birth);
    const dx = bot.x - before.x;
    const dz = bot.y - before.y;
    const heading =
      Math.hypot(dx, dz) > 1e-4 ? Math.atan2(dx, dz) : fresh ? Math.atan2(-x, -z) : model.rotation.y;
    if (fresh) {
      model.reset();
      model.rotation.y = heading;
    }
    const turn = Math.atan2(Math.sin(heading - model.rotation.y), Math.cos(heading - model.rotation.y));
    model.rotation.y += turn * damp(10, dt);

    const travel = fresh ? 0 : Math.hypot(dx, dz) / UNIT;
    const stepped = travel * 60 * dt;
    let y = ground.height(x, z);
    let grow = 1;
    let px = x;
    let pz = z;
    const age = time - birth.at;
    if (birth.from && age < SPLIT_SECONDS) {
      // Flung out of the boss.
      const t = easeOutCubic(age / SPLIT_SECONDS);
      px = lerp(birth.from.x, x, t);
      pz = lerp(birth.from.z, z, t);
      y += Math.sin((age / SPLIT_SECONDS) * Math.PI) * 2.6 + (1 - t) * 0.8;
      grow = 0.5 + t * 0.5;
    } else if (!birth.from && age < ENTER_SECONDS && !reducedMotion()) {
      // Climbs over the edge of the roof.
      const t = age / ENTER_SECONDS;
      const out = (1 - t) * 1.3;
      if (Math.abs(x) * ground.roof.z > Math.abs(z) * ground.roof.x) px += Math.sign(x) * out;
      else pz += Math.sign(z) * out;
      y += Math.sin(t * Math.PI) * 0.7 - (1 - t) * 1.7;
      grow = 0.7 + t * 0.3;
    }
    model.position.set(px, y, pz);
    model.update(bot.hp, stepped, dt, grow);
  }

  function drawPointers(state: State, dt: number): void {
    const playing = ctx.phase === 'playing' && state.phase === 'wave';
    press = Math.max(0, press - dt * 6);
    const over = playing && aim ? botAt(state, aim.x, aim.y) : null;
    const target = playing ? state.bots.find((bot) => bot.id === (aim ? over : marked)) : undefined;

    const ringAt = playing && aim ? pointerOnPlane(stage, aim.x, aim.y, UP) : null;
    cursor.visible = ringAt !== null;
    if (ringAt) {
      const model = target && bots.get(target.id);
      const size = target ? 0.75 + botRadius(target.kind) * 1.15 : 0.8;
      // Pulls onto a bot that a click would pop.
      if (model) spot.copy(model.position);
      else spot.set(ringAt.x, ground.height(ringAt.x, ringAt.z), ringAt.z);
      const pull = model ? damp(26, dt) : 1;
      cursor.position.x = lerp(cursor.position.x, spot.x, pull);
      cursor.position.z = lerp(cursor.position.z, spot.z, pull);
      cursor.position.y = spot.y + 0.09;
      const scale = approach(cursor.scale.x, size * (1 - press * 0.3), 20, dt);
      cursor.scale.set(scale, 1, scale);
      if (!reducedMotion()) cursor.rotation.y += dt * (target ? 2.6 : 0.6);
    }
    stage.renderer.domElement.style.cursor = playing && aim ? 'none' : '';

    const locked = playing && !aim && target !== undefined;
    if (locked) {
      const model = bots.get(target.id);
      if (model) {
        const jump = marker.visible ? damp(24, dt) : 1;
        spot.copy(model.position).setY(model.position.y + 0.08);
        marker.position.lerp(spot, jump);
        const size = (0.55 + botRadius(target.kind) * 1.35) * (1 - press * 0.25);
        marker.scale.setScalar(marker.visible ? approach(marker.scale.x, size, 18, dt) : size);
        const bob = reducedMotion() ? 0 : Math.abs(Math.sin(time * 5)) * 0.18;
        arrow.position.set(
          marker.position.x,
          spot.y + botMiddle(target.kind) * 2 + 0.9 + bob,
          marker.position.z,
        );
      }
    }
    marker.visible = arrow.visible = locked;
  }

  function smoulder(state: State, dt: number): void {
    const hurt = damageStage(state.health);
    smokeIn -= dt;
    if (hurt < 2 || smokeIn > 0) return;
    smokeIn = hurt === 3 ? 0.09 : 0.24;
    at.set((Math.random() - 0.5) * 1.3, 1.7, -0.4);
    fx.burst(at, {
      count: 1,
      color: hurt === 3 ? '#4B5361' : '#8C97A8',
      speed: 0.4,
      life: 1.5,
      size: hurt === 3 ? 0.42 : 0.3,
      gravity: -1.6,
      drag: 0.6,
      toward: [0.5, 1, -0.2],
    });
    if (Math.random() < 0.35) {
      fx.burst(at.setY(1.2), {
        count: 3,
        color: '#FFB43C',
        speed: 3,
        life: 0.35,
        size: 0.07,
        gravity: 8,
        glow: 2,
      });
    }
  }

  function burstOf(bot: Bot, strength: number): void {
    const color = BOT_COLORS[bot.kind];
    const big = botRadius(bot.kind);
    middleOf(bot);
    fx.burst(at, {
      count: Math.round(12 * strength),
      color: [color, color, '#262A36'],
      speed: 4 + big * 3.4,
      life: 0.65,
      size: 0.14 + big * 0.24,
      gravity: 13,
      drag: 1.3,
      toward: [0, 3, 0],
      spread: big * 0.4,
    });
    fx.burst(at, {
      count: Math.round(5 * strength),
      color: '#FFFFFF',
      speed: 7,
      life: 0.28,
      size: 0.09,
      glow: 1.2,
    });
  }

  return {
    botAt,
    middleOf: (bot: Bot) => middleOf(bot).clone(),
    targets: (state: State) => state.bots.map((bot) => ({ id: bot.id, ...toScreen(stage, middleOf(bot)) })),
    /** Where words about the core appear. */
    overCore: (up = 0) => at.set(0, 3.1 + up, 0),
    setAim(point: { x: number; y: number } | null) {
      aim = point;
    },
    /** Marks a bot for the keyboard player. Hides the mouse ring until the mouse moves again. */
    setMarked(id: number | null) {
      marked = id;
      if (id !== null) aim = null;
    },
    /** The player tried to pop something at a client-pixel position. */
    pressAt(x: number, y: number) {
      press = 1;
      const point = pointerOnPlane(stage, x, y, UP);
      if (!point) return;
      point.y = ground.height(point.x, point.z);
      effects.ring(point, INK, 0.8);
    },
    pressMarked() {
      press = 1;
    },
    flyCoin: effects.coin.bind(effects),

    /** Clears the plate for a new run. */
    begin(state: State) {
      furnish(state);
      born.clear();
      effects.clearAll();
      core.reset();
      defenses.reset();
      marked = null;
      alarm = 0;
    },

    layout(state: State) {
      furnish(state);
      const w = state.field.w / UNIT / 2;
      const h = state.field.h / UNIT / 2;
      const wide = w >= h;
      const down = wide ? new Vector3(0, 0.79, 0.62) : new Vector3(0, 0.86, 0.5);
      headroom = Math.max(headroom, stage.insets.top);
      const room = { top: sideways.matches ? 0 : headroom - stage.insets.top };
      if (ctx.phase === 'menu') {
        box.min.set(-3.4, 0, -2.2);
        box.max.set(3.4, 3, 2.2);
        stage.fit(box, new Vector3(-0.5, 0.42, 1));
      } else if (state.phase === 'shop') {
        const pot = honeypotOf({ field: state.field, levels: { ...state.levels, honeypot: 1 } });
        box.min.set(-3, 0, -4.5);
        box.max.set(Math.min(w, (pot?.x ?? 0) / UNIT + 1.8), 1.6, 5);
        stage.fit(box, down, { ...room, left: stage.slide.x, right: stage.slide.x });
      } else {
        box.min.set(-w, -0.9, -h);
        box.max.set(w, 0.5, h);
        stage.fit(box, down, room);
      }
      stage.shadowArea(new Vector3(0, 0, 0), Math.hypot(w, h) + 2);
    },

    /** Shows what a rule event did. Sounds and words are up to the caller. */
    react(event: DefenseEvent, live: boolean) {
      switch (event.type) {
        case 'hurt': {
          const { bot, by } = event;
          bots.get(bot.id)?.hurt();
          burstOf(bot, bot.kind === 'boss' ? 0.5 : 0.8);
          effects.ring(spotOf(bot), BOT_COLORS[bot.kind], botRadius(bot.kind) * 1.7);
          if (by === 'player') core.lookAtSpot(at.x, at.z);
          break;
        }
        case 'pop': {
          const { bot, by } = event;
          const model = bots.get(bot.id);
          if (model) effects.squash(bot.kind, model.position, model.rotation.y);
          burstOf(bot, bot.kind === 'boss' ? 5 : bot.kind === 'tank' ? 2 : 1);
          effects.ring(spotOf(bot), BOT_COLORS[bot.kind], 0.9 + botRadius(bot.kind) * 2.4);
          if (by === 'player') core.lookAtSpot(at.x, at.z);
          if (bot.kind === 'boss') {
            effects.ring(at, LIME, 6);
            fx.confetti(at.setY(1.6), 50, 5);
          }
          if (by === 'honeypot') defenses.swallow();
          born.delete(bot.id);
          break;
        }
        case 'split': {
          const from = spotOf(event.bot, new Vector3()).setY(0);
          for (const id of event.children) born.set(id, { at: time, from, drawn: false });
          break;
        }
        case 'fire':
          core.fire(event.target.x / UNIT, event.target.y / UNIT);
          fx.burst(core.muzzle(at), { count: 4, color: LIME, speed: 2, life: 0.2, size: 0.09, glow: 1.5 });
          break;
        case 'absorb': {
          const angle = core.absorb(event.bot.x, event.bot.y);
          born.delete(event.bot.id);
          at.set(Math.sin(angle) * 1.65, 0.4, Math.cos(angle) * 1.65);
          fx.burst(at, {
            count: 26,
            color: ['#8CCBFF', '#FFFFFF', '#4DA3FF'],
            speed: 5,
            life: 0.7,
            size: 0.2,
            gravity: 12,
            toward: [Math.sin(angle) * 2.5, 3, Math.cos(angle) * 2.5],
            spread: 0.4,
            glow: 0.25,
          });
          effects.ring(at.setY(0), '#4DA3FF', 2.6);
          break;
        }
        case 'breach': {
          const x = event.bot.x / UNIT;
          const z = event.bot.y / UNIT;
          core.hit(x, z);
          born.delete(event.bot.id);
          alarm = 1;
          fx.burst(at.set(x, 0.7, z), {
            count: 22,
            color: [DANGER, BOT_COLORS[event.bot.kind], '#2A3653'],
            speed: 6,
            life: 0.7,
            size: 0.22,
            gravity: 12,
            toward: [x, 3, z],
          });
          effects.ring(at.setY(0), DANGER, 3.4);
          if (live) fx.shake(clamp((6 + event.damage * 0.4) / 18, 0.4, 0.95), 0.5);
          break;
        }
        case 'combo':
          core.cheer(0.7);
          effects.ring(at.set(0, 0, 0), LIME, 3);
          break;
        case 'clear':
          core.cheer(1.6);
          fx.confetti(at.set(0, 2.4, 0), 40, 5);
          break;
        case 'bought':
          core.cheer(1);
          fx.confetti(at.set(0, 2.2, 0), 24, 4);
          effects.ring(at.set(0, 0, 0), LIME, 4);
          break;
        case 'down':
          fx.burst(at.set(0, 1.1, 0), {
            count: 70,
            color: [DANGER, '#2A3653', '#FFB43C', '#F6F9FC'],
            speed: 10,
            life: 1.2,
            size: 0.3,
            gravity: 13,
            toward: [0, 4, 0],
            glow: 0.2,
          });
          effects.ring(at.setY(0), DANGER, 8);
          if (live) fx.shake(1, 0.7);
          break;
      }
    },

    render(prev: State, curr: State, alpha: number, dt: number) {
      const moving = ctx.phase === 'paused' ? 0 : dt;
      time += moving;
      world.update(moving);
      core.update(curr, moving);
      defenses.update(curr, moving);
      effects.update(moving);
      bots.sync(prev.bots, curr.bots, (model, bot, before) => placeBot(model, bot, before, alpha, moving));
      shots.sync(prev.shots, curr.shots, (object, shot, before) => {
        const x = lerp(before.x, shot.x, alpha) / UNIT;
        const z = lerp(before.y, shot.y, alpha) / UNIT;
        const target = curr.bots.find((bot) => bot.id === shot.target);
        const done = Math.hypot(x, z);
        const left = target ? Math.hypot(target.x / UNIT - x, target.y / UNIT - z) : 0;
        const further = target ? stretch(target.kind, Math.hypot(target.x, target.y) / UNIT) : 1;
        object.position.set(x * further, lerp(2.1, 0.5, done / Math.max(0.01, done + left)), z * further);
        object.rotation.y = target ? Math.atan2(target.x - shot.x, target.y - shot.y) : 0;
      });
      if (haze) {
        // Turning the screen mid-run moves the camera far back. The haze has to stay behind the plate.
        const back = Math.max(0, stage.camera.position.length() + 4 - haze.near);
        haze.fog.near = haze.near + back;
        haze.fog.far = haze.far + back;
      }
      drawPointers(curr, moving);
      if (moving > 0) smoulder(curr, moving);

      alarm = Math.max(0, alarm - moving * 1.6);
      const low = curr.health <= 30;
      rim.color.lerpColors(lime, danger, low ? 1 : alarm);
      rim.emissive.copy(rim.color);
      rim.emissiveIntensity = low && !reducedMotion() ? 0.6 + Math.sin(time * 6) * 0.4 : 0.35;
    },
  };
}
