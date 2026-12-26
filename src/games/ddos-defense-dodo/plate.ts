import { color, float, fract, max, mix, mx_noise_float, positionWorld, smoothstep, vec3 } from 'three/tsl';
import { BufferGeometry, Float32BufferAttribute, Group, type Mesh, type Node } from 'three/webgpu';
import type { Field } from '../../engine/field.ts';
import { clay, LIME, ownClay } from '../../engine/materials.ts';
import { clamp } from '../../engine/math.ts';
import { bake, part, roundedBox } from '../../engine/models/shapes.ts';
import { UNIT } from './sim.ts';

/** The hexagonal plate stands this far above the roof, with a sloped edge this wide that bots climb. */
const RAISE = 0.9;
const SLOPE = 1.15;
/** Roof left over outside the line where bots appear. */
const LEDGE = 1.5;

type Point = [x: number, z: number];

export interface Ground {
  /** Corners of the plate, clockwise from the right seen from above. */
  corners: Point[];
  /** Half the size of the roof. */
  roof: { x: number; z: number };
  /** Height of the floor: 0 on the plate, lower on the roof around it. */
  height(x: number, z: number): number;
}

/** Fits a six-sided plate with 120 degree corners inside the field, long side along the longer axis. */
export function groundFor(field: Field): Ground {
  const w = field.w / UNIT / 2;
  const h = field.h / UNIT / 2;
  const wide = w >= h;
  const across = wide ? h - 2.4 : w - 0.5;
  const slant = across / Math.sqrt(3);
  const along = wide ? clamp(w - 4, slant * 2, 13) : clamp(h - 2.2, slant * 2, 13);
  const flat: Point[] = [
    [along, 0],
    [along - slant, across],
    [slant - along, across],
    [-along, 0],
    [slant - along, -across],
    [along - slant, -across],
  ];
  const corners = wide ? flat : flat.map(([a, b]): Point => [b, a]).reverse();
  /** How far the four slanted edges are from the middle. */
  const diagonal = along * (Math.sqrt(3) / 2);
  return {
    corners,
    roof: { x: w + LEDGE, z: h + LEDGE },
    height(x, z) {
      const a = Math.abs(wide ? x : z);
      const b = Math.abs(wide ? z : x);
      const outside = Math.max(b - across, a * (Math.sqrt(3) / 2) + b / 2 - diagonal);
      return -RAISE * clamp(outside / SLOPE, 0, 1);
    },
  };
}

/** Moves every edge outwards by `distance`. All corners are 120 degrees, so each slides along its bisector. */
function grown(corners: Point[], distance: number): Point[] {
  const reach = distance / Math.cos(Math.PI / 6);
  return corners.map(([x, z], i) => {
    let outX = 0;
    let outZ = 0;
    for (const [nx, nz] of [corners[(i + 5) % 6], corners[(i + 1) % 6]] as Point[]) {
      const length = Math.hypot(x - nx, z - nz);
      outX += (x - nx) / length;
      outZ += (z - nz) / length;
    }
    // Two unit vectors 120 degrees apart add up to one of length 1.
    return [x + outX * reach, z + outZ * reach];
  });
}

/** Flat-shaded mesh from a list of convex faces. */
function faces(list: [number, number, number][][]): BufferGeometry {
  const points: number[] = [];
  for (const face of list) {
    const [first, ...rest] = face;
    if (!first) continue;
    for (let i = 0; i + 1 < rest.length; i++)
      points.push(...first, ...(rest[i] ?? []), ...(rest[i + 1] ?? []));
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(points, 3));
  geometry.computeVertexNormals();
  return geometry;
}

const seam = (across: Node<'float'>, size: number, width: number) => {
  const edge = fract(across.div(size)).sub(0.5).abs();
  return smoothstep(0.5 - width / size, float(0.5), edge);
};

const grain = mx_noise_float(vec3(positionWorld.x.mul(0.5), positionWorld.z.mul(0.5), 0))
  .mul(0.5)
  .add(0.5);

function plateMaterial() {
  const material = ownClay('#FFFFFF', { rough: 0.78 });
  const { x, z } = positionWorld;
  // Three sets of seams at 60 degrees make triangular panels that follow the plate's own edges.
  const seams = max(
    seam(z, 3.2, 0.045),
    max(
      seam(x.mul(Math.sqrt(3) / 2).add(z.mul(0.5)), 3.2, 0.045),
      seam(x.mul(Math.sqrt(3) / 2).sub(z.mul(0.5)), 3.2, 0.045),
    ),
  );
  const panels = mix(mix(color('#E3EAF2'), color('#D3DEE9'), grain), color('#B3C3D5'), seams);
  // A darker apron with two rings around the core, so it stands on something.
  const reach = positionWorld.xz.length();
  const apron = smoothstep(2.7, 2.62, reach);
  const rings = max(
    smoothstep(0.06, 0.03, reach.sub(2.66).abs()),
    smoothstep(0.035, 0.015, reach.sub(3.05).abs()).mul(0.6),
  );
  material.colorNode = mix(mix(panels, color('#B7C7D9'), apron), color('#8DA2BC'), rings);
  return material;
}

