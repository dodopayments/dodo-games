import {
  luminance,
  mix,
  positionWorld,
  smoothstep,
  texture,
  color as tslColor,
  uniform,
  uv,
  vec3,
} from 'three/tsl';
import {
  CylinderGeometry,
  DoubleSide,
  Group,
  LatheGeometry,
  MeshBasicNodeMaterial,
  PlaneGeometry,
  PointLight,
  Vector2,
} from 'three/webgpu';
import { drawnTexture } from '../../engine/labels.ts';
import { clay, ownClay } from '../../engine/materials.ts';
import { approach } from '../../engine/math.ts';
import { Dodo, type DodoPose } from '../../engine/models/dodo.ts';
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
import { reducedMotion } from '../../engine/motion.ts';
import { createRng, int, pick, type Rng, range } from '../../engine/rng.ts';
import { brass, wood } from './cabinet.ts';

/** Top of the counter everything stands on. */
const COUNTER = -1.24;
const LAMP_X = -10.6;
const LAMP_LIGHT = 95;

const SPINES = ['#6E2323', '#7E3020', '#24344F', '#1F4434', '#8A5F35', '#5A3A6B', '#A07A33', '#C7B086'];
const LEATHERS = ['#7A2626', '#23395C', '#21503A', '#8F5F2C'];

/** Shelves of ledgers and one tall window at dusk, drawn small and enlarged so they stay out of focus. */
const backdrop = () =>
  drawnTexture('ledger-room', 640, 360, (ctx, w, h) => {
    const sharp = document.createElement('canvas');
    sharp.width = 1280;
    sharp.height = 720;
    const paint = sharp.getContext('2d');
    const small = document.createElement('canvas');
    small.width = 176;
    small.height = 99;
    const reduce = small.getContext('2d');
    if (!paint || !reduce) return;
    paintShelves(paint, createRng(9));
    paintWindow(paint, 806, 262, 128, 250);
    for (const target of [reduce, ctx]) {
      target.imageSmoothingEnabled = true;
      target.imageSmoothingQuality = 'high';
    }
    reduce.drawImage(sharp, 0, 0, small.width, small.height);
    reduce.globalAlpha = 0.4;
    for (const [dx, dy] of [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ] as const) {
      reduce.drawImage(small, dx, dy);
    }
    ctx.drawImage(small, 0, 0, w, h);
  });

function paintShelves(ctx: CanvasRenderingContext2D, rng: Rng): void {
  ctx.fillStyle = '#1E0E08';
  ctx.fillRect(0, 0, 1280, 720);
  const bay = 160;
  const shelf = 64;
  for (let left = 0; left < 1280; left += bay) {
    for (let top = 0; top < 720; top += shelf) {
      let x = left + 14;
      while (x < left + bay - 14) {
        const thick = range(rng, 7, 15);
        const tall = range(rng, 38, 50);
        if (int(rng, 12) === 0) x += range(rng, 8, 26);
        ctx.fillStyle = pick(rng, SPINES);
        ctx.fillRect(x, top + 54 - tall, Math.min(thick, left + bay - 12 - x), tall);
        ctx.fillStyle = 'rgba(240, 200, 110, .55)';
        ctx.fillRect(x + 1, top + 54 - tall * 0.8, thick - 3, 2.5);
        ctx.fillRect(x + 1, top + 54 - tall * 0.25, thick - 3, 2.5);
        x += thick + 1;
      }
      ctx.fillStyle = '#6B3A1E';
      ctx.fillRect(left, top + 54, bay, 9);
    }
    ctx.fillStyle = '#55290F';
    ctx.fillRect(left - 9, 0, 20, 720);
    ctx.fillStyle = '#8A5230';
    ctx.fillRect(left - 5, 0, 5, 720);
  }
}

function paintWindow(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  const arch = (grow: number) => {
    ctx.beginPath();
    ctx.moveTo(x - grow, y + h + grow);
    ctx.lineTo(x - grow, y + w / 2);
    ctx.arc(x + w / 2, y + w / 2, w / 2 + grow, Math.PI, 0);
    ctx.lineTo(x + w + grow, y + h + grow);
    ctx.closePath();
    ctx.fill();
  };
  ctx.fillStyle = '#5A2C14';
  arch(20);
  const dusk = ctx.createLinearGradient(0, y, 0, y + h);
  dusk.addColorStop(0, '#33456E');
  dusk.addColorStop(1, '#7484A8');
  ctx.fillStyle = dusk;
  arch(0);
  ctx.fillStyle = '#4A2310';
  ctx.fillRect(x + w / 2 - 4, y, 8, h);
  for (let i = 1; i < 5; i++) ctx.fillRect(x, y + w / 2 + (i * (h - w / 2)) / 5, w, 7);
}

