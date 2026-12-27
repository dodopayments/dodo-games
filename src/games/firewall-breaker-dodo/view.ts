import { color, mix, mx_noise_float, positionLocal, smoothstep, vec3 } from 'three/tsl';
import { Box3, Color, Group, Matrix4, type Mesh, PlaneGeometry, Quaternion, Vector3 } from 'three/webgpu';
import { labelTexture } from '../../engine/labels.ts';
import { clay, INK, LIME, ownClay } from '../../engine/materials.ts';
import { approach, clamp, easeOutBack, lerp, TAU } from '../../engine/math.ts';
import { Dodo } from '../../engine/models/dodo.ts';
import { shield } from '../../engine/models/props.ts';
import {
  bake,
  cone,
  cylinder,
  extruded,
  group,
  part,
  roundedBox,
  sphere,
  torus,
} from '../../engine/models/shapes.ts';
import { reducedMotion } from '../../engine/motion.ts';
import { Pool } from '../../engine/pool.ts';
import { pointerOnPlane, toScreen } from '../../engine/project.ts';
import type { GameContext } from '../../engine/runtime.ts';
import { Batch, brickPosition, Wall } from './bricks.ts';
import { Debris } from './debris.ts';
import { buildHall, FRAME } from './hall.ts';
import {
  type Ball,
  type Brick,
  COURT,
  type Drop,
  LEVELS,
  levelAt,
  type PowerUp,
  RULES,
  type State,
} from './sim.ts';

export const POWER: Record<PowerUp, { label: string; color: string }> = {
  shield: { label: 'PCI Shield', color: LIME },
  twofa: { label: '2FA Ball', color: '#4DA3FF' },
  ratelimiter: { label: 'Rate Limiter', color: '#FFB020' },
};

const GATE_Z = -0.5;
/** How far the leaves sink to clear the back of the door, and how far apart they then slide. */
const GATE_SINK = 0.76;
const GATE_SLIDE = 3.5;
const WALK_Y = -0.66;
const FORWARD = new Vector3(0, 0, 1);
/** Drawn a touch larger than the rules count it, to stay easy to follow on a phone. */
const BALL_R = RULES.ballR * 1.2;
const LANE_Y = COURT.h - RULES.paddleY - RULES.paddleH / 2;

const worldX = (x: number) => x - COURT.w / 2;
const worldY = (y: number) => COURT.h - y;

/** The two leaves behind the wall. When the last layer falls they sink back and part behind the vault door. */
function gate(): [Group, Group] {
  const slate = ownClay('#FFFFFF', { rough: 0.85 });
  const { x, y } = positionLocal;
  const grain = mx_noise_float(vec3(x.mul(0.8), y.mul(0.8), 3))
    .mul(0.5)
    .add(0.5);
  const line = (v: typeof x, size: number) =>
    smoothstep(size / 2 - 0.035, size / 2 - 0.01, v.div(size).fract().sub(0.5).abs().mul(size));
  const seams = line(x, 1.2).max(line(y, 1.25));
  slate.colorNode = mix(mix(color('#1C2A37'), color('#24364A'), grain), color('#142029'), seams.mul(0.8));
  const height = FRAME.top - FRAME.bottom;
  const leaves = [-1, 1].map((side) => {
    const leaf = group();
    const at: [number, number, number] = [(side * FRAME.x) / 2, (FRAME.top + FRAME.bottom) / 2, GATE_Z - 0.1];
    const panel = part(roundedBox(FRAME.x, height, 0.2, 0.03, 2), slate, { at }, leaf);
    panel.castShadow = false;
    return leaf;
  });
  return leaves as [Group, Group];
}

/** Side rails, top beam and the walkway the dodo runs on. Their inner faces are where the ball bounces. */
function frame(): Group {
  const g = new Group();
  const steel = clay('#A3AFBA', { rough: 0.42, metal: 0.4 });
  const dark = clay('#36424F', { rough: 0.5, metal: 0.4 });
  const wide = FRAME.x - COURT.w / 2;
  const tall = FRAME.top - FRAME.bottom;
  for (const side of [-1, 1]) {
    const x = side * (COURT.w / 2 + wide / 2);
    part(roundedBox(wide, tall, 1.16, 0.09), steel, { at: [x, (FRAME.top + FRAME.bottom) / 2, -0.04] }, g);
    for (let y = 0.4; y < COURT.h; y += 1.55) {
      part(cylinder(0.075, 0.075, 0.06, 6), dark, { at: [x, y, 0.55], turn: [TAU / 4, 0, 0] }, g);
    }
  }
  const beam = FRAME.top - COURT.h;
  part(roundedBox(FRAME.x * 2 + 0.3, beam, 1.3, 0.1), steel, { at: [0, COURT.h + beam / 2, 0] }, g);
  part(roundedBox(FRAME.x * 2 + 0.3, 0.34, 1.5, 0.06), dark, { at: [0, WALK_Y - 0.17, 0.16] }, g);
  return g;
}

