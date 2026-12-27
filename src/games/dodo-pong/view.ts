import { instancedDynamicBufferAttribute } from 'three/tsl';
import {
  Box3,
  Color,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  PlaneGeometry,
  Quaternion,
  Vector3,
} from 'three/webgpu';
import { labelTexture } from '../../engine/labels.ts';
import { LIME, ownClay } from '../../engine/materials.ts';
import { approach, clamp, damp, easeOutBack, lerp, TAU } from '../../engine/math.ts';
import { Dodo } from '../../engine/models/dodo.ts';
import { part, sphere } from '../../engine/models/shapes.ts';
import { reducedMotion } from '../../engine/motion.ts';
import { Pool } from '../../engine/pool.ts';
import { toScreen } from '../../engine/project.ts';
import type { GameContext } from '../../engine/runtime.ts';
import { createHall, FLOOR, HALF_L, HALF_W, SCALE } from './hall.ts';
import {
  BALL_SIZE,
  Bat,
  GOLD,
  HIT_H,
  type Mood,
  PayBall,
  POWER_COLORS,
  Processor,
  pickupModel,
  Rod,
} from './models.ts';
import {
  type Ball,
  COURT_W,
  isMatchPoint,
  MERCHANT_Y,
  PADDLE_W,
  PICKUP_R,
  type PowerUp,
  PROCESSOR_Y,
  RULES,
  type Side,
  type State,
} from './sim.ts';

/** Share of a flight at which the ball touches the table, a little short of the receiver. */
const BOUNCE = 0.74;
/** HUD rows this game can show: the stats and the power-up bar. Kept free at all times so the camera holds still. */
const HUD_HEIGHT = 108;
/** A phone held sideways. */
const SIDEWAYS = matchMedia('(max-height: 560px) and (orientation: landscape)');
const TRAIL_BALLS = 8;
const TRAIL_STEPS = 18;

const toX = (x: number) => (x - COURT_W / 2) * SCALE;
const toZ = (y: number) => (y - 0.5) * SCALE;
/** The ball is drawn larger than the rules have it, so the bats stand this far behind the line they defend. */
const BAT_GAP = 0.2;

/** 0 at the bat that hit the ball, 1 at the bat that has to return it. */
const flightOf = (y: number, vy: number) =>
  (vy < 0 ? MERCHANT_Y - y : y - PROCESSOR_Y) / (MERCHANT_Y - PROCESSOR_Y);

/** How high the ball is drawn. The rules are flat; this only makes it look like table tennis. */
function heightAt(flight: number): number {
  if (flight < BOUNCE) {
    const u = flight / BOUNCE;
    return lerp(HIT_H, BALL_SIZE, u) + 2.1 * u * (1 - u);
  }
  const v = (flight - BOUNCE) / (1 - BOUNCE);
  return Math.max(BALL_SIZE, lerp(BALL_SIZE, HIT_H, v) + 0.9 * v * (1 - v));
}

