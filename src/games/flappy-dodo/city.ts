import { color, float, mix, mx_noise_float, positionWorld, smoothstep, uniform, vec3 } from 'three/tsl';
import {
  type BufferGeometry,
  Group,
  type MeshStandardNodeMaterial,
  type Object3D,
  PlaneGeometry,
  RepeatWrapping,
} from 'three/webgpu';
import { drawnTexture } from '../../engine/labels.ts';
import { clay, LIME, ownClay } from '../../engine/materials.ts';
import { TAU } from '../../engine/math.ts';
import { bake, cone, cylinder, group, part, roundedBox, sphere } from '../../engine/models/shapes.ts';
import { createRng, int, pick, type Rng, random, range } from '../../engine/rng.ts';

/** Length of the repeating stretch of city, in world units. */
const CHUNK = 72;
/** World size of one window and the wall around it. */
const BAY = { w: 0.34, h: 0.42 };
/** Windows per side of the wall texture. */
const TILE = 4;

const WALLS = ['#F6D9B8', '#F2A48C', '#A9CBE8', '#F7EBD3', '#C3B4E3', '#F4C064'] as const;

const wallTexture = (wall: string, night: boolean) =>
  drawnTexture(`flappy-wall-${night ? 'night' : wall}`, 256, 256, (ctx, w) => {
    ctx.fillStyle = night ? '#000000' : wall;
    ctx.fillRect(0, 0, w, w);
    const bay = w / TILE;
    for (let i = 0; i < TILE * TILE; i++) {
      const x = (i % TILE) * bay + bay * 0.24;
      const y = Math.floor(i / TILE) * bay + bay * 0.2;
      const lit = (i * 7) % 5 < 3;
      ctx.fillStyle = night ? (lit ? '#FFFFFF' : '#000000') : '#7C93B4';
      ctx.beginPath();
      ctx.roundRect(x, y, bay * 0.52, bay * 0.58, 5);
      ctx.fill();
      if (night) continue;
      ctx.fillStyle = 'rgb(255 255 255 / 55%)';
      ctx.fillRect(x, y + bay * 0.58, bay * 0.52, bay * 0.07);
      ctx.fillStyle = 'rgb(255 255 255 / 22%)';
      ctx.fillRect(x + 4, y + 4, bay * 0.2, bay * 0.5);
    }
  });

/** Gives a box windows of the same size whatever its proportions. The roof samples plain wall. */
function windowed(geometry: BufferGeometry): BufferGeometry {
  const out = geometry.clone();
  const position = out.getAttribute('position');
  const normal = out.getAttribute('normal');
  const uv = out.getAttribute('uv');
  for (let i = 0; i < position.count; i++) {
    const nx = Math.abs(normal.getX(i));
    const nz = Math.abs(normal.getZ(i));
    if (Math.abs(normal.getY(i)) > Math.max(nx, nz)) uv.setXY(i, 0.01, 0.01);
    else {
      const across = nz >= nx ? position.getX(i) : position.getZ(i);
      uv.setXY(i, across / BAY.w / TILE, position.getY(i) / BAY.h / TILE);
    }
  }
  return out;
}

function tree(rng: Rng, size: number): Group {
  const g = new Group();
  part(cylinder(0.05, 0.07, 0.4, 8), clay('#8A5A3C'), { at: [0, 0.2, 0] }, g);
  const leaf = clay(pick(rng, ['#5FAF62', '#79C16A', '#4C9A5C']), { rough: 0.9 });
  if (random(rng) < 0.4) {
    part(cone(0.3, 0.95, 10), leaf, { at: [0, 0.8, 0] }, g);
  } else {
    part(sphere(0.33, 12), leaf, { at: [0, 0.62, 0] }, g);
    part(sphere(0.23, 10), leaf, { at: [0.14, 0.88, 0.05] }, g);
  }
  g.scale.setScalar(size);
  return g;
}

export interface City {
  root: Group;
  /** `distance` flown in world units, and seconds for the traffic. */
  scroll(distance: number, time: number): void;
  /** 0 is daylight, 1 has every lit window glowing. */
  light(amount: number): void;
}