const STAR: [number, number][] = Array.from({ length: 10 }, (_, i) => {
  const angle = TAU / 4 + (i / 10) * TAU;
  const r = i % 2 ? 0.4 : 0.86;
  return [Math.cos(angle) * r, Math.sin(angle) * r];
});

/** Each power-up is a different object, not one capsule in three colours. */
function pickup(type: PowerUp): Group {
  const g = new Group();
  const tint = POWER[type].color;
  if (type === 'shield') {
    const badge = shield(LIME);
    badge.scale.setScalar(0.74);
    g.add(badge);
  } else if (type === 'twofa') {
    const white = clay('#FFFFFF', { rough: 0.25 });
    for (const side of [-1, 1]) {
      part(sphere(0.2, 20), side < 0 ? white : clay(tint), { at: [side * 0.18, side * 0.1, 0] }, g);
    }
  } else {
    const wood = clay('#8A4B1F', { rough: 0.5 });
    const sand = clay(tint, { rough: 0.5 });
    for (const side of [-1, 1]) {
      part(cylinder(0.24, 0.24, 0.07, 24), wood, { at: [0, side * 0.31, 0] }, g);
      part(cone(0.19, 0.28, 20), sand, { at: [0, side * 0.14, 0], turn: [side > 0 ? TAU / 2 : 0, 0, 0] }, g);
      part(cylinder(0.025, 0.025, 0.6, 8), wood, { at: [side * 0.2, 0, 0] }, g);
    }
  }
  const model = bake(g);
  const ring = clay(tint, { glow: tint, glowStrength: 0.9 });
  part(torus(0.46, 0.035), ring, { shadow: false }, model);
  return model;
}

