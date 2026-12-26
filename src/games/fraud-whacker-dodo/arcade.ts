import { float, screenUV, texture, textureBicubicLevel } from 'three/tsl';
import {
  Color,
  Group,
  HalfFloatType,
  HemisphereLight,
  LinearMipmapLinearFilter,
  type MeshStandardNodeMaterial,
  PlaneGeometry,
  PointLight,
  RenderTarget,
  Scene,
} from 'three/webgpu';
import { drawnTexture } from '../../engine/labels.ts';
import { clay, ownClay } from '../../engine/materials.ts';
import { approach, clamp, TAU } from '../../engine/math.ts';
import { Dodo } from '../../engine/models/dodo.ts';
import { bake, cone, cylinder, part, roundedBox, sphere } from '../../engine/models/shapes.ts';
import { reducedMotion } from '../../engine/motion.ts';
import { createRng, pick, range } from '../../engine/rng.ts';
import type { Stage } from '../../engine/stage.ts';

const FLOOR = -4.4;
/** Height of the blurred picture in pixels, and how many times it is halved before it is shown. */
const LINES = 288;
const BLUR = 3;

const carpet = () =>
  drawnTexture('fw-carpet', 1024, 1024, (ctx, w) => {
    ctx.fillStyle = '#3A1730';
    ctx.fillRect(0, 0, w, w);
    const rng = createRng(11);
    for (let i = 0; i < 420; i++) {
      ctx.fillStyle = pick(rng, ['#7E3524', '#8C5A2A', '#5C2448', '#3A2C74']);
      ctx.save();
      ctx.translate(range(rng, 0, w), range(rng, 0, w));
      ctx.rotate(range(rng, 0, TAU));
      ctx.fillRect(0, 0, range(rng, 8, 30), range(rng, 6, 14));
      ctx.restore();
    }
  });

interface Glow {
  material: MeshStandardNodeMaterial;
  calm: Color;
  wild: Color;
  pace: number;
}

function machine(color: string, trim: string, screen: MeshStandardNodeMaterial): Group {
  const g = new Group();
  const paint = clay(color, { rough: 0.5 });
  part(roundedBox(2, 2.3, 1.7, 0.1), paint, { at: [0, 1.15, 0.1], shadow: false }, g);
  part(roundedBox(2, 3, 1.1, 0.1), paint, { at: [0, 3.2, -0.2], shadow: false }, g);
  part(
    roundedBox(1.9, 0.2, 0.9, 0.06),
    clay(trim),
    { at: [0, 2.36, 0.6], turn: [0.2, 0, 0], shadow: false },
    g,
  );
  part(roundedBox(1.6, 1.3, 0.1, 0.04), screen, { at: [0, 3.3, 0.36], turn: [-0.2, 0, 0], shadow: false }, g);
  part(roundedBox(1.9, 0.62, 0.3, 0.06), screen, { at: [0, 4.5, 0.42], shadow: false }, g);
  return g;
}

/**
 * The rest of the arcade. It is a scene of its own, drawn small with the game's camera and shown blurred
 * behind the cabinet, so it sits out of focus the way a photo of a small thing would have it.
 */