export function createCity(): City {
  const rng = createRng(20251125);
  const walls: MeshStandardNodeMaterial[] = WALLS.map((wall) => {
    const map = wallTexture(wall, false);
    const glow = wallTexture(wall, true);
    for (const texture of [map, glow]) texture.wrapS = texture.wrapT = RepeatWrapping;
    const material = ownClay('#FFFFFF', { rough: 0.85, map, glow: '#FFC56B', glowStrength: 0 });
    material.emissiveMap = glow;
    return material;
  });

  const building = (bays: [number, number], floors: [number, number]) => {
    const g = new Group();
    const across = bays[0] + int(rng, bays[1] - bays[0] + 1);
    const deep = 2 + int(rng, 2);
    const w = across * BAY.w + 0.1;
    const d = deep * BAY.w + 0.1;
    const h = (floors[0] + int(rng, floors[1] - floors[0] + 1)) * BAY.h;
    const wall = walls[int(rng, walls.length)];
    if (!wall) return g;
    part(windowed(roundedBox(w, h, d, 0.05, 2)), wall, { at: [0, h / 2, 0] }, g);
    const trim = clay('#FBF6EA', { rough: 0.8 });
    const roof = clay(pick(rng, ['#D9644F', '#5B7FA8', '#E8A33D', '#6FA287']), { rough: 0.8, flat: true });
    const style = random(rng);
    if (style < 0.34 && h < 3) {
      const cap = group([0, h + 0.24, 0], g);
      cap.scale.set(w * 1.12, 1, d * 1.12);
      part(cone(Math.SQRT1_2, 0.5, 4), roof, { turn: [0, Math.PI / 4, 0] }, cap);
      return g;
    }
    part(roundedBox(w + 0.12, 0.12, d + 0.12, 0.04, 2), trim, { at: [0, h, 0] }, g);
    if (style < 0.6) {
      part(roundedBox(w * 0.55, 0.3, d * 0.55, 0.05, 2), roof, { at: [0, h + 0.18, 0] }, g);
    } else if (style < 0.8) {
      part(cylinder(0.2, 0.2, 0.34, 14), roof, { at: [w * 0.18, h + 0.38, 0] }, g);
      part(cone(0.24, 0.18, 14), trim, { at: [w * 0.18, h + 0.63, 0] }, g);
      for (const x of [-0.13, 0.13]) {
        part(cylinder(0.02, 0.02, 0.2, 6), trim, { at: [w * 0.18 + x, h + 0.12, 0] }, g);
      }
    } else {
      part(cylinder(0.02, 0.035, 0.8, 8), trim, { at: [0, h + 0.4, 0] }, g);
      part(sphere(0.06, 10), roof, { at: [0, h + 0.82, 0] }, g);
    }
    return g;
  };

  const stretch = new Group();
  const along = (z: number, gap: [number, number], make: () => Object3D, wobble = 0.2) => {
    for (let x = random(rng) * gap[0]; x < CHUNK - gap[0] * 0.6; x += range(rng, gap[0], gap[1])) {
      const thing = make();
      thing.position.x = x;
      thing.position.z = z + range(rng, -wobble, wobble);
      stretch.add(thing);
    }
  };
  along(-31, [1.9, 3.2], () => building([4, 6], [8, 15]), 2);
  along(-20, [1.9, 3.6], () => building([3, 6], [4, 10]), 1.4);
  along(-12, [1.8, 3.8], () => building([3, 5], [2, 6]), 0.8);
  along(-6.6, [1.7, 4.6], () => building([2, 5], [1, 3]), 0.4);
  along(-9, [1.4, 3.6], () => tree(rng, range(rng, 1, 1.6)), 0.6);
  along(-4.3, [1.6, 4.4], () => tree(rng, range(rng, 0.7, 1.15)), 0.4);
  along(
    -2.5,
    [3.2, 3.2],
    () => {
      const lamp = new Group();
      const steel = clay('#46506A', { rough: 0.5 });
      part(cylinder(0.022, 0.035, 0.9, 8), steel, { at: [0, 0.45, 0] }, lamp);
      part(sphere(0.085, 12), clay('#FFF4CF', { rough: 0.3 }), { at: [0, 0.94, 0] }, lamp);
      return lamp;
    },
    0,
  );
  along(2.6, [0.9, 3.4], () => {
    const size = range(rng, 0.16, 0.3);
    const leaf = clay(pick(rng, ['#6DBB62', '#8CCB6C']), { rough: 0.9 });
    return part(sphere(1, 12), leaf, { scale: [size * 1.4, size, size], turn: [0, random(rng) * TAU, 0] });
  });
  const hill = () => {
    const size = range(rng, 9, 17);
    return part(sphere(1, 26), clay(pick(rng, ['#7FBF8E', '#93CB95', '#6FB08C']), { rough: 1 }), {
      scale: [size * 1.5, size * 0.62, 7],
      shadow: false,
    });
  };
  along(-58, [11, 17], hill, 5);
  const baked = bake(stretch);

  const root = new Group();
  const copies = [baked, baked.clone(), baked.clone()];
  root.add(...copies);

  const flown = uniform(0);
  const ground = ownClay('#FFFFFF', { rough: 1 });
  const x = positionWorld.x.add(flown);
  const z = positionWorld.z;
  const patches = mx_noise_float(vec3(x.mul(0.35), z.mul(0.35), 0))
    .mul(0.5)
    .add(0.5);
  const grass = mix(color('#8CCB74'), color('#A9DA83'), smoothstep(0.35, 0.65, patches));
  const band = (from: number, to: number) =>
    smoothstep(from - 0.02, from + 0.02, z).mul(smoothstep(to + 0.02, to - 0.02, z));
  const dash = smoothstep(0.46, 0.5, x.mul(0.7).fract()).mul(band(-1.62, -1.54));
  const road = mix(color('#68708A'), color('#FFFFFF'), dash);
  const plaza = mix(
    color('#EADFC8'),
    color('#D5C6A8'),
    float(1).sub(smoothstep(0.02, 0.05, x.mul(0.9).fract())),
  );
  const paved = mix(mix(grass, road, band(-2.25, -0.9)), plaza, band(-0.8, 0.95));
  const curb = band(-0.92, -0.78).add(band(0.93, 1.07)).clamp(0, 1);
  ground.colorNode = mix(paved, color(LIME), curb);
  const floor = part(
    new PlaneGeometry(260, 110),
    ground,
    { at: [20, 0, -46], turn: [-Math.PI / 2, 0, 0] },
    root,
  );
  floor.castShadow = false;

  const cars = group([0, 0, -1.58], root);
  const paint = ['#FF5A4D', '#FFFFFF', '#FFC93C', '#4DA3FF', '#8E6CF0'] as const;
  const traffic = paint.map((body, i) => {
    const car = new Group();
    part(roundedBox(0.62, 0.17, 0.3, 0.06), clay(body, { rough: 0.35 }), { at: [0, 0.15, 0] }, car);
    part(roundedBox(0.34, 0.15, 0.25, 0.05), clay('#2D3A55', { rough: 0.2 }), { at: [-0.03, 0.28, 0] }, car);
    for (const [wx, wz] of [
      [-0.19, 0.13],
      [0.19, 0.13],
      [-0.19, -0.13],
      [0.19, -0.13],
    ] as const) {
      const wheel = cylinder(0.065, 0.065, 0.06, 14);
      part(wheel, clay('#20222B'), { at: [wx, 0.065, wz], turn: [Math.PI / 2, 0, 0] }, car);
    }
    const model = bake(car);
    model.position.z = i % 2 ? 0.27 : -0.3;
    model.rotation.y = i % 2 ? 0 : Math.PI;
    cars.add(model);
    return { model, start: i * 9.3, speed: i % 2 ? 1.3 : -1.7 };
  });

  return {
    root,
    scroll(distance, time) {
      flown.value = distance;
      copies.forEach((copy, i) => {
        copy.position.x = (i - 1) * CHUNK - (distance % CHUNK);
      });
      const span = 44;
      for (const { model, start, speed } of traffic) {
        const at = start + speed * time - distance;
        model.position.x = (((at % span) + span) % span) - 14;
      }
    },
    light(amount) {
      for (const wall of walls) wall.emissiveIntensity = amount;
    },
  };
}
