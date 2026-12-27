import { Box3, InstancedMesh, Matrix4, type Mesh, Quaternion, Vector3 } from 'three/webgpu';
import { STEP } from '../../engine/loop.ts';
import { clay, LIME } from '../../engine/materials.ts';
import { approach, clamp, easeOutBack, lerp, smoothstep, TAU } from '../../engine/math.ts';
import { capsule, group, part, sphere, torus } from '../../engine/models/shapes.ts';
import { reducedMotion } from '../../engine/motion.ts';
import { Pool } from '../../engine/pool.ts';
import { range } from '../../engine/rng.ts';
import type { GameContext } from '../../engine/runtime.ts';
import { type BossModel, bossModels } from './bosses.ts';
import { bubble, type Foe, foeMaker, Ship } from './models.ts';
import { type Boss, type Enemy, type EnemyKind, muzzle, RULES, type Shot, type State } from './sim.ts';
import { createSpace } from './space.ts';

/** Models are a little larger than their hit boxes, so a near miss is a miss. */
const SHIP_SCALE = 1.5;
const FOE_SCALE: Record<EnemyKind, number> = { comet: 1.25, phantom: 1.35, drone: 1.4 };
const MAX_BOLTS = 180;
const MAX_SHOTS = 24;
const MAX_DASHES = 40;
const UP = new Vector3(0, 1, 0);
/** CSS pixels a touch button takes up in its corner, with some room next to it. */
const PAD = 96;
const EDGE = 16;
/** Seconds a beaten boss takes to fall apart. */
const WRECK = 1.1;

