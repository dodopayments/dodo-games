import { normalView, positionViewDirection, color as tslColor } from 'three/tsl';
import {
  type CanvasTexture,
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  MeshBasicNodeMaterial,
  type Object3D,
  PlaneGeometry,
  Quaternion,
  RingGeometry,
  Vector3,
} from 'three/webgpu';
import { drawnTexture } from '../../engine/labels.ts';
import { clay, INK, ownClay } from '../../engine/materials.ts';
import { lerp, smoothstep, TAU } from '../../engine/math.ts';
import { bake, cylinder, group, part, roundedBox, sphere, torus } from '../../engine/models/shapes.ts';
import { reducedMotion } from '../../engine/motion.ts';
import { chance, createRng, type Rng, random, range } from '../../engine/rng.ts';
import { boulder } from './models.ts';
import { FIELD_H } from './sim.ts';
import { colony, depot, freighter, market, sign, wheel } from './stations.ts';

/** Length of the repeating stretch of trade lane. */
const CHUNK = 120;
const ROCKS = 54;
const DUST = 46;

/** Smooth random hills between 0 and 1, repeating every `period` cells sideways and half as many cells tall. */
function noise(seed: number, period: number) {
  // Every pixel of a picture needs hundreds of these, so they are worked out once.
  const cells = Float32Array.from({ length: period * (Math.ceil(period / 2) + 2) }, (_, i) => {
    let n = Math.imul((i % period) + seed * 57, 374761393) + Math.imul(Math.floor(i / period), 668265263);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  });
  const cell = (i: number) => cells[i] ?? 0;
  return (x: number, y: number) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const left = ix % period;
    const right = (ix + 1) % period;
    const row = iy * period;
    const fx = smoothstep(0, 1, x - ix);
    const fy = smoothstep(0, 1, y - iy);
    return lerp(
      lerp(cell(row + left), cell(row + right), fx),
      lerp(cell(row + period + left), cell(row + period + right), fx),
      fy,
    );
  };
}

function clouds(seed: number, scale: number, octaves = 5) {
  const layers = Array.from({ length: octaves }, (_, i) => noise(seed + i * 13, scale * 2 ** i));
  return (u: number, v: number) => {
    let sum = 0;
    let weight = 0.5;
    layers.forEach((layer, i) => {
      const size = scale * 2 ** i;
      sum += layer(u * size, v * size * 0.5) * weight;
      weight /= 2;
    });
    return sum / (1 - 0.5 ** octaves);
  };
}

type Rgb = [number, number, number];

const rgb = (hex: string): Rgb => {
  const n = Number.parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
};

function blend(out: Rgb, to: Rgb, t: number): void {
  for (let i = 0; i < 3; i++) out[i] = lerp(out[i] ?? 0, to[i] ?? 0, t);
}