export function createView(ctx: GameContext) {
  const { stage, fx } = ctx;
  const world = group([0, 0, 0], stage.scene);
  const hall = buildHall(world);
  const leaves = gate();
  world.add(...leaves, bake(frame()));

  /** Edge of the walkway. It pulses red while the last shield is up. */
  const alarm = ownClay('#A3AFBA', { rough: 0.42, metal: 0.4, glow: '#FF4757', glowStrength: 0 });
  part(roundedBox(FRAME.x * 2 + 0.36, 0.07, 0.08, 0.03, 2), alarm, { at: [0, WALK_Y - 0.03, 0.91] }, world);

  const name = clay('#FFFFFF', {
    rough: 0.9,
    opacity: 0.99,
    map: labelTexture('DODO', { color: '#31475B', width: 1024, height: 320, size: 300, weight: 900 }),
  });
  const lettering = part(new PlaneGeometry(4.6, 1.44), name, { at: [0, 3.35, GATE_Z + 0.012] }, world);
  lettering.castShadow = false;

  const lampOff = clay('#1B222B', { rough: 0.4 });
  const lampNow = ownClay('#FFB020', { glow: '#FFB020', glowStrength: 1 });
  const lampDone = clay(LIME, { glow: LIME, glowStrength: 0.9 });
  const lamps = LEVELS.map((_, i) =>
    part(
      cylinder(0.12, 0.12, 0.1, 20),
      lampOff,
      { at: [(i - 4) * 0.8, WALK_Y - 0.2, 0.92], turn: [TAU / 4, 0, 0], shadow: false },
      world,
    ),
  );

  const wall = new Wall();
  const debris = new Debris();
  world.add(wall, debris);

  // Tracks on the gate behind the rows that slide.
  const rails = group([0, 0, GATE_Z + 0.04], world);
  const tracks = [0, 1].map(() => {
    const track = group([0, 0, 0], rails);
    const rail = clay('#6F7F8E', { rough: 0.4, metal: 0.5 });
    for (const side of [-1, 1]) {
      part(roundedBox(COURT.w, 0.09, 0.12, 0.03, 2), rail, { at: [0, side * 0.2, 0] }, track);
    }
    return track;
  });

  // The paddle: a bar on the dodo's head, with two end blocks that slide apart when it is widened.
  const paddle = group([0, LANE_Y, 0], world);
  const lime = clay(LIME, { rough: 0.4 });
  const glowing = ownClay(LIME, { rough: 0.4, glow: LIME, glowStrength: 0 });
  const bar = part(roundedBox(1, RULES.paddleH, 0.56, 0.05), glowing, {}, paddle);
  const ends = [-1, 1].map((side) => {
    const end = group([0, 0, 0], paddle);
    part(roundedBox(0.3, RULES.paddleH + 0.05, 0.68, 0.1, 4), lime, { at: [-side * 0.15, 0, 0] }, end);
    part(roundedBox(0.07, RULES.paddleH + 0.06, 0.7, 0.02, 2), clay(INK), { at: [-side * 0.33, 0, 0] }, end);
    return end;
  });
  const crests = [-1, 1].map(() => {
    const crest = shield('#FFFFFF');
    crest.scale.setScalar(0.42);
    paddle.add(crest);
    return crest;
  });
  part(cylinder(0.2, 0.14, 0.1, 20), clay('#36424F'), { at: [0, -0.13, 0.02] }, paddle);

  const dodo = new Dodo();
  dodo.scale.setScalar(0.58);
  world.add(dodo);

  const ballSkin = clay('#FFFFFF', { rough: 0.2, glow: '#F3FFD0', glowStrength: 0.75 });
  const balls = new Pool<Ball, Group>(() => {
    const g = new Group();
    part(sphere(BALL_R, 24), ballSkin, {}, g);
    const brake = part(
      torus(BALL_R * 1.75, 0.028),
      clay('#FFB020', { glow: '#FFB020', glowStrength: 1 }),
      { shadow: false },
      g,
    );
    brake.visible = false;
    return g;
  });
  /** Stands in for the shadow map on devices that cannot afford one. */
  const blobs = new Batch(
    new PlaneGeometry(1, 1),
    clay('#FFFFFF', {
      opacity: 0.5,
      map: labelTexture('●', { color: '#05090D', width: 64, height: 64, size: 72 }),
    }),
    12,
  );
  const tail = ownClay(LIME, { glow: LIME, glowStrength: 0.55 });
  const trail = new Batch(sphere(1, 12), tail, 200);
  const paths = new Map<number, Vector3[]>();
  const drops = new Pool<Drop, Group>(
    (drop) => pickup(drop.type),
    (drop) => drop.type,
  );
  world.add(balls, blobs, trail, drops);

  const medals = group([0, 4.7, 1.3], world);
  medals.visible = false;
  const starOn = clay(LIME, { rough: 0.35, glow: LIME, glowStrength: 0.35 });
  const starOff = clay('#3A4654', { rough: 0.5, metal: 0.3 });
  const stars: Mesh[] = [-1, 0, 1].map((i) =>
    part(extruded('star', STAR, 0.24, 0.06), starOff, { at: [i * 1.95, i ? 0 : 0.35, 0] }, medals),
  );
  let medalAge = 0;
  let medalsLeave = Infinity;

  const white = new Color('#FFFFFF');
  const matrix = new Matrix4();
  const flat = new Quaternion();
  const size = new Vector3();
  const at = new Vector3();
  const box = new Box3();
  let shownW = RULES.paddleW;
  /** How far the paddle is drawn from its place, and where that was last. */
  let slip = 0;
  let shownX = 0;
  let flash = 0;
  let sink = 0;
  let time = 0;
  let mood = { pose: 'idle' as Dodo['pose'], for: 0 };
  let open = 0;
  let facing = -TAU / 4;

  function drawTrail(id: number, x: number, y: number, combo: number): void {
    const path = paths.get(id) ?? [];
    paths.set(id, path);
    const head = path[0];
    if (!head || Math.hypot(head.x - x, head.y - y) > 0.03) {
      const point = path.length > 60 ? path.pop() : undefined;
      path.unshift((point ?? new Vector3()).set(x, y, 0));
    }
    // Beads at a fixed spacing along the path, so the tail looks the same at any frame rate.
    const length = 1.1 + Math.min(combo, 14) * 0.09;
    const gap = 0.055;
    let next = gap;
    let walked = 0;
    for (let i = 1; i < path.length && next < length; i++) {
      const a = path[i - 1];
      const b = path[i];
      if (!a || !b) break;
      const span = a.distanceTo(b);
      while (next <= walked + span && next < length) {
        at.lerpVectors(a, b, (next - walked) / Math.max(span, 1e-6));
        const left = 1 - next / length;
        size.setScalar(BALL_R * 0.82 * left);
        trail.put(matrix.compose(at, flat, size), white);
        next += gap;
      }
      walked += span;
    }
  }

  function layTracks(state: State): void {
    const rows = levelAt(state.level).moving;
    tracks.forEach((track, i) => {
      const brick = state.bricks.find((b) => b.row === rows[i]);
      track.visible = brick !== undefined;
      if (brick) track.position.y = worldY(brick.y + brick.h / 2);
    });
  }

  return {
    layout(state: State) {
      const { width, height } = stage.viewport;
      const portrait = height > width;
      const extra = { bottom: portrait ? 36 : 0 };
      if (ctx.phase === 'menu') {
        box.min.set(-4.2, portrait ? 2.4 : -0.6, -0.5);
        box.max.set(4.2, 10.6, 0.6);
        stage.fit(box, new Vector3(portrait ? -0.34 : -0.62, -0.3, 1), extra);
      } else {
        box.min.set(-FRAME.x - 0.1, WALK_Y - 0.36, -0.5);
        // Up to the court's ceiling. The beam above it is trim, which the HUD may cover.
        box.max.set(FRAME.x + 0.1, COURT.h, 0.6);
        stage.fit(box, new Vector3(0, portrait ? -0.3 : -0.36, 1), extra);
      }
      stage.shadowArea(new Vector3(0, MIDDLE, 0), 7.4);
      if (state.tick === 0) paths.clear();
    },

    render(prev: State, curr: State, alpha: number, dt: number) {
      time += dt;
      const calm = reducedMotion();
      hall.update(dt, time, clamp(curr.combo / 14, 0, 1), curr.level);
      wall.update(prev, curr, alpha, dt, time);
      debris.update(dt);

      open = approach(open, curr.phase === 'won' ? 1 : 0, curr.phase === 'won' ? 1.7 : 20, dt);
      hall.treasure.visible = open > 0.01;
      lettering.visible = rails.visible = open < 0.01;
      leaves.forEach((leaf, i) => {
        leaf.position.x = (i ? 1 : -1) * clamp((open - 0.2) / 0.8, 0, 1) * GATE_SLIDE;
        leaf.position.z = -clamp(open / 0.2, 0, 1) * GATE_SINK;
      });

      const danger = curr.lives === 1 && curr.phase === 'play';
      alarm.emissiveIntensity = danger ? (calm ? 1 : 0.9 + Math.sin(time * 5) * 0.6) : 0;
      lampNow.emissiveIntensity = calm ? 1 : 0.8 + Math.sin(time * 5) * 0.6;
      lamps.forEach((lamp, i) => {
        const done = i + 1 < curr.level || curr.phase === 'won' || (curr.nextIn > 0 && i + 1 === curr.level);
        lamp.material = done ? lampDone : i + 1 === curr.level ? lampNow : lampOff;
      });

      slip = approach(slip, 0, RULES.follow, dt);
      const px = worldX(lerp(prev.paddle.x, curr.paddle.x, alpha)) + slip;
      shownX = px;
      shownW = approach(shownW, curr.paddle.w, 16, dt);
      flash = approach(flash, 0, 7, dt);
      sink = approach(sink, 0, 14, dt);
      paddle.position.set(px, LANE_Y - sink * 0.09, 0);
      bar.scale.x = shownW - 0.3;
      const ending = curr.wide > 0 && curr.wide < 2 && Math.sin(time * 18) > 0 && !calm;
      glowing.emissiveIntensity = flash * 0.9 + (curr.wide > 0 && !ending ? 0.35 : 0);
      ends.forEach((end, i) => {
        end.position.x = ((i ? 1 : -1) * shownW) / 2;
      });
      crests.forEach((crest, i) => {
        crest.visible = shownW > RULES.paddleW * 1.15 && !ending;
        crest.position.set((i ? 1 : -1) * (shownW / 2 - 0.62), 0, 0.3);
      });

      const speed = dt > 0 ? (curr.paddle.x - prev.paddle.x) * 60 : 0;
      const running = Math.abs(speed) > 0.6 && ctx.phase !== 'paused';
      mood = { pose: mood.pose, for: mood.for - dt };
      dodo.pose =
        curr.phase === 'lost'
          ? 'hit'
          : curr.phase === 'won'
            ? 'cheer'
            : mood.for > 0
              ? mood.pose
              : running
                ? 'run'
                : 'idle';
      dodo.pace = running ? 1.6 + Math.min(3, Math.abs(speed) * 0.3) : 1.6;
      facing = approach(facing, running ? (speed > 0 ? -0.5 : -TAU / 2 + 0.5) : -TAU / 4, 12, dt);
      dodo.rotation.y = facing;
      dodo.position.set(px, WALK_Y, 0.02);
      dodo.update(ctx.phase === 'paused' ? 0 : dt);

      trail.reset();
      blobs.reset();
      const slow = curr.slow > 0;
      const easing = slow && curr.slow < 2 && Math.sin(time * 18) > 0 && !calm;
      const heat = slow ? '#FFB020' : curr.combo >= 9 ? '#FF6A3D' : curr.combo >= 5 ? '#FFD23F' : LIME;
      tail.color.set(heat);
      tail.emissive.set(heat);
      balls.sync(prev.balls, curr.balls, (object, ball, before) => {
        const x = worldX(lerp(before.x, ball.x, alpha));
        const y = worldY(lerp(before.y, ball.y, alpha));
        object.position.set(x, y, 0);
        const brake = object.children[1];
        if (brake) {
          brake.visible = slow && !easing;
          brake.rotation.set(Math.sin(time * 3) * 0.5, Math.cos(time * 3) * 0.5, 0);
        }
        drawTrail(ball.id, x, y, curr.combo);
        if (stage.sun.castShadow) return;
        size.set(0.42, 0.42, 1);
        blobs.put(matrix.compose(at.set(x + 0.14, y - 0.2, GATE_Z + 0.02), flat, size), white);
      });
      for (const id of paths.keys()) if (!balls.get(id)) paths.delete(id);
      trail.commit();
      blobs.commit();

      drops.sync(prev.drops, curr.drops, (object, drop, before) => {
        object.position.set(worldX(drop.x), worldY(lerp(before.y, drop.y, alpha)), 0.12);
        object.rotation.set(0, Math.sin(time * 3 + drop.id) * 0.6, Math.sin(time * 2.4 + drop.id) * 0.15);
        object.scale.setScalar(1 + Math.sin(time * 7) * 0.06);
      });

      if (!medals.visible) return;
      medalAge += dt;
      medalsLeave -= dt;
      const gone = clamp(-medalsLeave / 0.3, 0, 1);
      stars.forEach((star, i) => {
        const shown = calm ? 1 : easeOutBack(clamp((medalAge - i * 0.13) / 0.26, 0, 1), 2.2);
        star.scale.setScalar(Math.max(0.001, shown * (1 - gone)));
        star.rotation.y = calm ? 0 : Math.sin(time * 2 + i) * 0.3 + (1 - shown) * 3;
      });
      medals.visible = gone < 1;
    },

    raise(state: State) {
      // A new layer starts with the paddle in the middle. It slides there instead of vanishing from under the pointer.
      slip = state.tick === 0 ? 0 : shownX - worldX(state.paddle.x);
      wall.raise(state.bricks);
      layTracks(state);
      if (medals.visible) medalsLeave = 0.25;
    },
    /** Three medals over the empty court, `earned` of them lit. */
    award(earned: number) {
      stars.forEach((star, i) => {
        star.material = i < earned ? starOn : starOff;
      });
      medalAge = 0;
      medalsLeave = Infinity;
      medals.visible = true;
    },
    clearMedals() {
      medals.visible = false;
    },

    paddleHit() {
      flash = 1;
      sink = 1;
      dodo.bounce(0.7);
    },
    feel(pose: Dodo['pose'], seconds: number) {
      mood = { pose, for: seconds };
    },
    knock: (brick: Brick) => wall.knock(brick.id),
    break: (brick: Brick, force: number) => debris.break(brick, force),
    popShield(brick: Brick) {
      debris.shatter(brick, { colors: ['#DDEEFF', '#8CC6FF', '#FFFFFF'], force: 5, depth: 0.05 });
    },
    brickAt: (brick: Brick) => brickPosition(brick.x, brick).clone(),
    point: (x: number, y: number, z = 0) => new Vector3(worldX(x), worldY(y), z),

    /** Court position under a client pixel. */
    courtAt(x: number, y: number): { x: number; y: number } | null {
      const hit = pointerOnPlane(stage, x, y, FORWARD);
      return hit && { x: hit.x + COURT.w / 2, y: COURT.h - hit.y };
    },
    /** Where a spot on the paddle's lane is on screen. */
    laneOnScreen: (x: number) => toScreen(stage, at.set(worldX(x), LANE_Y, 0)),
    splash(x: number, y: number, tint: string, count: number, speed: number) {
      fx.burst(at.set(worldX(x), worldY(y), 0.1), {
        count,
        color: [tint, '#FFFFFF'],
        speed,
        life: 0.4,
        size: 0.09,
        glow: 0.9,
      });
    },
  };
}

const MIDDLE = COURT.h / 2;