export function createArcade(stage: Stage) {
  const scene = new Scene();
  scene.background = new Color('#1E0D18');
  scene.environment = stage.scene.environment;
  scene.environmentIntensity = 0.12;

  const glows: Glow[] = ['#FF8A3C', '#FFC45A', '#4DB8C8', '#E5487A', '#8F6BE8'].map((color, i) => ({
    material: ownClay('#111111', { glow: color }),
    calm: new Color(color),
    wild: new Color(i % 2 ? '#FFB01F' : '#FF1F5A'),
    pace: 0.7 + i * 0.23,
  }));
  const screenOf = (i: number) => glows[i % glows.length]?.material ?? clay('#FFFFFF');
  const still = new Group();
  const rng = createRng(4);
  const paints = ['#7A2B34', '#2F3A6E', '#8A5524', '#4A2A66', '#23575C'];
  const stand = (x: number, z: number, turn: number, i: number) => {
    const cabinet = machine(pick(rng, paints), '#D8B070', screenOf(i));
    cabinet.position.set(x, FLOOR, z);
    cabinet.rotation.y = turn;
    still.add(cabinet);
  };
  for (let i = 0; i < 13; i++) stand((i - 6) * 2.7 + range(rng, -0.2, 0.2), -9.5, range(rng, -0.06, 0.06), i);
  for (let i = 0; i < 4; i++) {
    stand(-9.4, -5.2 + i * 2.9, TAU / 4 - 0.25, i + 2);
    stand(9.4, -5.2 + i * 2.9, -TAU / 4 + 0.25, i + 4);
  }
  const lamp = ownClay('#FFFFFF', { glow: '#FFC477', glowStrength: 5 });
  for (const [x, z] of [
    [-6.5, -4],
    [-2.4, -6.5],
    [2.8, -6],
    [6.8, -3.6],
  ] as const) {
    part(cylinder(0.03, 0.03, 4, 6), clay('#1C1D22'), { at: [x, 4.6, z], shadow: false }, still);
    part(cone(0.62, 0.5, 20), clay('#9C3A24'), { at: [x, 2.6, z], shadow: false }, still);
    part(sphere(0.26, 14), lamp, { at: [x, 2.35, z], shadow: false }, still);
  }
  part(
    roundedBox(6.6, 4.6, 6, 0.2),
    clay('#120810', { rough: 1 }),
    { at: [0, -2.4, -0.2], shadow: false },
    still,
  );
  scene.add(bake(still));

  part(
    new PlaneGeometry(44, 44),
    clay('#FFFFFF', { rough: 1, map: carpet() }),
    { at: [0, FLOOR, -2], turn: [-TAU / 4, 0, 0], shadow: false },
    scene,
  );
  part(new PlaneGeometry(60, 16), clay('#4A1E2C', { rough: 1 }), { at: [0, 2, -11.4], shadow: false }, scene);

  const visitors = [
    { body: '#FF9F5A', at: [-5.6, -7], turn: 0.6 },
    { body: '#6FC7E8', at: [5.2, -7.2], turn: 2.4 },
  ].map(({ body, at, turn }) => {
    const dodo = new Dodo({ body, belly: '#FFE9CF' });
    dodo.position.set(at[0] ?? 0, FLOOR, at[1] ?? 0);
    dodo.rotation.y = turn;
    dodo.scale.setScalar(1.7);
    dodo.pose = 'cheer';
    dodo.pace = 0.9 + turn * 0.2;
    scene.add(dodo);
    return dodo;
  });

  const ambient = new HemisphereLight('#FFB787', '#4A1E3C', 1);
  const left = new PointLight('#FF9A4A', 60, 0, 1.8);
  left.position.set(-6, 1.5, -3.5);
  const right = new PointLight('#FF9A4A', 60, 0, 1.8);
  right.position.set(6, 1.5, -3.5);
  scene.add(ambient, left, right);

  const target = new RenderTarget(512, LINES, {
    type: HalfFloatType,
    generateMipmaps: true,
    minFilter: LinearMipmapLinearFilter,
  });
  stage.scene.backgroundNode = textureBicubicLevel(texture(target.texture, screenUV), float(BLUR));

  const calm = { ambient: new Color('#FFB787'), lamp: new Color('#FF9A4A') };
  const wild = [new Color('#FF2E63'), new Color('#FF7A1F')] as const;
  const slid = { x: 0, y: 0 };
  let time = 0;

  return {
    layout() {
      const { width, height } = stage.viewport;
      // The first layout can run before the page has a height.
      target.setSize(Math.round(LINES * clamp(width / height, 0.3, 4)), LINES);
    },

    /** `heat` is 0 in normal play and 1 in a frenzy. */
    render(dt: number, heat: number): void {
      const moving = !reducedMotion();
      if (moving) time += dt * (1 + heat * 1.6);
      ambient.color.lerpColors(calm.ambient, wild[0], heat);
      ambient.intensity = 1 + heat * 0.8;
      left.color.lerpColors(calm.lamp, wild[0], heat);
      right.color.lerpColors(calm.lamp, wild[1], heat);
      const sweep = moving ? Math.sin(time * 3) * heat : 0;
      left.intensity = 60 + heat * 120 + sweep * 80;
      right.intensity = 60 + heat * 120 - sweep * 80;
      for (const { material, calm, wild, pace } of glows) {
        const beat = Math.sin(time * pace * (2 + heat * 3)) * (0.15 + heat * 0.2);
        material.emissive.lerpColors(calm, wild, heat);
        material.emissiveIntensity = (0.55 + heat * 0.9) * (0.85 + beat);
      }
      if (moving) for (const dodo of visitors) dodo.update(dt);

      const { camera, renderer, slide, viewport } = stage;
      slid.x = approach(slid.x, slide.x, 5, dt);
      slid.y = approach(slid.y, slide.y, 5, dt);
      const { width, height } = viewport;
      camera.setViewOffset(width, height, -slid.x, -slid.y, width, height);
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      camera.clearViewOffset();
    },
  };
}
