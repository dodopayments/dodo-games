import { atan, color, float, step as over, positionLocal, uniform } from 'three/tsl';
import {
  Group,
  LatheGeometry,
  MeshStandardNodeMaterial,
  RingGeometry,
  SplineCurve,
  Vector2,
  Vector3,
} from 'three/webgpu';
import { labelTexture } from '../../engine/labels.ts';
import { clay } from '../../engine/materials.ts';
import { easeOutBack, TAU } from '../../engine/math.ts';
import { shield } from '../../engine/models/props.ts';
import { bake, capsule, cylinder, group, part, sphere, torus } from '../../engine/models/shapes.ts';
import { reducedMotion } from '../../engine/motion.ts';
import { cellX, cellZ } from './ground.ts';
import { type Item, RULES, type State } from './sim.ts';

/** Apple outline, from the bottom dimple to the top one, turned round its stem. */
const fruit = () =>
  new LatheGeometry(
    new SplineCurve(
      [
        [0, 0.07],
        [0.16, 0.01],
        [0.32, 0.09],
        [0.45, 0.34],
        [0.44, 0.55],
        [0.31, 0.72],
        [0.13, 0.7],
        [0, 0.58],
      ].map(([x, y]) => new Vector2(x, y)),
    ).getPoints(26),
    30,
  );

/** An apple with a price sticker on the side that faces the camera. */
function apple(skin: string, metal: number, glow = 0): Group {
  const g = new Group();
  const flesh = clay(skin, { rough: metal ? 0.22 : 0.34, metal, glow: skin, glowStrength: glow });
  part(fruit(), flesh, {}, g);
  part(capsule(0.035, 0.16), clay('#6B4226'), { at: [0.02, 0.74, -0.02], turn: [0, 0, -0.25] }, g);
  part(
    sphere(0.14, 14),
    clay('#3F9142', { rough: 0.5 }),
    { at: [0.18, 0.82, -0.04], turn: [0, 0.3, 0.35], scale: [1.35, 0.3, 0.75] },
    g,
  );
  const print = labelTexture('$', {
    color: '#1A1A1A',
    background: '#FFFFFF',
    width: 128,
    height: 128,
    size: 104,
  });
  const paper = clay('#FFFFFF', { rough: 0.6 });
  const front = group([0, 0.64, 0.4], g);
  front.rotation.x = 0.8;
  part(
    cylinder(0.23, 0.23, 0.05, 28),
    [paper, clay('#FFFFFF', { rough: 0.6, map: print }), paper],
    { turn: [0, Math.PI / 2, 0], shadow: false },
    front,
  );
  return bake(g);
}

/** The ring around a golden payment that runs out with its time. */
function countdown() {
  const left = uniform(1);
  const ring = (fill: string, dim: boolean) => {
    const material = new MeshStandardNodeMaterial({ color: fill, roughness: 0.6, transparent: true });
    const angle = atan(positionLocal.x.negate(), positionLocal.y.negate()).div(TAU).add(0.5);
    if (!dim) {
      material.emissiveNode = color(fill).mul(0.55);
      material.opacityNode = over(angle, left);
    } else material.opacityNode = float(0.75);
    return material;
  };
  const g = new Group();
  const flat: [number, number, number] = [-Math.PI / 2, 0, 0];
  part(
    new RingGeometry(0.62, 0.84, 48),
    ring('#3A2600', true),
    { at: [0, 0.03, 0], turn: flat, shadow: false },
    g,
  );
  part(
    new RingGeometry(0.65, 0.81, 48),
    ring('#FFC928', false),
    { at: [0, 0.05, 0], turn: flat, shadow: false },
    g,
  );
  return { ring: g, left };
}

interface Prop {
  model: Group;
  /** The item it stands for, and how long it has been out. */
  id: number;
  age: number;
}

export function createPickups() {
  const world = new Group();
  const prop = (model: Group): Prop => {
    model.visible = false;
    world.add(model);
    return { model, id: 0, age: 0 };
  };
  const food = prop(apple('#F0303C', 0));
  const golden = prop(apple('#FFB800', 0.55, 0.22));
  golden.model.scale.setScalar(1.15);

  const badge = new Group();
  const crest = shield('#2F80FF');
  crest.position.y = 0.52;
  crest.rotation.x = -0.6;
  crest.scale.setScalar(0.92);
  part(
    torus(0.4, 0.05),
    clay('#4DA3FF', { glow: '#4DA3FF', glowStrength: 1 }),
    { at: [0, 0.05, 0], turn: [Math.PI / 2, 0, 0], shadow: false },
    badge,
  );
  badge.add(crest);
  const guard = prop(badge);

  const { ring, left } = countdown();
  ring.visible = false;
  world.add(ring);
  const at = new Vector3();
  let time = 0;

  function show(thing: Prop, item: Item | null, dt: number, size: number): number {
    thing.model.visible = item !== null;
    if (!item) return 0;
    if (thing.id !== item.id) {
      thing.id = item.id;
      thing.age = 0;
    }
    thing.age += dt;
    const grown = reducedMotion() ? 1 : easeOutBack(Math.min(1, thing.age / 0.38), 2.4);
    thing.model.position.set(cellX(item.x), 0, cellZ(item.y));
    thing.model.scale.setScalar(Math.max(0.01, grown) * size);
    return grown;
  }

  return {
    group: world,

    update(state: State, dt: number) {
      if (!reducedMotion()) time += dt;
      show(food, state.food, dt, 1);
      food.model.rotation.z = Math.sin(time * 3) * 0.07;
      food.model.position.y = Math.abs(Math.sin(time * 3)) * 0.05;

      const grown = show(golden, state.golden, dt, 1.18);
      golden.model.position.y = 0.12 + Math.sin(time * 4.4) * 0.07;
      golden.model.rotation.y = Math.sin(time * 2.2) * 0.35;
      ring.visible = state.golden !== null;
      if (state.golden) {
        const { stay } = state.golden;
        left.value = stay / RULES.goldenStay;
        const hurry = stay < 2 && !reducedMotion() ? Math.sin(time * 16) * 0.06 : 0;
        ring.position.copy(at.set(golden.model.position.x, 0, golden.model.position.z));
        ring.scale.setScalar(Math.max(0.01, grown) * (1 + hurry));
      }

      show(guard, state.shieldItem, dt, 1);
      crest.position.y = 0.52 + Math.sin(time * 3.2) * 0.06;
      crest.rotation.y = Math.sin(time * 1.8) * 0.5;
    },
  };
}