/** A picture worked out pixel by pixel, once. `paint` gets positions from 0 to 1, measured from the top left. */
const painted = (
  key: string,
  width: number,
  height: number,
  paint: (u: number, v: number, out: Rgb) => void,
): CanvasTexture =>
  drawnTexture(key, width, height, (ctx) => {
    const image = ctx.createImageData(width, height);
    const out: Rgb = [0, 0, 0];
    for (let i = 0; i < width * height; i++) {
      paint((i % width) / width, Math.floor(i / width) / height, out);
      image.data[i * 4] = out[0];
      image.data[i * 4 + 1] = out[1];
      image.data[i * 4 + 2] = out[2];
      image.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
  });

function nebula(): CanvasTexture {
  const [top, bottom, violet, teal, coral, dust] = [
    '#1C1B5E',
    '#17607A',
    '#6B3FA8',
    '#2C9CA6',
    '#F0866F',
    '#14143F',
  ].map(rgb) as [Rgb, Rgb, Rgb, Rgb, Rgb, Rgb];
  const a = clouds(3, 3);
  const b = clouds(29, 4);
  const c = clouds(71, 5);
  // Small, because it is all soft shapes and every pixel is slow.
  return painted('hero-nebula', 320, 160, (u, v, out) => {
    out[0] = top[0];
    out[1] = top[1];
    out[2] = top[2];
    blend(out, bottom, smoothstep(0.25, 0.8, v));
    const lane = 1 - Math.abs(v - 0.5 - Math.sin(u * TAU) * 0.1) * 3.2;
    blend(out, violet, smoothstep(0.42, 0.72, a(u, v)) * 0.75);
    blend(out, teal, smoothstep(0.46, 0.75, b(u, v)) * 0.6);
    blend(out, coral, smoothstep(0.5, 0.78, a(u + 0.3, v) * 0.6 + c(u, v) * 0.4) * Math.max(0, lane) * 0.85);
    blend(out, dust, smoothstep(0.52, 0.74, c(u + 0.5, v)) * 0.45);
  });
}

function planetSkin(): CanvasTexture {
  const bands = ['#EDBE9A', '#D79A8E', '#F4DCC0', '#B9808F', '#EBC2A0', '#F7E6D2', '#CB8F8C', '#EDBE9A'].map(
    rgb,
  );
  const wobble = clouds(5, 4);
  const fine = clouds(17, 9);
  return painted('hero-planet', 512, 256, (u, v, out) => {
    const at = (v + (wobble(u, v) - 0.5) * 0.14 + (fine(u, v) - 0.5) * 0.05) * (bands.length - 1);
    const i = Math.min(bands.length - 2, Math.max(0, Math.floor(at)));
    const from = bands[i] ?? [0, 0, 0];
    out[0] = from[0];
    out[1] = from[1];
    out[2] = from[2];
    blend(out, bands[i + 1] ?? from, smoothstep(0.3, 0.7, at - i));
  });
}

function ringSkin(): CanvasTexture {
  return drawnTexture('hero-rings', 512, 512, (ctx) => {
    const rng = createRng(12);
    for (let r = 160; r < 254; r += 2) {
      const gap = r > 214 && r < 222;
      ctx.strokeStyle = `rgba(255, ${Math.round(range(rng, 205, 232))}, ${Math.round(range(rng, 170, 205))}, ${gap ? 0.04 : range(rng, 0.25, 0.75)})`;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(256, 256, r, 0, TAU);
      ctx.stroke();
    }
  });
}

/** Lamps on both sides of the lane: they show how fast the ship is going. */
function buoys(): Group {
  const row = new Group();
  const steel = clay('#6F6BA6', { rough: 0.7 });
  for (let x = 0; x < CHUNK; x += 7.5) {
    for (const side of [-1, 1]) {
      const g = group([x, side < 0 ? -2.3 : FIELD_H + 2.3, -9], row);
      part(cylinder(0.12, 0.2, 0.9, 10), steel, { turn: [side > 0 ? Math.PI : 0, 0, 0], shadow: false }, g);
      part(torus(0.3, 0.06), steel, { turn: [Math.PI / 2, 0, 0], shadow: false }, g);
      part(
        sphere(0.17, 12),
        clay('#8FD8E0', { glow: '#4FBFD0', glowStrength: 0.55 }),
        { at: [0, side * -0.55, 0], shadow: false },
        g,
      );
    }
  }
  return bake(row);
}

/** Everything that stands still along the lane, melted into a few meshes. */
function scenery(rng: Rng): Group {
  const g = new Group();
  const place = (thing: Object3D, x: number, y: number, z: number, size: number, turn = 0) => {
    thing.position.set(x, y, z);
    thing.scale.setScalar(size);
    thing.rotation.y = turn;
    g.add(thing);
  };
  place(market(rng), 14, 1.6, -27, 1.4, 0.25);
  place(colony(rng, 5), 36, -6.4, -36, 2.1, 0.2);
  place(freighter(rng), 33, 14, -38, 1.45, -0.2);
  place(depot(rng), 59, 11.4, -30, 1.25, -0.3);
  place(sign('TRADE FAIR', '#F2C14E', INK, 5), 74, -0.6, -26, 1.15, 0.3);
  place(market(rng), 104, 12.4, -42, 1.8, -0.3);
  place(colony(rng, 9), 88, -9.5, -46, 2.7, 0.4);
  place(sign('FLY FAST', '#F0866F', INK, 5), 49, 3.6, -40, 1.35, -0.25);
  const far = clay('#55568F', { rough: 1, flat: true });
  for (let i = 0; i < 16; i++) {
    const size = range(rng, 1.5, 5);
    part(
      boulder(100 + i, 1, 0.22),
      far,
      {
        at: [(i + random(rng)) * (CHUNK / 16), range(rng, -16, 26), range(rng, -66, -46)],
        turn: [random(rng) * TAU, random(rng) * TAU, 0],
        scale: [size * 1.4, size, size],
        shadow: false,
      },
      g,
    );
  }
  return bake(g);
}

interface Rock {
  x: number;
  y: number;
  z: number;
  size: number;
  spin: number;
  drift: number;
  axis: Vector3;
}

/** The Payment Galaxy: nebula, ringed planet, trading stations and asteroid lanes, sliding past at different depths. */
export function createSpace(parent: Object3D) {
  const sky = new MeshBasicNodeMaterial({ map: nebula(), fog: false });
  part(new PlaneGeometry(560, 280), sky, { at: [20, 10, -190], shadow: false }, parent);

  const rng = createRng(20251130);
  const starlight = ownClay('#FFFFFF', { glow: '#FFFFFF', glowStrength: 1 });
  starlight.fog = false;
  const stars = new InstancedMesh(sphere(0.24, 6), starlight, 260);
  const placed = new Matrix4();
  for (let i = 0; i < stars.count; i++) {
    const size = range(rng, 0.35, 1.25) * (chance(rng, 0.08) ? 1.9 : 1);
    placed.makeScale(size, size, size).setPosition(range(rng, -130, 170), range(rng, -60, 85), -180);
    stars.setMatrixAt(i, placed);
  }
  stars.frustumCulled = false;
  parent.add(stars);

  const planet = group([-8, -36, -125], parent);
  planet.rotation.set(0.28, 0, -0.34);
  const crust = ownClay('#A596C2', { rough: 0.95, map: planetSkin() });
  crust.fog = false;
  crust.emissiveNode = tslColor('#C77FA0').mul(
    normalView.dot(positionViewDirection).oneMinus().clamp(0, 1).pow(3).mul(0.4),
  );
  const globe = part(sphere(33, 64), crust, { shadow: false }, planet);
  const ice = ownClay('#8F86C4', { rough: 1, map: ringSkin(), side: DoubleSide, opacity: 0.55 });
  ice.fog = false;
  part(new RingGeometry(41, 65, 96), ice, { turn: [-Math.PI / 2 + 0.05, 0, 0], shadow: false }, planet);
  const moon = ownClay('#D8C8EC', { rough: 1, flat: true });
  moon.fog = false;
  part(boulder(77, 3, 0.03), moon, { at: [64, 40, -130], scale: 7, shadow: false }, parent);

  const lamps = buoys();
  const lane = scenery(rng);
  const spokes = wheel(rng);
  const wheels: Object3D[] = [];
  const backdrops: Group[] = [];
  const stretches = [0, 1, 2].map(() => {
    const stretch = group([0, 0, 0], parent);
    stretch.add(lamps.clone());
    const backdrop = group([0, 0, 0], stretch);
    backdrops.push(backdrop);
    backdrop.add(lane.clone());
    for (const [x, y, z, size, turn] of [
      [23, 9.5, -46, 1.7, 0.5],
      [70, 14, -54, 2.2, -0.4],
    ] as const) {
      const stand = group([x, y, z], backdrop);
      stand.rotation.set(0.15, turn, 0);
      const station = spokes.clone();
      station.scale.setScalar(size);
      stand.add(station);
      wheels.push(station);
    }
    return stretch;
  });

  // Dark and deep in the haze, so that no loose rock can be taken for something that flies at the ship.
  const kinds = [1, 2, 3].map((seed) => {
    const mesh = new InstancedMesh(
      boulder(seed, 1, 0.24),
      clay('#343C78', { rough: 1, flat: true }),
      ROCKS / 3,
    );
    mesh.frustumCulled = false;
    parent.add(mesh);
    return mesh;
  });
  const rocks: Rock[] = Array.from({ length: ROCKS }, () => {
    const z = range(rng, -72, -46);
    return {
      x: range(rng, 0, CHUNK),
      y: range(rng, 0, 1),
      z,
      size: range(rng, 0.6, 2),
      spin: range(rng, 0.15, 0.7),
      drift: range(rng, -0.35, 0.35),
      axis: new Vector3(range(rng, -1, 1), range(rng, -1, 1), range(rng, -1, 1)).normalize(),
    };
  });
  const speck = clay('#D9F4FF', { glow: '#BFE8FF', glowStrength: 0.5, opacity: 0.5 });
  const dust = new InstancedMesh(roundedBox(0.7, 0.022, 0.022, 0.01, 1), speck, DUST);
  dust.frustumCulled = false;
  parent.add(dust);
  const motes = Array.from({ length: DUST }, () => ({
    x: range(rng, 0, 60),
    y: range(rng, -4, FIELD_H + 4),
    z: range(rng, -9, 2.5),
  }));

  const spot = new Vector3();
  const size = new Vector3();
  const turn = new Quaternion();
  let travelled = 0;
  let clock = 0;

  return {
    /** Moves the stations this much farther away. */
    recede(distance: number) {
      for (const backdrop of backdrops) backdrop.position.z = -distance;
    },

    /** `speed` is how fast the ship crosses the galaxy, in world units per second. */
    update(dt: number, speed: number) {
      const pace = reducedMotion() ? speed * 0.25 : speed;
      travelled += dt * pace;
      if (!reducedMotion()) clock += dt * Math.min(1, speed);
      stretches.forEach((stretch, i) => {
        stretch.position.x = (i - 1) * CHUNK - (travelled % CHUNK);
      });
      wheels.forEach((station, i) => {
        station.rotation.z = clock * (i % 2 ? -0.07 : 0.1);
      });
      globe.rotation.y = clock * 0.006 + 1;

      rocks.forEach((rock, i) => {
        // Wraps well outside the picture at any depth.
        const x = ((((rock.x + rock.drift * clock - travelled) % CHUNK) + CHUNK) % CHUNK) - CHUNK / 2 + 14;
        const tall = 14 - rock.z * 0.7;
        spot.set(x, FIELD_H / 2 + (rock.y - 0.5) * tall, rock.z);
        turn.setFromAxisAngle(rock.axis, clock * rock.spin + i);
        size.set(rock.size * 1.25, rock.size, rock.size);
        kinds[i % 3]?.setMatrixAt(Math.floor(i / 3), placed.compose(spot, turn, size));
      });
      for (const mesh of kinds) mesh.instanceMatrix.needsUpdate = true;

      turn.identity();
      motes.forEach((mote, i) => {
        const x = ((((mote.x - travelled * 2.4) % 60) + 60) % 60) - 22;
        const length = 0.4 + pace * 0.22;
        dust.setMatrixAt(i, placed.compose(spot.set(x, mote.y, mote.z), turn, size.set(length, 1, 1)));
      });
      dust.instanceMatrix.needsUpdate = true;
    },
  };
}