export function createView(ctx: GameContext) {
  const { stage, audio } = ctx;
  const { scene } = stage;
  const hall = createHall(scene);

  const dodo = new Dodo();
  dodo.scale.setScalar(1.95);
  dodo.position.set(0, FLOOR, HALF_L + 1.35);
  const bat = new Bat(LIME, -0.34);
  const processor = new Processor();
  processor.position.set(0, FLOOR, -HALF_L - 1.75);
  const greyBat = new Bat('#A7B0BF', 0.5);
  greyBat.position.z = toZ(PROCESSOR_Y) - BAT_GAP;
  greyBat.rotation.y = TAU / 2;
  const arm = new Rod('#6C7382', 0.12);
  scene.add(dodo, bat, processor, greyBat, arm);

  const balls = new Pool<Ball, PayBall>(() => new PayBall());
  // Balls that left the table, on their way to the floor. With several in play they can leave moments apart.
  const loose = Array.from({ length: 4 }, () => {
    const model = new PayBall();
    model.shadow.visible = model.visible = false;
    scene.add(model);
    return { model, velocity: new Vector3(), left: 0 };
  });
  scene.add(balls);

  // Colour and opacity per bead, so the trail thins out to nothing.
  const beads = new InstancedBufferAttribute(new Float32Array(TRAIL_BALLS * TRAIL_STEPS * 4), 4);
  const bead = instancedDynamicBufferAttribute<'vec4'>(beads, 'vec4');
  const wisp = ownClay('#FFFFFF', { rough: 1, opacity: 0.99 });
  wisp.colorNode = bead.xyz;
  wisp.emissiveNode = bead.xyz.mul(0.25);
  wisp.opacityNode = bead.w;
  const trail = new InstancedMesh(sphere(BALL_SIZE, 10), wisp, TRAIL_BALLS * TRAIL_STEPS);
  trail.frustumCulled = false;
  const straight = new Color('#FFE3A0');
  const bent = new Color(POWER_COLORS.curve);
  scene.add(trail);

  const pickups = {
    multiball: pickupModel('multiball', PICKUP_R * SCALE),
    extend: pickupModel('extend', PICKUP_R * SCALE),
    curve: pickupModel('curve', PICKUP_R * SCALE),
  } satisfies Record<PowerUp, ReturnType<typeof pickupModel>>;
  for (const { root } of Object.values(pickups)) {
    root.visible = false;
    scene.add(root);
  }

  const digits = [1, 2, 3].map((n) => {
    const face = ownClay(LIME, {
      rough: 1,
      map: labelTexture(String(n), { color: '#FFFFFF', size: 250 }),
      glow: LIME,
      glowStrength: 0.35,
    });
    face.emissiveMap = face.map;
    face.transparent = true;
    face.depthWrite = false;
    return face;
  });
  const [one] = digits;
  if (!one) throw new Error('The countdown has no digits');
  const digit = part(
    new PlaneGeometry(1, 1),
    one,
    { at: [0, 0.02, 2.4], turn: [-TAU / 4, 0, 0], shadow: false },
    scene,
  );

  const box = new Box3();
  const at = new Vector3();
  const from = new Vector3();
  const matrix = new Matrix4();
  const upright = new Quaternion();
  const size = new Vector3();
  let ballScale = 1;
  let time = 0;
  let trailIn = 0;
  let pickupAge = 0;
  let pickupId = 0;
  /** Left edge of the merchant's bat as drawn, the paddle width it was drawn for, and how far it is off its place. */
  let batLeft = 0;
  let paddleW = PADDLE_W;
  let slip = 0;
  const cheer: Record<Side, number> = { player: 0, ai: 0 };

  function placeBall(model: PayBall, ball: Ball, before: Ball, alpha: number, dt: number): void {
    const y = lerp(before.y, ball.y, alpha);
    const flight = ball.vy === 0 ? 0.5 : flightOf(y, ball.vy);
    const height = heightAt(flight) + (ball.vy === 0 ? Math.sin(time * 5) * 0.05 : 0);
    model.position.set(toX(lerp(before.x, ball.x, alpha)), 0, toZ(y));
    if (before === ball) {
      model.flight = flight;
      model.squash = 0;
      at.copy(model.position).setY(height);
      for (const point of model.trail) point.copy(at);
    }
    if (model.flight < BOUNCE && flight >= BOUNCE) {
      model.squash = 1;
      if (ctx.phase === 'playing') audio.play('bounce', { volume: 0.8 });
    }
    model.flight = flight;
    model.squash = approach(model.squash, 0, 14, dt);
    model.core.position.y = height;
    // Rocks with its position instead of spinning, so the $ can always be read.
    model.core.rotation.set(-0.75, 0, Math.sin(model.position.x * 1.7) * 0.45);
    model.core.scale.setScalar(ballScale).setY(ballScale * (1 - model.squash * 0.3));
    const spread = ballScale * (0.62 + height * 0.16);
    model.shadow.scale.set(spread, spread, 1);
  }

  function drawTrails(state: State, dt: number): void {
    trailIn -= dt;
    const shift = trailIn <= 0;
    if (shift) trailIn = Math.max(trailIn + 1 / 60, 0);
    let i = 0;
    for (const ball of state.balls.slice(0, TRAIL_BALLS)) {
      const model = balls.get(ball.id);
      if (!model) continue;
      const { trail: points } = model;
      if (shift) {
        for (let k = points.length - 1; k > 0; k--) points[k]?.copy(points[k - 1] ?? at);
        points[0]?.copy(model.position).setY(model.core.position.y);
      }
      const color = ball.curve ? bent : straight;
      for (let k = 0; k < TRAIL_STEPS; k++, i++) {
        const along = (k / TRAIL_STEPS) * (points.length - 1);
        const a = points[Math.floor(along)] ?? at;
        const b = points[Math.floor(along) + 1] ?? a;
        const fresh = 1 - k / TRAIL_STEPS;
        at.lerpVectors(a, b, along % 1);
        trail.setMatrixAt(i, matrix.compose(at, upright, size.setScalar(ballScale * (0.35 + fresh * 0.5))));
        beads.setXYZW(i, color.r, color.g, color.b, fresh * fresh * 0.26);
      }
    }
    trail.count = i;
    trail.instanceMatrix.needsUpdate = true;
    beads.needsUpdate = true;
  }

  function drawPickup(state: State, dt: number): void {
    const { pickup } = state;
    for (const [kind, { root }] of Object.entries(pickups))
      root.visible = pickup?.kind === kind && state.phase !== 'over';
    if (!pickup) return;
    if (pickup.id !== pickupId) {
      pickupId = pickup.id;
      pickupAge = 0;
    }
    pickupAge += dt;
    const { root, icon } = pickups[pickup.kind];
    root.position.set(toX(pickup.x), 0, toZ(pickup.y));
    root.scale.setScalar(easeOutBack(Math.min(1, pickupAge * 3)) * (1 + Math.sin(pickupAge * 6) * 0.05));
    icon.rotation.set(-0.5, Math.sin(pickupAge * 2.2) * 0.4, 0);
  }

  function drawPlayers(prev: State, curr: State, alpha: number, dt: number): void {
    const over = curr.phase === 'over';
    const won = over && curr.player.score > curr.ai.score;
    cheer.player = Math.max(0, cheer.player - dt);
    cheer.ai = Math.max(0, cheer.ai - dt);

    // Limit Increase next to the right wall moves the paddle's left edge in one step. The bat slides there as it grows.
    const grew = curr.player.w > prev.player.w;
    const left = toX(grew ? curr.player.x : lerp(prev.player.x, curr.player.x, alpha));
    if (curr.player.w > paddleW) slip = batLeft - left;
    paddleW = curr.player.w;
    slip = approach(slip, 0, Bat.GROWTH, dt);
    batLeft = left + slip;
    bat.update(curr.player.w * SCALE, dt);
    bat.boost(curr.active?.kind === 'extend');
    if (won) {
      // Held up beside the dodo for the last picture.
      at.set(dodo.position.x - 1.2, FLOOR + 2.2 + Math.abs(Math.sin(time * 5)) * 0.25, dodo.position.z + 0.6);
      bat.position.lerp(at, damp(7, dt));
      bat.rotation.set(approach(bat.rotation.x, 0.4, 7, dt), 0, approach(bat.rotation.z, 0.3, 7, dt));
    } else {
      bat.position.set(batLeft + bat.width / 2, 0, toZ(MERCHANT_Y) + BAT_GAP);
      bat.rotation.set(0, 0, 0);
    }
    const speed = Math.abs(curr.player.x - prev.player.x) * 60;
    if (!won) dodo.position.x = approach(dodo.position.x, bat.position.x, 16, dt);
    if (over) dodo.pose = won ? 'cheer' : 'hit';
    else if (cheer.player > 0) dodo.pose = 'cheer';
    else if (cheer.ai > 0) dodo.pose = 'hit';
    else dodo.pose = speed > 0.12 ? 'run' : 'idle';
    dodo.pace = dodo.pose === 'run' ? 2.2 + speed * 1.6 : 2.2;

    const lead = curr.balls[0];
    const ballX = lead ? toX(lead.x) : 0;
    const face =
      over || cheer.player > 0
        ? TAU / 4 - 2.2
        : TAU / 4 - clamp(0.4 + (ballX - dodo.position.x) * 0.22, -0.9, 1.1);
    dodo.rotation.y = approach(dodo.rotation.y, face, 9, dt);
    dodo.update(ctx.phase === 'paused' ? 0 : dt);

    greyBat.update(curr.ai.w * SCALE, dt);
    greyBat.position.x = toX(lerp(prev.ai.x, curr.ai.x, alpha) + curr.ai.w / 2);
    processor.position.x = approach(processor.position.x, greyBat.position.x * 0.92, 7, dt);
    const mood: Mood = over
      ? won
        ? 'beaten'
        : 'glad'
      : cheer.ai > 0
        ? 'glad'
        : cheer.player > 0
          ? 'cross'
          : 'idle';
    processor.mood = mood;
    processor.update(clamp((ballX - processor.position.x) * 0.3, -1, 1), curr.ai.score, dt);
    processor.updateMatrixWorld();
    arm.span(processor.shoulder(from), at.set(greyBat.position.x, 0.12, greyBat.position.z - 0.62));
  }

  return {
    layout(state: State) {
      const { width, height } = stage.viewport;
      const tall = height > width;
      ballScale = tall ? 1.3 : 1.05;
      hall.lamps.visible = !tall || ctx.phase === 'menu';
      stage.shadowArea(new Vector3(0, 0, 0), 8.5);
      if (ctx.phase === 'menu') {
        box.min.set(-HALF_W - 0.4, -1.2, -HALF_L - 1.6);
        box.max.set(HALF_W + 0.4, 2.2, HALF_L + 2.4);
        stage.fit(box, new Vector3(-0.72, 0.36, 1));
        return;
      }
      if (state.phase === 'over') {
        // The last picture belongs to the winner, who turns to face the camera.
        const won = state.player.score > state.ai.score;
        const { x, y, z } = won ? dodo.position : processor.position;
        box.min.set(x - 2.1, y + (won ? 0 : 1.6), z - 1);
        box.max.set(x + 2.1, y + (won ? 3.8 : 5.6), z + 1);
        stage.fit(box, new Vector3(won ? 0.3 : 0.16, 0.42, 1));
        return;
      }
      if (SIDEWAYS.matches) {
        box.min.set(-HALF_W - 0.32, 0, -HALF_L - 1.7);
        box.max.set(HALF_W + 0.32, 0.5, HALF_L + 0.8);
        stage.fit(box, new Vector3(0, 0.86, 1));
        return;
      }
      box.min.set(-HALF_W - 0.32, 0, -HALF_L - (tall ? 2.4 : 3.4));
      box.max.set(HALF_W + 0.32, 0.5, HALF_L + (tall ? 2.2 : 1.7));
      const direction = new Vector3(0, tall ? 1.7 : 0.86, 1);
      stage.fit(box, direction, { top: HUD_HEIGHT - stage.insets.top });
    },

    render(prev: State, curr: State, alpha: number, dt: number) {
      time += dt;
      drawPlayers(prev, curr, alpha, dt);
      balls.sync(prev.balls, curr.balls, (model, ball, before) => placeBall(model, ball, before, alpha, dt));
      drawTrails(curr, dt);
      drawPickup(curr, dt);

      const serving = curr.phase === 'serve' && ctx.phase !== 'menu';
      digit.visible = serving;
      if (serving) {
        digit.material = digits[curr.serveCount - 1] ?? one;
        const beat = (curr.serveTime - (3 - curr.serveCount) * RULES.serveBeat) / RULES.serveBeat;
        const pop = reducedMotion() ? 1 : 1.25 - 0.25 * Math.min(1, beat * 3);
        digit.scale.set(3.2 * pop, 4 * pop, 1);
      }

      for (const ball of loose) {
        const { model, velocity } = ball;
        ball.left -= dt;
        model.visible = ball.left > 0;
        if (!model.visible) continue;
        velocity.y -= 24 * dt;
        model.position.addScaledVector(velocity, dt);
        if (model.position.y < FLOOR + BALL_SIZE && velocity.y < 0) velocity.y *= -0.6;
        model.scale.setScalar(ballScale * Math.min(1, ball.left * 4));
      }

      const { active } = curr;
      hall.countdown(
        active ? active.left / RULES.powerUpSeconds : 0,
        active ? POWER_COLORS[active.kind] : GOLD,
      );
      hall.update(
        {
          rally: curr.rally,
          scores: [curr.player.score, curr.ai.score],
          tense: curr.phase !== 'over' && isMatchPoint(curr),
        },
        dt,
      );
    },

    /** World position of a spot on the court. */
    spot: (x: number, y: number, height = HIT_H) => at.set(toX(x), height, toZ(y)),
    /** The same for a ball in flight, at the height it is drawn. */
    ballSpot: (x: number, y: number, vy: number) => at.set(toX(x), heightAt(flightOf(y, vy)), toZ(y)),
    hit(side: Side) {
      if (side === 'player') {
        bat.hit();
        dodo.bounce(0.5);
      } else {
        greyBat.hit();
        processor.think();
      }
    },
    /** Lets a missed ball fly on and drop to the floor. */
    drop(x: number, y: number, vx: number, vy: number) {
      const ball = loose.reduce((a, b) => (b.left < a.left ? b : a));
      ball.model.position.set(toX(x), HIT_H, toZ(y));
      ball.velocity.set(vx * SCALE, 2.5, vy * SCALE);
      ball.left = 1.5;
    },
    point(side: Side) {
      cheer[side] = 0.95;
      hall.excite(side === 'player' ? 1 : 0.4);
    },
    reset() {
      cheer.player = cheer.ai = 0;
      for (const ball of loose) ball.left = 0;
    },

    /** Both ends of the line the merchant's bat moves along, in client pixels. */
    line: () => ({
      left: toScreen(stage, at.set(-HALF_W, HIT_H, toZ(MERCHANT_Y))),
      right: toScreen(stage, at.set(HALF_W, HIT_H, toZ(MERCHANT_Y))),
    }),
    /** Client y below which a finger is in the merchant's part of the court. */
    nearPart: () => toScreen(stage, at.set(0, 0, toZ(0.45))).y,
  };
}