export function createView(ctx: GameContext) {
  const { stage, fx } = ctx;
  const { scene } = stage;
  const space = createSpace(scene);

  const ship = new Ship();
  scene.add(ship);
  const shield = bubble();
  scene.add(shield.mesh);

  const makeFoe = foeMaker();
  const foes = new Pool<Enemy, Foe>(
    (enemy) => makeFoe(enemy.kind),
    (enemy) => enemy.kind,
  );
  scene.add(foes);
  const bosses = bossModels();
  scene.add(...bosses);
  for (const boss of bosses) boss.visible = false;

  const instanced = (mesh: InstancedMesh) => {
    mesh.frustumCulled = false;
    mesh.count = 0;
    scene.add(mesh);
    return mesh;
  };
  const bolts = instanced(
    new InstancedMesh(capsule(0.5, 3.2), clay('#F2FFC4', { glow: LIME, glowStrength: 1.5 }), MAX_BOLTS),
  );
  const shots = instanced(
    new InstancedMesh(sphere(1, 14), clay('#FFF1D6', { glow: '#FF5A2E', glowStrength: 1.5 }), MAX_SHOTS),
  );
  const halos = instanced(
    new InstancedMesh(torus(1.45, 0.24), clay('#FF4757', { glow: '#FF2E45', glowStrength: 0.9 }), MAX_SHOTS),
  );

  const warning = clay('#FFF3A0', { glow: '#FFDD1F', glowStrength: 1.6 });
  const dashes = instanced(new InstancedMesh(capsule(0.075, 0.26), warning, MAX_DASHES));
  const sight = group([0, 0, 0.5], scene);
  const rim: Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const quarter = group([0, 0, 0], sight);
    quarter.rotation.z = (i / 4) * TAU + 0.28;
    rim.push(part(torus(0.8, 0.055, 1), warning, { shadow: false }, quarter));
    part(
      capsule(0.05, 0.2),
      warning,
      { at: [0.8, -0.12, 0], turn: [0, 0, Math.PI / 2], shadow: false },
      quarter,
    );
  }
  sight.visible = false;

  // One of each enemy, so the first of its kind does not stutter while its shaders compile.
  const sample = (kind: EnemyKind, id: number) => ({ id, kind }) as Enemy;
  const samples = (['comet', 'phantom', 'drone'] as const).map(sample);
  foes.sync(samples, samples, () => {});
  foes.sync([], [], () => {});

  const box = new Box3();
  const at = new Vector3();
  const spot = new Vector3();
  const size = new Vector3();
  const turn = new Quaternion();
  const placed = new Matrix4();
  let time = 0;
  let speed = 2;
  let bank = 0;
  let pitch = 0;
  let thrust = 0;
  let roll = 0;
  let jolt = 0;
  let recoil = 0;
  let smokeIn = 0;
  let bossScale = 0;
  let bossKind = -1;
  let wreck: { model: BossModel; left: number; burstIn: number } | null = null;
  let falling = 0;

  /** Follows the ship behind the start menu, where the picture is about the ship and not about the lane. */
  function frameMenu(state: State): void {
    const { x, y, w } = state.ship;
    box.min.set(x - w * 2, y - w * 2.15, -0.5);
    box.max.set(x + w * 4, y + w * 2.15, 0.5);
    stage.fit(box, at.set(0.3, 0.16, 1));
  }

  function drawShip(prev: State, curr: State, alpha: number, dt: number): void {
    const { ship: s } = curr;
    const x = lerp(prev.ship.x, s.x, alpha);
    const y = lerp(prev.ship.y, s.y, alpha);
    const { w, h } = curr.field;
    const climb = clamp((s.y - prev.ship.y) / (RULES.shipSpeedY * h * STEP), -1, 1);
    const push = clamp((s.x - prev.ship.x) / (RULES.shipSpeedX * w * STEP), -1, 1);
    bank = approach(bank, climb, 10, dt);
    pitch = approach(pitch, climb, 13, dt);
    thrust = approach(thrust, push, 10, dt);
    roll = Math.max(0, roll - dt * 1.35);
    jolt = Math.max(0, jolt - dt * 2.6);
    recoil = approach(recoil, 0, 20, dt);
    const calm = reducedMotion();
    const bob = calm ? 0 : Math.sin(time * 2.1) * 0.035;
    const over = curr.phase === 'over';
    falling = over ? falling + dt : 0;

    ship.scale.setScalar(s.w * SHIP_SCALE);
    ship.position.set(x - recoil * 0.07, y + bob - falling * falling * 2.6, 0);
    const spin = calm || roll === 0 ? 0 : smoothstep(0, 1, 1 - roll) * TAU;
    const shudder = calm ? 0 : Math.sin(time * 55) * jolt * 0.16;
    ship.rotation.set(
      -0.12 - bank * 0.62 + spin + falling * 3,
      -0.3,
      pitch * 0.32 - thrust * 0.05 + shudder - falling * 2.2,
    );
    ship.visible = !over || falling < 0.85;
    const hurt = curr.invulnerable > 0 && !over;
    ship.pilot.pose = over || jolt > 0.4 ? 'hit' : curr.phase === 'upgrade' ? 'cheer' : 'idle';
    ship.pilot.pace = curr.phase === 'upgrade' ? 1.8 : 1.3;
    ship.update(dt, time, curr.phase === 'fight' ? thrust : -0.6, curr.levels.spread);
    if (hurt && !calm) ship.visible = Math.floor(time * 15) % 2 === 0;

    const up = curr.shieldFor > 0;
    const ending = curr.shieldFor < 0.6 && !calm ? 0.55 + Math.sin(time * 26) * 0.4 : 1;
    shield.strength.value = approach(shield.strength.value, up ? ending : 0, 18, dt);
    shield.mesh.visible = shield.strength.value > 0.02;
    shield.mesh.position.set(x, y + bob, 0);
    shield.mesh.scale.setScalar(s.w * (1.22 + (1 - shield.strength.value) * 0.35));
    if (!calm) shield.mesh.rotation.set(time * 0.5, time * 0.8, 0);

    if (curr.hull > 30 && !over) return;
    smokeIn -= dt;
    if (smokeIn > 0 || ctx.phase === 'paused') return;
    smokeIn = 0.06;
    fx.burst(at.set(x - s.w * 0.4, ship.position.y + s.h * 0.2, 0.1), {
      count: 2,
      color: ['#4A4458', '#FF8A3D', '#6B6480'],
      speed: 0.8,
      life: 0.8,
      size: s.w * 0.32,
      toward: [-2.6, 0.9, 0],
      drag: 1.2,
    });
  }

  function drawBolts(list: readonly Shot[], alpha: number, edge: number): void {
    bolts.count = Math.min(list.length, MAX_BOLTS);
    const back = (1 - alpha) / 60;
    for (let i = 0; i < bolts.count; i++) {
      const b = list[i];
      if (!b) continue;
      const x = b.x - b.vx * back;
      spot.set(x, b.y - b.vy * back, 0);
      at.set(b.vx, b.vy, 0).normalize();
      turn.setFromUnitVectors(UP, at);
      const fade = clamp((edge - x) * 2.5, 0.05, 1);
      bolts.setMatrixAt(
        i,
        placed.compose(spot, turn, size.set(b.r * 1.15, b.r * 1.9, b.r * 1.15).multiplyScalar(fade)),
      );
    }
    bolts.instanceMatrix.needsUpdate = true;
  }

  function drawShots(list: readonly Shot[], alpha: number): void {
    shots.count = halos.count = Math.min(list.length, MAX_SHOTS);
    const back = (1 - alpha) / 60;
    for (let i = 0; i < shots.count; i++) {
      const b = list[i];
      if (!b) continue;
      spot.set(b.x - b.vx * back, b.y - b.vy * back, 0);
      const r = Math.max(0.085, b.r * 1.15);
      shots.setMatrixAt(i, placed.compose(spot, turn.identity(), size.setScalar(r)));
      turn.setFromAxisAngle(UP, time * 5 + i);
      halos.setMatrixAt(i, placed.compose(spot, turn, size.setScalar(r)));
    }
    shots.instanceMatrix.needsUpdate = halos.instanceMatrix.needsUpdate = true;
  }

  /** The dashed line from the boss to the ship, and a sight that closes in on the ship until the shot goes off. */
  function drawAim(boss: Boss | null, target: Vector3, shipSize: number): void {
    const aiming = boss !== null && boss.telegraph > 0;
    sight.visible = aiming;
    dashes.count = 0;
    if (!aiming) return;
    const charge = 1 - boss.telegraph / RULES.telegraph;
    const from = muzzle(boss);
    spot.set(from.x, from.y, 0.35);
    at.set(target.x, target.y, 0.35).sub(spot);
    const length = at.length();
    at.normalize();
    turn.setFromUnitVectors(UP, at);
    const gap = 0.62;
    const march = reducedMotion() ? 0 : (time * 5) % gap;
    dashes.count = Math.min(MAX_DASHES, Math.max(0, Math.ceil((length - 0.5) / gap)));
    const thick = 0.75 + charge * 0.75;
    for (let i = 0; i < dashes.count; i++) {
      const along = Math.min(length, i * gap + march);
      spot.set(from.x + at.x * along, from.y + at.y * along, 0.35);
      dashes.setMatrixAt(i, placed.compose(spot, turn, size.set(thick, 1, thick)));
    }
    dashes.instanceMatrix.needsUpdate = true;
    sight.position.set(target.x, target.y, 0.5);
    sight.rotation.z = reducedMotion() ? 0 : charge * 1.6;
    sight.scale.setScalar(shipSize * lerp(2.5, 1.25, smoothstep(0, 0.9, charge)));
  }

  function drawBoss(prev: State, curr: State, alpha: number, dt: number): void {
    const { boss } = curr;
    bosses.forEach((model, i) => {
      model.visible = boss?.kind === i || wreck?.model === model;
    });
    if (boss) {
      const model = bosses[boss.kind];
      if (!model) return;
      if (bossKind !== boss.kind) bossScale = 0;
      bossScale = Math.min(1, bossScale + dt * 1.6);
      const before = prev.boss ?? boss;
      const charge = boss.telegraph > 0 ? 1 - boss.telegraph / RULES.telegraph : 0;
      const shiver = reducedMotion() ? 0 : Math.sin(time * 60) * charge * 0.035;
      model.position.set(
        lerp(before.x, boss.x, alpha) + shiver * boss.size,
        lerp(before.y, boss.y, alpha),
        0,
      );
      model.rotation.set(0, 0, 0);
      model.scale.setScalar(boss.size * 1.06 * easeOutBack(bossScale, 0.8));
      model.animate(time, charge);
      model.blink(boss.flash > 0.05);
    }
    bossKind = boss?.kind ?? -1;
    if (!wreck) return;
    wreck.left -= dt;
    wreck.burstIn -= dt;
    const { model } = wreck;
    model.blink(false);
    model.position.y -= dt * (WRECK - wreck.left) * 3;
    model.rotation.z += dt * (reducedMotion() ? 0 : 0.8);
    model.scale.multiplyScalar(1 - dt * 0.9);
    if (wreck.burstIn <= 0) {
      wreck.burstIn = 0.13;
      const reach = model.scale.x * 0.6;
      spot.copy(model.position);
      spot.x += range(ctx.rng, -1, 1) * reach;
      explode(spot, reach, ['#FF8A3D', '#FFD36A', '#FF4757'], 14);
    }
    if (wreck.left <= 0) wreck = null;
  }

  function explode(where: Vector3, reach: number, color: string[], count: number): void {
    fx.burst(where, {
      count,
      color,
      speed: 2 + reach * 5,
      life: 0.6,
      size: 0.1 + reach * 0.12,
      spread: reach * 0.4,
      glow: 1,
    });
  }

  return {
    layout(state: State) {
      const { w, h } = state.field;
      // Ships are smaller on a phone. The stations have to stay smaller than them.
      space.recede(w < h ? 15 : 0);
      stage.shadowArea(at.set(w / 2, h / 2, 0).clone(), Math.max(w, h) * 0.6);
      if (ctx.phase === 'menu') {
        frameMenu(state);
        return;
      }
      box.min.set(0, 0, -0.3);
      box.max.set(w, h + 0.15, 0.3);
      // On a phone on its side the field fits between the pads, so it need not stop above them.
      const { insets, viewport } = stage;
      const tall = viewport.height - insets.top - EDGE;
      const between = (tall * w) / h < viewport.width - PAD * 2;
      stage.fit(box, at.set(-0.15, 0.09, 1), { bottom: between ? EDGE - insets.bottom : 0 });
    },

    render(prev: State, curr: State, alpha: number, dt: number) {
      const paused = ctx.phase === 'paused';
      if (!paused) time += dt;
      const cruising = curr.phase === 'fight' ? 3.4 + curr.wave * 0.12 : curr.phase === 'upgrade' ? 1.3 : 0.7;
      speed = approach(speed, cruising, 1.6, dt);
      space.update(paused ? 0 : dt, speed);
      if (ctx.phase === 'menu' && !reducedMotion()) frameMenu(curr);

      drawShip(prev, curr, alpha, dt);
      foes.sync(prev.enemies, curr.enemies, (foe, enemy, before) => {
        const x = lerp(before.x, enemy.x, alpha);
        foe.position.set(x, lerp(before.y, enemy.y, alpha), 0);
        // Enemies jump in at the right edge and fade out on the left, because wide windows show both.
        const arrive = easeOutBack(clamp(enemy.age * 3.2, 0, 1));
        foe.scale.setScalar(enemy.size * FOE_SCALE[enemy.kind] * arrive * smoothstep(-1, -0.25, x));
        foe.animate(time, enemy);
        foe.blink(enemy.flash > 0.04);
      });
      drawBoss(prev, curr, alpha, dt);
      drawBolts(curr.bolts, alpha, curr.field.w + 0.375);
      drawShots(curr.shots, alpha);
      drawAim(curr.boss, ship.position, curr.ship.w);
    },

    explode,

    /** A new run: nothing of the last one still burning, rolling or shaking. */
    reset() {
      wreck = null;
      roll = jolt = recoil = 0;
    },
    /** Lets the beaten boss tumble and burn instead of vanishing. */
    destroyBoss(model: number) {
      const beaten = bosses[model];
      if (beaten) wreck = { model: beaten, left: WRECK, burstIn: 0 };
    },
    victoryRoll() {
      roll = 1;
    },
    jolt() {
      jolt = 1;
    },
    recoil() {
      recoil = 1;
    },
  };
}
