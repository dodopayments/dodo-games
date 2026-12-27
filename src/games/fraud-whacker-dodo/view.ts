import { Box3, Color, PointLight, Vector3 } from 'three/webgpu';
import { approach, clamp, lerp, TAU } from '../../engine/math.ts';
import { Dodo } from '../../engine/models/dodo.ts';
import { reducedMotion } from '../../engine/motion.ts';
import { Pool } from '../../engine/pool.ts';
import { pickTarget, pointerOnPlane, type Target as Spot, toScreen } from '../../engine/project.ts';
import type { GameContext } from '../../engine/runtime.ts';
import { createArcade } from './arcade.ts';
import { createCabinet, DECK, HOLE_RADIUS, holeAt, PITCH, SHELF, TILT } from './cabinet.ts';
import { Mallet } from './mallet.ts';
import { HOLES, RULES, type State, type Target, type WhackEvent } from './sim.ts';
import { TargetModel } from './targets.ts';

const DECK_NORMAL = new Vector3(0, Math.cos(TILT), Math.sin(TILT));
/** Extra pixels around a hole that still count as hitting it. */
const TOLERANCE = 18;
/** Middle of the mallet's head when it lands on a target, and on an empty hole. */
const ON_TARGET = 0.9;
const ON_HOLE = 0.34;

const LIGHT = {
  sun: [new Color('#FFE2BC'), new Color('#FFB98E')],
  sky: [new Color('#D8B4C8'), new Color('#FF6A7E')],
  strip: [new Color('#FFB45A'), new Color('#FF3D6E')],
  alarm: new Color('#FF2222'),
} as const;

