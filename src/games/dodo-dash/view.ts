import { color, mix, mx_noise_float, positionWorld, smoothstep, uniform, vec3 } from 'three/tsl';
import {
  Color,
  Group,
  InstancedMesh,
  Matrix4,
  type MeshStandardNodeMaterial,
  type Object3D,
  PlaneGeometry,
  Vector3,
} from 'three/webgpu';
import { labelTexture } from '../../engine/labels.ts';
import { clay, INK, LIME, ownClay } from '../../engine/materials.ts';
import { approach, clamp, smoothstep as ease, lerp, TAU } from '../../engine/math.ts';
import { Dodo } from '../../engine/models/dodo.ts';
import { coin, magnet } from '../../engine/models/props.ts';
import {
  bake,
  capsule,
  cylinder,
  group,
  part,
  roundedBox,
  sphere,
  torus,
} from '../../engine/models/shapes.ts';
import { Pool } from '../../engine/pool.ts';
import { createRng, type Rng, random, range } from '../../engine/rng.ts';
import type { GameContext } from '../../engine/runtime.ts';
import { createCamera } from './camera.ts';
import { DODO_H, DODO_W, type Obstacle, type Pickup, RULES, type State } from './sim.ts';

const ROCK = ['#D9713F', '#C45A33', '#E8935A', '#A94A2E'] as const;
const DAY_METRES = 900;
/** Length of the repeating stretch of canyon. */
const CHUNK = 130;
/** Length of the repeating belt of clouds. */
const CLOUD_GAP = 21;
const CLOUDS = 9;
/** The model stands this much taller than the box the rules use. Invoices fly higher by it, so a miss looks like one. */
const HEADROOM = 0.2;
/** Height of the point the dodo tumbles around after a crash. */
const MIDDLE = 0.6;

/** Sky, fog and light at four times of day, blended by distance run. */
const HOURS = [
  { at: 0, top: '#5FA8E8', bottom: '#FFD9A0', sun: '#FFE0AE', power: 3.1, fill: 0.95 },
  { at: 0.2, top: '#3D9BEF', bottom: '#CFEBFF', sun: '#FFF6E2', power: 3.5, fill: 1.15 },
  { at: 0.42, top: '#5A4AA0', bottom: '#FF9358', sun: '#FF9A5A', power: 2.9, fill: 0.8 },
  { at: 0.56, top: '#0C1236', bottom: '#46407E', sun: '#8FA8FF', power: 1.3, fill: 0.55 },
  { at: 0.86, top: '#141B47', bottom: '#5B4F95', sun: '#9DB4FF', power: 1.4, fill: 0.6 },
  { at: 1, top: '#5FA8E8', bottom: '#FFD9A0', sun: '#FFE0AE', power: 3.1, fill: 0.95 },
].map((h) => ({ ...h, top: new Color(h.top), bottom: new Color(h.bottom), sun: new Color(h.sun) }));

/** Stacked sandstone slabs, wider at the foot, the way desert buttes weather. */
function butte(rng: Rng, height: number): Group {
  const g = new Group();
  const layers = 3 + Math.floor(random(rng) * 3);
  let radius = height * range(rng, 0.42, 0.8);
  let y = -0.4;
  for (let i = 0; i < layers; i++) {
    const h = (height / layers) * range(rng, 0.8, 1.25);
    const rock = clay(ROCK[Math.floor(random(rng) * ROCK.length)] ?? ROCK[0], { rough: 0.95, flat: true });
    const sides = 7 + Math.floor(random(rng) * 4);
    const slab = part(
      cylinder(1, 1.13, 1, sides),
      rock,
      { at: [range(rng, -0.05, 0.05) * radius, y + h / 2, 0] },
      g,
    );
    slab.scale.set(radius, h, radius * range(rng, 0.65, 0.95));
    slab.rotation.y = random(rng) * TAU;
    y += h * 0.97;
    radius *= range(rng, 0.74, 0.94);
  }
  return g;
}