function roofMaterial() {
  const material = ownClay('#FFFFFF', { rough: 0.95 });
  const { x, z } = positionWorld;
  const seams = max(seam(x, 2.5, 0.05), seam(z, 2.5, 0.05));
  material.colorNode = mix(mix(color('#A9BBCF'), color('#98ACC3'), grain), color('#8095AE'), seams.mul(0.8));
  return material;
}

const plateSkin = plateMaterial();
const roofSkin = roofMaterial();
const slopeSkin = clay('#B9C8D9', { rough: 0.7, flat: true });
const vent = clay('#5E738E', { rough: 0.6 });
const kerb = clay('#D3DEE9', { rough: 0.7 });

/** Everything bots walk on. `rimSkin` is the line around the plate, which turns red with the core. */
export function buildGround(ground: Ground, rimSkin: Mesh['material']): Group {
  const { corners, roof } = ground;
  const g = new Group();
  const foot = grown(corners, SLOPE);
  const at = (list: Point[], i: number, y: number): [number, number, number] => {
    const [x, z] = list[i % 6] ?? [0, 0];
    return [x, y, z];
  };
  const top = part(faces([corners.map((_, i) => at(corners, 5 - i, 0))]), plateSkin, {}, g);
  top.castShadow = false;
  part(
    faces(
      corners.map((_, i) => [
        at(corners, i, 0),
        at(corners, i + 1, 0),
        at(foot, i + 1, -RAISE),
        at(foot, i, -RAISE),
      ]),
    ),
    slopeSkin,
    {},
    g,
  );

  const line = grown(corners, -0.42);
  const still = new Group();
  corners.forEach((_, i) => {
    const [x1, , z1] = at(line, i, 0);
    const [x2, , z2] = at(line, i + 1, 0);
    const length = Math.hypot(x2 - x1, z2 - z1);
    const angle = Math.atan2(z1 - z2, x2 - x1);
    part(
      roundedBox(1, 0.05, 0.14, 0.02, 1),
      rimSkin,
      {
        at: [(x1 + x2) / 2, 0.012, (z1 + z2) / 2],
        turn: [0, angle, 0],
        scale: [length, 1, 1],
        shadow: false,
      },
      g,
    );
    // A cable duct from every corner to the core.
    const [px, , pz] = at(corners, i, 0);
    const reach = Math.hypot(px, pz);
    const duct = [clay('#A3B5CA', { rough: 0.6 }), clay('#7F94AE', { rough: 0.6 })] as const;
    const from = 1.5;
    const to = reach - 0.55;
    const middle = (from + to) / 2 / reach;
    const heading: [number, number, number] = [0, Math.atan2(-pz, px), 0];
    part(
      roundedBox(to - from, 0.05, 0.42, 0.02, 1),
      duct[0],
      { at: [px * middle, 0, pz * middle], turn: heading, shadow: false },
      still,
    );
    part(
      roundedBox(to - from, 0.05, 0.12, 0.02, 1),
      duct[1],
      { at: [px * middle, 0.02, pz * middle], turn: heading, shadow: false },
      still,
    );
    // Cooling slots along the sloped edge.
    const [fx1, , fz1] = at(foot, i, 0);
    const [fx2, , fz2] = at(foot, i + 1, 0);
    const [cx1, , cz1] = at(corners, i, 0);
    const [cx2, , cz2] = at(corners, i + 1, 0);
    const count = Math.max(2, Math.floor(length / 1.9));
    for (let k = 0; k < count; k++) {
      const t = (k + 0.5) / count;
      const x = ((fx1 + cx1) / 2) * (1 - t) + ((fx2 + cx2) / 2) * t;
      const z = ((fz1 + cz1) / 2) * (1 - t) + ((fz2 + cz2) / 2) * t;
      const slot = part(
        roundedBox(1.1, 0.06, 0.34, 0.03, 2),
        vent,
        { at: [x, -RAISE / 2 + 0.015, z] },
        still,
      );
      slot.rotation.order = 'YXZ';
      slot.rotation.set(-Math.atan2(RAISE, SLOPE), angle, 0);
      slot.castShadow = false;
    }
  });

  part(roundedBox(roof.x * 2, 1.4, roof.z * 2, 0.3, 4), roofSkin, { at: [0, -RAISE - 0.7, 0] }, g);
  for (const side of [-1, 1]) {
    part(
      roundedBox(roof.x * 2, 0.26, 0.4, 0.1),
      kerb,
      { at: [0, -RAISE + 0.08, side * (roof.z - 0.2)] },
      still,
    );
    part(
      roundedBox(0.4, 0.26, roof.z * 2, 0.1),
      kerb,
      { at: [side * (roof.x - 0.2), -RAISE + 0.08, 0] },
      still,
    );
  }
  g.add(bake(still));
  return g;
}

export const rimMaterial = () => ownClay(LIME, { rough: 0.5, glow: LIME, glowStrength: 0.35 });