export function createView(ctx: GameContext) {
  const { stage, fx, shell } = ctx;
  const { scene } = stage;
  const arcade = createArcade(stage);
  // Hole numbers only mean something to people with a keyboard.
  const cabinet = createCabinet(matchMedia('(pointer: fine)').matches);
  const { deck, rims, pads, strip, sign } = cabinet;
  scene.add(cabinet.root);

  const targets = new Pool<Target, TargetModel>(
    (target) => new TargetModel(target.kind),
    (target) => target.kind,
  );
  const mallet = new Mallet();
  deck.add(targets, mallet);

  const keeper = new Dodo();
  keeper.position.set(2.2, SHELF.y, SHELF.z + 0.12);
  keeper.rotation.y = -TAU / 4 - 0.35;
  keeper.scale.setScalar(0.8);
  scene.add(keeper);
  const mood = { good: 0, bad: 0 };

  const signLight = new PointLight('#FFC27A', 6, 7, 1.8);
  signLight.position.set(-0.6, 2, -1.6);
  scene.add(signLight);

  const box = new Box3();
  const at = new Vector3();
  const skyColor = new Color();
  /** Where the mallet waits when no mouse is pointing at the deck. */
  const parked = new Vector3();
  /** Seconds since the mallet last landed on each hole's rim. */
  const pressed = Array.from({ length: HOLES }, () => 9);
  let aim: { x: number; y: number } | null = null;
  let time = 0;
  let heat = 0;
  let thump = 9;
  let sparkIn = 0;
  let glitterIn = 0;

  const spot = (hole: number, height: number, out = new Vector3()) =>
    deck.localToWorld(holeAt(hole, height, out));

  /** The top of a raised target, which leans back over the hole behind it. */
  const crown = (hole: number) => {
    const top = holeAt(hole, 0.84, new Vector3());
    top.z -= 0.35;
    return deck.localToWorld(top);
  };

  /** The hole under a pointer. Raised targets can be hit on the head as well as on their hole. */
  function holeUnder(x: number, y: number, state: State): number {
    const spots: Spot<number>[] = [];
    for (let hole = 0; hole < HOLES; hole++) {
      spots.push({ id: hole, position: spot(hole, 0), radius: HOLE_RADIUS + 0.1 });
    }
    for (const target of state.targets) {
      if (target.pose !== 'up') continue;
      spots.push({ id: target.hole, position: spot(target.hole, 0.6), radius: 0.5 });
      // Payments to be spared count on the card alone, so their tick never blocks a whack at what is behind it.
      if (target.kind !== 'legit')
        spots.push({ id: target.hole, position: crown(target.hole), radius: 0.45 });
    }
    return pickTarget(stage, x, y, spots, TOLERANCE) ?? -1;
  }

  function deckPoint(x: number, y: number): Vector3 | null {
    const point = pointerOnPlane(stage, x, y, DECK_NORMAL);
    return point && deck.worldToLocal(point);
  }

  function land(hole: number): void {
    pressed[hole] = 0;
    thump = 0;
  }

  function lights(state: State): void {
    stage.sun.color.lerpColors(LIGHT.sun[0], LIGHT.sun[1], heat);
    stage.setAmbient(skyColor.lerpColors(LIGHT.sky[0], LIGHT.sky[1], heat), 0.8 + heat * 0.35);
    signLight.intensity = 6 + heat * 14;
    const lastLife = state.lives === 1 && state.phase === 'play';
    strip.emissive.lerpColors(LIGHT.strip[0], LIGHT.strip[1], heat);
    if (lastLife) strip.emissive.copy(LIGHT.alarm);
    signLight.color.copy(strip.emissive);
    const beat = reducedMotion() ? 0 : Math.sin(time * (lastLife ? 5 : 8)) * (lastLife ? 0.8 : heat * 0.6);
    strip.emissiveIntensity = 1.2 + heat * 0.8 + beat;
  }

  function moveMallet(hovered: number, dt: number): void {
    const point = aim && deckPoint(aim.x, aim.y);
    if (point && hovered >= 0) {
      // Waits over the gap right of the hole it would hit and barely follows the pointer, because anywhere
      // else the head hides what pops up next door.
      holeAt(hovered, 0, at);
      at.set(lerp(at.x, point.x, 0.12) + PITCH.x / 2, 1.25, lerp(at.z, point.z, 0.12) + 0.35);
    } else if (point) {
      at.set(clamp(point.x, -3.2, 3.2) + 0.75, 1.25, clamp(point.z, -3, 3) + 0.35);
    } else {
      at.copy(parked);
    }
    mallet.hover(at);
    mallet.update(dt);
    const overDeck = point !== null && (hovered >= 0 || Math.abs(point.x) < DECK.w / 2);
    shell.root.style.cursor = overDeck && ctx.phase === 'playing' ? 'none' : '';
  }

  /** Sparks from burning fuses and glitter off the golden ones. */
  function shed(state: State, dt: number): void {
    sparkIn -= dt;
    glitterIn -= dt;
    const spark = sparkIn <= 0;
    const glitter = glitterIn <= 0;
    if (spark) sparkIn = 0.06;
    if (glitter) glitterIn = 0.17;
    for (const target of state.targets) {
      if (target.pose !== 'up') continue;
      if (spark && target.kind === 'decoy') {
        const bomb = targets.get(target.id)?.bomb;
        if (bomb) {
          fx.burst(bomb.sparkAt(at), {
            count: 2,
            color: ['#FFD27A', '#FF7A1F'],
            speed: 1.6,
            life: 0.35,
            size: 0.07,
            gravity: 5,
            glow: 2,
          });
        }
      }
      if (glitter && target.kind === 'golden') {
        fx.burst(spot(target.hole, 0.7, at), {
          count: 3,
          color: ['#FFD23F', '#FFF6D0'],
          speed: 1.1,
          life: 0.5,
          size: 0.08,
          spread: 0.45,
          glow: 1.4,
        });
      }
    }
  }

  return {
    holeUnder,
    spot,

    /** `badgeRoom` keeps the camera still while the combo tag comes and goes above the board. */
    layout(badgeRoom: number) {
      const { width, height } = stage.viewport;
      const portrait = height > width;
      const side = DECK.w / 2;
      const front = -Math.sin(TILT) * (DECK.d / 2);
      if (ctx.phase === 'menu') {
        box.min.set(-side - 0.4, front - 1.6, SHELF.z);
        box.max.set(side + 0.4, 2, 2.8);
        stage.fit(box, new Vector3(0.62, 0.62, 1));
      } else if (portrait) {
        box.min.set(-side, front, -DECK.d / 2);
        box.max.set(side, 0.3, DECK.d / 2);
        stage.fit(box, new Vector3(0, 1.15, 1), { top: badgeRoom + width * 0.2, left: -8, right: -8 });
      } else {
        box.min.set(-side - 0.3, front - 0.2, SHELF.z);
        box.max.set(side + 0.3, 2, 2.7);
        stage.fit(box, new Vector3(0, 0.76, 1), { top: badgeRoom });
      }
      if (ctx.phase === 'menu') parked.set(2, 1.7, 0.9);
      else if (portrait) parked.set(1.7, 0.7, 3.9);
      else parked.set(4.2, 0.7, 1.5);
      stage.shadowArea(new Vector3(0, 0, 0), 5.2);
      arcade.layout();
    },

    render(prev: State, curr: State, alpha: number, dt: number) {
      const paused = ctx.phase === 'paused';
      if (!paused) time += dt;
      heat = approach(heat, curr.frenzy > 0 ? 1 : 0, 7, dt);
      thump += dt;
      const hovered = aim && ctx.phase === 'playing' ? holeUnder(aim.x, aim.y, curr) : -1;

      targets.sync(prev.targets, curr.targets, (model, target, before) => {
        holeAt(target.hole, 0, model.position);
        const age = before.pose === target.pose ? lerp(before.age, target.age, alpha) : target.age;
        model.pose(target, age, time);
      });
      if (!paused) shed(curr, dt);

      rims.forEach((rim, hole) => {
        const since = (pressed[hole] ?? 9) + dt;
        pressed[hole] = since;
        const bomb = curr.targets.some((t) => t.hole === hole && t.kind === 'decoy' && t.pose === 'up');
        rim.material = bomb ? pads.danger : hole === hovered ? pads.aim : pads.plain;
        rim.scale.z = 1 - Math.exp(-Math.max(0, since - 0.04) * 13) * (since < 0.04 ? 0 : 0.5);
      });
      const dip = reducedMotion() ? 0 : Math.exp(-thump * 13) * Math.sin(thump * 46) * 0.06;
      deck.position.y = -dip;

      sign.setMood(curr.frenzy > 0 ? 'frenzy' : 'normal');
      sign.setBulbs(
        curr.frenzy > 0
          ? Math.ceil((curr.frenzy / RULES.frenzySeconds) * RULES.frenzyEvery)
          : Math.min(curr.sinceFrenzy, RULES.frenzyEvery),
      );
      lights(curr);
      moveMallet(hovered, dt);

      mood.good = Math.max(0, mood.good - dt);
      mood.bad = Math.max(0, mood.bad - dt);
      const sad = curr.phase === 'over' || mood.bad > 0;
      keeper.pose = sad ? 'hit' : curr.frenzy > 0 || mood.good > 0 ? 'cheer' : 'idle';
      keeper.pace = keeper.pose === 'cheer' ? 2.2 : 1.1;
      keeper.update(paused ? 0 : dt);
      arcade.render(paused ? 0 : dt, heat);
    },

    /** Follows a mouse. Touch and keyboard players pass null, and the mallet waits beside the deck. */
    aim(point: { x: number; y: number } | null) {
      aim = point;
    },

    /** A press that is not on any hole still swings the mallet. */
    swingAt(x: number, y: number) {
      const point = deckPoint(x, y);
      if (!point) return;
      mallet.swing(point.setY(0.5));
      thump = 0;
    },

    /** Movement for a rule event. Sound and particles are up to the caller. */
    react(event: WhackEvent) {
      switch (event.type) {
        case 'hit':
        case 'wrong':
        case 'miss':
          mallet.swing(holeAt(event.hole, event.type === 'miss' ? ON_HOLE : ON_TARGET, at));
          land(event.hole);
          if (event.type === 'wrong') mood.bad = 0.9;
          if (event.type === 'hit' && event.kind === 'golden') mood.good = 0.8;
          break;
        case 'blast':
          land(event.hole);
          mood.bad = 1.3;
          break;
        case 'pop':
        case 'safe':
        case 'escape':
        case 'frenzy':
        case 'calm':
        case 'over':
          break;
      }
    },

    onScreen: (hole: number) => toScreen(stage, spot(hole, 0.25)),
  };
}