function saguaro(rng: Rng, bodyColor: string, height: number): Group {
  const g = new Group();
  const skin = clay(bodyColor, { rough: 0.8 });
  const width = height * 0.11 + 0.05;
  part(capsule(1, 2), skin, { at: [0, height / 2, 0], scale: [width, height / 4, width] }, g);
  for (const side of [-1, 1]) {
    if (random(rng) < 0.2) continue;
    const at = height * range(rng, 0.35, 0.6);
    const arm = width * 0.72;
    part(
      capsule(1, 2),
      skin,
      { at: [side * width * 1.6, at, 0], turn: [0, 0, Math.PI / 2], scale: [arm, width * 0.7, arm] },
      g,
    );
    part(
      capsule(1, 2),
      skin,
      { at: [side * width * 2.5, at + height * 0.14, 0], scale: [arm, height * 0.08, arm] },
      g,
    );
  }
  return g;
}

/** One stretch of scenery, melted down to a few meshes and repeated as the dodo runs. */
function canyon(): Group {
  const rng = createRng(20251128);
  const g = new Group();
  const along = (z: number, gap: [number, number], make: () => Object3D) => {
    for (let x = random(rng) * gap[0]; x < CHUNK; x += range(rng, gap[0], gap[1])) {
      const thing = make();
      thing.position.x = x;
      thing.position.z = z + range(rng, -1, 1) * Math.abs(z) * 0.16;
      thing.rotation.y = random(rng) * TAU;
      g.add(thing);
    }
  };
  along(-64, [13, 34], () => butte(rng, range(rng, 8, 19)));
  along(-38, [20, 46], () => butte(rng, range(rng, 4, 9)));
  along(-19, [24, 52], () => butte(rng, range(rng, 1.4, 3)));
  along(-11, [5, 12], () => saguaro(rng, '#4E8B57', range(rng, 1.4, 3.2)));
  along(-5.5, [6, 13], () => saguaro(rng, '#5D9C62', range(rng, 0.8, 1.7)));
  const pebble = () => {
    const size = range(rng, 0.12, 0.42);
    return part(sphere(1, 7), clay(ROCK[2], { rough: 0.95, flat: true }), {
      scale: [size * 1.3, size, size],
    });
  };
  along(-3.4, [1.4, 4], pebble);
  along(3.1, [2, 7], pebble);
  const tuft = () => {
    const bush = new Group();
    for (let i = 0; i < 5; i++) {
      const lean = range(rng, -0.5, 0.5);
      part(
        capsule(0.035, 0.36),
        clay('#C7B65A', { rough: 0.9 }),
        { at: [lean * 0.3, 0.17, i * 0.05 - 0.1], turn: [0, 0, -lean] },
        bush,
      );
    }
    return bush;
  };
  along(-2.3, [3, 8], tuft);
  along(2.5, [5, 11], tuft);
  return bake(g);
}

/** Red so it reads as danger among the green ones. Child 0 is the trunk and child 1 the arms: only the trunk stretches. */
function cactusObstacle(): Group {
  const g = new Group();
  const skin = clay('#FF4757', { rough: 0.6 });
  const rib = clay('#C9283F', { rough: 0.7 });
  const trunk = new Group();
  part(capsule(0.29, 1), skin, { at: [0, 0.5, 0], scale: [1, 0.633, 1] }, trunk);
  for (let i = 0; i < 7; i++) {
    const angle = (i / 7) * TAU + 0.2;
    const at: [number, number, number] = [Math.sin(angle) * 0.275, 0.48, Math.cos(angle) * 0.275];
    part(roundedBox(0.05, 0.8, 0.05, 0.02, 1), rib, { at, turn: [0, angle, 0] }, trunk);
  }
  const arms = new Group();
  for (const side of [-1, 1]) {
    const y = side * 0.12;
    part(capsule(0.13, 0.26), skin, { at: [side * 0.36, y, 0], turn: [0, 0, Math.PI / 2] }, arms);
    part(capsule(0.13, 0.42), skin, { at: [side * 0.52, y + 0.26, 0] }, arms);
  }
  const flower = clay('#FFD766', { rough: 0.5 });
  for (const [x, y] of [
    [-0.52, 0.52],
    [0.52, 0.76],
  ] as const) {
    part(sphere(0.09, 10), flower, { at: [x, y, 0] }, arms);
  }
  g.add(bake(trunk), bake(arms));
  return g;
}