/** An account book lying flat: leather cover, cream pages, two raised bands on the spine. */
function book(color: string, w: number, h: number, d: number): Group {
  const g = new Group();
  const cover = clay(color, { rough: 0.6 });
  part(roundedBox(w - 0.16, h - 0.18, d - 0.12, 0.04, 2), clay('#EADDBD', { rough: 0.9 }), {}, g);
  for (const side of [-1, 1]) {
    part(roundedBox(w, 0.11, d, 0.05, 2), cover, { at: [0, side * (h / 2 - 0.05), 0] }, g);
  }
  part(roundedBox(0.16, h, d, 0.07, 2), cover, { at: [-w / 2 + 0.04, 0, 0] }, g);
  for (const x of [-0.32, 0.32]) {
    part(roundedBox(0.12, h + 0.02, d + 0.03, 0.03, 1), brass, { at: [x * w, 0, 0] }, g);
  }
  return g;
}

function pileOfBooks(at: [number, number, number], count: number, first: number): Group {
  const g = group(at);
  let y = 0;
  for (let i = 0; i < count; i++) {
    const h = 0.62 + ((i * 7 + first) % 3) * 0.16;
    const model = book(LEATHERS[(i + first) % LEATHERS.length] ?? '#7A2626', 4.4 - i * 0.3, h, 3);
    model.position.set(((i * 5 + first) % 3) * 0.16 - 0.16, y + h / 2, 0);
    model.rotation.y = (((i * 3 + first) % 5) - 2) * 0.09;
    y += h;
    g.add(model);
  }
  return g;
}

/** The banker's lamp: brass foot and arm, green glass over a warm tube. */
function lamp(): { model: Group; tube: ReturnType<typeof ownClay> } {
  const g = group([LAMP_X, COUNTER, 0.6]);
  const still = new Group();
  part(cylinder(1.25, 1.4, 0.24, 40), brass, { at: [0, 0.12, 0] }, still);
  part(cylinder(0.62, 1.05, 0.3, 36), brass, { at: [0, 0.38, 0] }, still);
  part(cylinder(0.13, 0.17, 4.6, 20), brass, { at: [0, 2.7, 0] }, still);
  part(sphere(0.3, 20), brass, { at: [0, 1.5, 0] }, still);
  part(sphere(0.24, 20), brass, { at: [0, 5.05, 0] }, still);
  part(torus(0.62, 0.1, Math.PI), brass, { at: [0, 4.75, 0], scale: [1, 0.5, 1] }, still);
  part(sphere(0.12, 14), brass, { at: [0.9, 3.35, 0.4] }, still);
  part(cylinder(0.02, 0.02, 0.9, 6), brass, { at: [0.9, 3.85, 0.4] }, still);
  // Half of a long rounded tube, open below.
  const outline = [-2.45, -2.4, -2.22, -1.9, -1.5, 1.5, 1.9, 2.22, 2.4, 2.45].map(
    (along, i) => new Vector2([0, 0.5, 0.85, 1.08, 1.15, 1.15, 1.08, 0.85, 0.5, 0][i], along),
  );
  const glass = clay('#0B6B3E', { rough: 0.22, glow: '#1FA35F', glowStrength: 0.3, side: DoubleSide });
  part(
    new LatheGeometry(outline, 28, 0, Math.PI),
    glass,
    { at: [0, 4.22, 0], turn: [0, 0, Math.PI / 2] },
    still,
  );
  part(roundedBox(4.8, 0.13, 2.8, 0.06, 2), brass, { at: [0, 4.2, 0] }, still);
  const tube = ownClay('#FFE9BE', { glow: '#FFC476', glowStrength: 1.5 });
  g.add(bake(still));
  part(capsule(0.24, 3.4), tube, { at: [0, 4.02, 0.2], turn: [0, 0, Math.PI / 2], shadow: false }, g);
  return { model: g, tube };
}

function clerk(): Dodo {
  const dodo = new Dodo();
  dodo.scale.setScalar(3.1);
  dodo.rotation.y = -2.15;
  dodo.position.set(9.3, COUNTER, 0.4);
  dodo.pace = 1.1;
  // The green eyeshade every bank clerk of a certain age wears. It sits on the head, so it nods along.
  const head = dodo.children[0]?.children[0]?.children.find((c) => c instanceof Group && c.position.x > 0);
  const shade = group([0.01, 0.35, 0], head ?? dodo);
  shade.rotation.z = -0.1;
  part(cylinder(0.27, 0.29, 0.08, 32), clay('#23262B', { rough: 0.6 }), {}, shade);
  part(
    new CylinderGeometry(0.29, 0.6, 0.1, 32, 1, true, 0, Math.PI),
    ownClay('#0F9A55', { rough: 0.15, side: DoubleSide, opacity: 0.88 }),
    { at: [0, -0.05, 0] },
    shade,
  );
  return dodo;
}