function boulderObstacle(): Group {
  const g = new Group();
  const stone = clay('#8E93A1', { rough: 0.95, flat: true });
  part(sphere(0.5, 9), stone, {}, g);
  const plate = clay('#FFFFFF', {
    map: labelTexture('CHARGEBACK', {
      color: '#FFFFFF',
      background: '#FF4757',
      width: 512,
      height: 128,
      size: 84,
    }),
    rough: 0.6,
  });
  part(roundedBox(0.8, 0.2, 0.08, 0.03, 2), plate, { at: [0, 0, 0.46] }, g);
  return bake(g);
}

/** An envelope on paper wings. The wings are children 0 and 1 so the view can flap them. */
function invoiceObstacle(): Group {
  const g = new Group();
  for (const side of [-1, 1]) {
    const wing = group([0.05, 0.3, side * 0.13], g);
    part(
      roundedBox(0.46, 0.04, 0.75, 0.018, 2),
      clay('#BFDBFF', { rough: 0.8 }),
      { at: [0, 0, side * 0.36] },
      wing,
    );
  }
  const body = new Group();
  part(roundedBox(1.1, 0.68, 0.3, 0.06), clay('#F4F8FF', { rough: 0.8 }), {}, body);
  const stamp = clay('#FFFFFF', {
    map: labelTexture('INVOICE', {
      color: '#FFFFFF',
      background: '#2F80FF',
      width: 512,
      height: 160,
      size: 110,
    }),
  });
  part(roundedBox(0.96, 0.26, 0.03, 0.01, 1), stamp, { at: [0, 0.12, 0.15], shadow: false }, body);
  for (const [y, w] of [
    [-0.1, 0.8],
    [-0.21, 0.55],
  ] as const) {
    part(
      roundedBox(w, 0.05, 0.02, 0.008, 1),
      clay('#A9BBD6'),
      { at: [w / 2 - 0.44, y, 0.15], shadow: false },
      body,
    );
  }
  g.add(bake(body));
  return g;
}

function milestoneArch(): { arch: Group; sign: MeshStandardNodeMaterial } {
  const arch = new Group();
  const post = clay('#F7F7F2', { rough: 0.6 });
  for (const z of [-2.2, 2.2]) part(cylinder(0.13, 0.16, 6.4, 14), post, { at: [0, 3.2, z] }, arch);
  const sign = ownClay('#FFFFFF', { rough: 0.6, map: labelTexture('500 m') });
  part(roundedBox(0.24, 1.3, 4.9, 0.1), clay(INK), { at: [0, 5.9, 0] }, arch);
  part(roundedBox(0.03, 1, 4.4, 0.01, 1), sign, { at: [-0.13, 5.9, 0], shadow: false }, arch);
  arch.visible = false;
  return { arch, sign };
}

export function createView(ctx: GameContext) {
  const { stage, fx } = ctx;
  const camera = createCamera(ctx);
  const world = group([0, 0, 0], stage.scene);

  const travelled = uniform(0);
  const sand = ownClay('#FFFFFF', { rough: 1 });
  const ground = vec3(positionWorld.x.add(travelled), positionWorld.z, 0);
  const grain = mx_noise_float(ground.mul(0.22))
    .mul(0.5)
    .add(mx_noise_float(ground.mul(1.7)).mul(0.22))
    .add(0.5);
  const track = smoothstep(1.75, 1.45, positionWorld.z.abs().add(mx_noise_float(ground.mul(0.9)).mul(0.22)));
  sand.colorNode = mix(
    mix(color('#E39A5B'), color('#F6C785'), grain),
    mix(color('#C97B45'), color('#DB9259'), grain),
    track,
  );
  const floor = part(
    new PlaneGeometry(320, 150),
    sand,
    { at: [40, 0, -52], turn: [-Math.PI / 2, 0, 0] },
    world,
  );
  floor.castShadow = false;

  const stretch = canyon();
  const stretches = [stretch, stretch.clone(), stretch.clone()];
  world.add(...stretches);

  const clouds = new Group();
  const puff = clay('#FFFFFF', { rough: 1 });
  const cloudRng = createRng(7);
  for (let i = 0; i < CLOUDS; i++) {
    const cloud = group([i * CLOUD_GAP - 50, range(cloudRng, 17, 31), range(cloudRng, -74, -58)], clouds);
    for (let k = 0; k < 4; k++) {
      const size = range(cloudRng, 1.4, 2.9);
      part(
        sphere(1, 14),
        puff,
        { at: [k * 2.3 - 3.4, 0, 0], scale: [size * 1.3, size * 0.7, size], shadow: false },
        cloud,
      );
    }
  }
  const belt = bake(clouds);
  const nextBelt = belt.clone();
  nextBelt.position.x = CLOUDS * CLOUD_GAP;
  const softClouds = new Group();
  softClouds.add(belt, nextBelt);

  /** Everything far enough away to stay put in the picture when the camera is set up differently. */
  const heavens = group([0, 0, 0], world);
  heavens.add(softClouds);

  const sunDisc = ownClay('#FFE7A3', { glow: '#FFD27A', glowStrength: 1.5 });
  const moonDisc = ownClay('#E8EEFF', { glow: '#C9D6FF', glowStrength: 0.7 });
  sunDisc.fog = moonDisc.fog = false;
  const sunBall = part(sphere(4.2, 32), sunDisc, { shadow: false }, heavens);
  const moonBall = part(sphere(3, 32), moonDisc, { shadow: false }, heavens);
  const starLight = ownClay('#FFFFFF', { glow: '#FFFFFF', glowStrength: 1.4 });
  starLight.fog = false;
  const stars = new InstancedMesh(sphere(0.16, 6), starLight, 130);
  const starRng = createRng(3);
  const placed = new Matrix4();
  for (let i = 0; i < stars.count; i++) {
    const size = range(starRng, 0.5, 1.5);
    placed.makeScale(size, size, size).setPosition(range(starRng, -70, 90), range(starRng, 12, 62), -96);
    stars.setMatrixAt(i, placed);
  }
  stars.frustumCulled = false;
  heavens.add(stars);

  const dodo = new Dodo();
  dodo.scale.setScalar(0.74);
  world.add(dodo);
  const aura = part(
    torus(0.62, 0.035),
    clay(LIME, { glow: LIME, glowStrength: 1.4 }),
    { shadow: false },
    world,
  );
  const pull = part(
    torus(0.85, 0.03),
    clay('#FFB020', { glow: '#FFB020', glowStrength: 1.4 }),
    { shadow: false },
    world,
  );

  const coinModel = bake(coin());
  const magnetModel = bake(magnet());
  const boulderModel = boulderObstacle();
  const obstacles = new Pool<Obstacle, Group>(
    (o) =>
      o.kind === 'cactus'
        ? cactusObstacle()
        : o.kind === 'boulder'
          ? boulderModel.clone()
          : invoiceObstacle(),
    (o) => o.kind,
  );
  const pickups = new Pool<Pickup, Group>(
    (p) => {
      const g = new Group();
      g.add((p.magnet ? magnetModel : coinModel).clone());
      return g;
    },
    (p) => (p.magnet ? 'magnet' : 'coin'),
  );
  world.add(obstacles, pickups);
  const { arch, sign } = milestoneArch();
  world.add(arch);

  const at = new Vector3();
  /** Middle of the ground the shadows are drawn on. */
  const lit = new Vector3();
  const born = new WeakMap<Group, { id: number; at: number }>();
  const skyTop = new Color();
  const skyBottom = new Color();
  let time = 0;
  let dustIn = 0;
  let signShows = 0;
  let thrown = 0;

  function daylight(distance: number, width: number): void {
    const hour = (distance / DAY_METRES) % 1;
    const next = Math.max(
      1,
      HOURS.findIndex((h) => h.at > hour),
    );
    const a = HOURS[next - 1] ?? HOURS[0];
    const b = HOURS[next] ?? HOURS[0];
    if (!a || !b) return;
    const t = ease(0, 1, (hour - a.at) / Math.max(0.001, b.at - a.at));
    stage.setSky(skyTop.lerpColors(a.top, b.top, t), skyBottom.lerpColors(a.bottom, b.bottom, t));
    stage.scene.fog?.color.copy(skyBottom);
    stage.sun.color.lerpColors(a.sun, b.sun, t);
    stage.sun.intensity = lerp(a.power, b.power, t);
    stage.scene.environmentIntensity = lerp(a.fill, b.fill, t) * 0.38;
    stage.setAmbient(skyTop, lerp(a.fill, b.fill, t));

    // Both start and finish below the ground, so neither is ever switched on or off in view.
    const day = ((hour + 0.08) % 1) / 0.6;
    sunBall.visible = day < 1;
    sunBall.position.set(lerp(-16, width + 26, day), Math.sin(day * Math.PI) * 33 - 5, -88);
    const night = (hour - 0.5) / 0.5;
    moonBall.visible = night > 0;
    moonBall.position.set(lerp(-10, width + 18, night), Math.sin(night * Math.PI) * 32 - 4, -90);
    const dark = ease(0.46, 0.58, hour) * (1 - ease(0.88, 0.98, hour));
    stars.visible = dark > 0.02;
    starLight.emissiveIntensity = dark * 1.5;
    starLight.color.setScalar(dark);
    // One light plays both. Shadows fade out while it swings from the setting one to the rising one.
    const moonlit = ease(0.48, 0.54, hour) * (1 - ease(0.92, 0.98, hour));
    const angle = lerp(lerp(-0.9, 0.85, day), lerp(-0.6, 0.6, night), moonlit);
    stage.sun.shadow.intensity = Math.abs(moonlit * 2 - 1);
    stage.sun.target.position.copy(lit);
    stage.sun.position.set(lit.x + Math.sin(angle) * 20, 24, lit.z + 15);
  }

  return {
    layout(state: State) {
      camera.layout(state);
      const { w } = state.field;
      lit.set(w / 2 + camera.turned * 6, 1.5, -5);
      stage.shadowArea(lit, Math.max(14, w));
    },

    render(prev: State, curr: State, alpha: number, dt: number) {
      time += dt;
      const { dodo: d } = curr;
      const scroll = lerp(prev.scroll, curr.scroll, alpha);
      const running = curr.phase === 'run' && ctx.phase !== 'paused';
      travelled.value = scroll;
      stretches.forEach((chunk, i) => {
        chunk.position.x = (i - 1) * CHUNK - (scroll % CHUNK);
      });
      softClouds.position.x = -((time * 0.5 + scroll * 0.02) % (CLOUDS * CLOUD_GAP));
      heavens.position.x = approach(heavens.position.x, camera.turned * 90, 4.5, dt);
      daylight(curr.distance, curr.field.w);
      camera.follow(curr);

      const y = lerp(prev.dodo.y, d.y, alpha);
      dodo.pose = curr.phase === 'crashed' ? 'hit' : d.ducking ? 'duck' : d.grounded ? 'run' : 'fly';
      dodo.pace = d.grounded ? 2.6 + curr.speed * 2 : 2.2;
      if (curr.phase === 'run') dodo.rotation.z = thrown = 0;
      else {
        dodo.rotation.z = d.grounded ? approach(dodo.rotation.z, -TAU, 9, dt) : dodo.rotation.z - dt * 5.5;
        const hit = curr.obstacles.find((o) => o.x < d.x + DODO_W && o.x + o.w > d.x);
        if (hit) {
          const ahead = hit.x + hit.w / 2 > d.x + DODO_W / 2;
          const clear = ahead ? hit.x - DODO_W - d.x - 0.2 : hit.x + hit.w - d.x + 0.2;
          thrown = approach(thrown, clear, 7, dt);
        }
      }
      const { z: turn } = dodo.rotation;
      dodo.position.set(
        d.x + DODO_W / 2 + thrown + Math.sin(turn) * MIDDLE,
        y + (1 - Math.cos(turn)) * MIDDLE,
        0,
      );
      dodo.update(running || curr.phase === 'crashed' ? dt : 0);

      aura.visible = curr.doubleJump && curr.phase === 'run';
      aura.position.set(dodo.position.x, y + d.h / 2, 0);
      aura.rotation.set(Math.PI / 2 + Math.sin(time * 2.4) * 0.35, Math.cos(time * 2.4) * 0.35, 0);
      pull.visible = curr.magnet > 0 && curr.phase === 'run';
      pull.position.copy(aura.position);
      pull.scale.setScalar(1 + ((time * 1.6) % 1) * 1.2);

      obstacles.sync(prev.obstacles, curr.obstacles, (object, o, before) => {
        const x = lerp(before.x, o.x, alpha) + o.w / 2;
        const size = camera.early ? clamp((curr.field.w + 0.25 - o.x) / 1.2, 0.02, 1) : 1;
        if (o.kind === 'cactus') {
          object.position.set(x, 0, 0);
          object.scale.setScalar(size);
          object.children[0]?.scale.set(1, o.h, 1);
          object.children[1]?.position.setY(o.h * 0.5);
        } else if (o.kind === 'boulder') {
          object.position.set(x, (o.h / 2) * size, 0);
          object.scale.setScalar(o.h * size);
          object.rotation.z = -x / (o.h / 2);
        } else {
          object.position.set(x, o.y + o.h / 2 + HEADROOM + Math.sin(time * 5 + o.id) * 0.04, 0);
          const flap = 0.55 + Math.sin(time * 16 + o.id) * 0.55;
          for (const [i, wing] of object.children.entries())
            if (i < 2) wing.rotation.x = i === 0 ? flap : -flap;
          object.rotation.z = Math.sin(time * 3 + o.id) * 0.06;
          object.scale.setScalar(size);
        }
      });
      pickups.sync(prev.pickups, curr.pickups, (object, p, before) => {
        object.position.set(
          lerp(before.x, p.x, alpha),
          lerp(before.y, p.y, alpha) + Math.sin(time * 4 + p.id) * 0.05,
          0,
        );
        object.rotation.y = time * 3 + p.id * 0.35;
        // Coins around an obstacle start ahead of it, already in view.
        let birth = born.get(object);
        if (birth?.id !== p.id) {
          birth = { id: p.id, at: time };
          born.set(object, birth);
        }
        object.scale.setScalar((p.magnet ? 0.8 : 0.62) * Math.max(0.02, ease(0, 0.2, time - birth.at)));
      });

      const next = Math.ceil((curr.distance - 6) / RULES.milestone) * RULES.milestone;
      arch.visible = next > 0;
      arch.position.x = d.x + ((next - curr.distance) * curr.field.w) / RULES.metres;
      if (arch.visible && next !== signShows) {
        signShows = next;
        sign.map = labelTexture(`${next} m`, {
          color: INK,
          background: LIME,
          width: 512,
          height: 128,
          size: 96,
        });
        sign.needsUpdate = true;
      }

      dustIn -= dt;
      if (running && d.grounded && dustIn <= 0) {
        dustIn = 0.07;
        at.set(d.x + 0.2, 0.08, 0);
        fx.burst(at, {
          count: 1,
          color: '#F3CE98',
          speed: 0.8,
          life: 0.5,
          size: 0.2,
          toward: [-3, 0.9, 0],
          drag: 2,
        });
      }
    },

    /** World position of the middle of the dodo. */
    dodoAt: (state: State) => at.set(state.dodo.x + DODO_W / 2, state.dodo.y + DODO_H / 2, 0).clone(),
    bounce: (amount: number) => dodo.bounce(amount),
  };
}