export function createRoom() {
  const root = new Group();

  const wallMaterial = new MeshBasicNodeMaterial();
  const warmth = uniform(1);
  const { x, y } = positionWorld;
  const lampPool = x.sub(LAMP_X).mul(0.1).pow(2).add(y.sub(4).mul(0.1).pow(2)).negate().exp();
  const center = x.mul(0.05).pow(2).add(y.sub(12).mul(0.055).pow(2)).negate().exp();
  const light = mix(
    tslColor('#54403F'),
    tslColor('#FFD9A0'),
    lampPool.mul(0.9).add(center.mul(0.28)).clamp(0, 1),
  );
  const books = texture(backdrop(), uv()).rgb;
  const faded = mix(vec3(luminance(books)), books, 0.62);
  // The window keeps its own cool light.
  const dusk = smoothstep(5.4, 4.7, x.sub(17.25).abs()).mul(smoothstep(10.4, 9.4, y.sub(11).abs()));
  wallMaterial.colorNode = mix(
    faded.mul(light).mul(lampPool.mul(1.5).add(0.54)).mul(warmth),
    books.mul(0.7),
    dusk,
  );
  const wall = part(new PlaneGeometry(96, 54), wallMaterial, { at: [0, 13, -9], shadow: false }, root);
  wall.receiveShadow = false;

  const still = new Group();
  const mahogany = wood('#4B1D10', '#7C3A1E', true);
  part(roundedBox(80, 0.7, 11, 0.16), mahogany, { at: [0, COUNTER - 0.35, -1.6] }, still);
  part(roundedBox(80, 0.16, 11.2, 0.06, 2), brass, { at: [0, COUNTER - 0.72, -1.6] }, still);
  part(roundedBox(80, 16, 10, 0.1, 2), mahogany, { at: [0, COUNTER - 8.7, -1.9] }, still);
  still.add(
    pileOfBooks([-17.2, COUNTER, -1.2], 5, 0),
    pileOfBooks([18.2, COUNTER, -1.4], 4, 2),
    pileOfBooks([-22.6, COUNTER, 0.2], 3, 1),
    pileOfBooks([23.6, COUNTER, 0.4], 6, 3),
  );
  const tray = group([13.6, COUNTER, 1], still);
  part(roundedBox(3.4, 0.2, 2.6, 0.08), clay('#3A1D10', { rough: 0.5 }), { at: [0, 0.1, 0] }, tray);
  for (const side of [-1, 1]) {
    part(roundedBox(3.4, 0.7, 0.16, 0.06, 2), brass, { at: [0, 0.4, side * 1.28] }, tray);
  }
  root.add(bake(still));

  const papers = part(
    roundedBox(3, 1, 2.2, 0.04, 1),
    clay('#F1E6C8', { rough: 0.9 }),
    { at: [13.6, COUNTER, 1] },
    root,
  );
  const { model, tube } = lamp();
  root.add(model);
  const glow = new PointLight('#FFD09A', LAMP_LIGHT, 26, 1.7);
  glow.position.set(LAMP_X, 1.9, 2.2);
  root.add(glow);

  const dodo = clerk();
  root.add(dodo);
  let mood: { pose: DodoPose; left: number } = { pose: 'idle', left: 0 };
  let flare = 0;

  return {
    root,
    dodo,
    /** The clerk reacts for a while, then goes back to work. */
    react(pose: DodoPose, seconds: number) {
      mood = { pose, left: seconds };
      dodo.bounce(0.7);
    },
    /** The lamp burns brighter for a moment, for the big clears. */
    flare() {
      if (!reducedMotion()) flare = 1;
    },
    update(dt: number, lines: number, worried: boolean) {
      mood.left -= dt;
      dodo.pose = mood.left > 0 ? mood.pose : worried ? 'duck' : 'idle';
      dodo.pace = dodo.pose === 'cheer' ? 2.4 : dodo.pose === 'duck' ? 0 : 1.1;
      dodo.update(dt);
      flare = approach(flare, 0, 2.2, dt);
      glow.intensity = LAMP_LIGHT * (1 + flare * 1.6);
      tube.emissiveIntensity = 1.5 + flare * 1.6;
      warmth.value = 1 + flare * 0.5;
      const height = approach(papers.scale.y, 0.12 + Math.min(lines, 120) * 0.03, 5, dt);
      papers.scale.y = height;
      papers.position.y = COUNTER + 0.2 + height / 2;
    },
  };
}
