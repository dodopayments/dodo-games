import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  BufferAttribute,
  type BufferGeometry,
  CapsuleGeometry,
  ConeGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  type Material,
  Mesh,
  type Object3D,
  Shape,
  SphereGeometry,
  TorusGeometry,
} from 'three/webgpu';

const geometries = new Map<string, BufferGeometry>();

function shared(key: string, make: () => BufferGeometry): BufferGeometry {
  let geometry = geometries.get(key);
  if (!geometry) {
    geometry = make();
    geometries.set(key, geometry);
  }
  return geometry;
}

/** Box with softened edges. The default shape for almost everything, because hard edges look unfinished in 3D. */
export const roundedBox = (
  w: number,
  h: number,
  d: number,
  radius = Math.min(w, h, d) * 0.18,
  segments = 3,
) =>
  shared(
    `rbox ${w} ${h} ${d} ${radius} ${segments}`,
    () => new RoundedBoxGeometry(w, h, d, segments, radius),
  );

export const sphere = (radius: number, segments = 24) =>
  shared(
    `sphere ${radius} ${segments}`,
    () => new SphereGeometry(radius, segments, Math.ceil(segments * 0.7)),
  );

export const cylinder = (top: number, bottom: number, height: number, segments = 28) =>
  shared(
    `cylinder ${top} ${bottom} ${height} ${segments}`,
    () => new CylinderGeometry(top, bottom, height, segments),
  );

export const cone = (radius: number, height: number, segments = 20) =>
  shared(`cone ${radius} ${height} ${segments}`, () => new ConeGeometry(radius, height, segments));

export const capsule = (radius: number, length: number) =>
  shared(`capsule ${radius} ${length}`, () => new CapsuleGeometry(radius, length, 6, 18));

export const torus = (radius: number, tube: number, arc = Math.PI * 2) =>
  shared(`torus ${radius} ${tube} ${arc}`, () => new TorusGeometry(radius, tube, 12, 36, arc));

/** Extrudes a closed outline given as [x, y] points, centred on z. */
export function extruded(
  key: string,
  points: [number, number][],
  depth: number,
  bevel = 0.03,
): BufferGeometry {
  return shared(`extrude ${key} ${depth} ${bevel}`, () => {
    const shape = new Shape();
    points.forEach(([x, y], i) => {
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    });
    shape.closePath();
    const geometry = new ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: bevel > 0,
      bevelSize: bevel,
      bevelThickness: bevel,
      bevelSegments: 2,
      steps: 1,
    });
    geometry.translate(0, 0, -depth / 2);
    return geometry;
  });
}

export interface PartOptions {
  at?: [number, number, number];
  turn?: [number, number, number];
  scale?: [number, number, number] | number;
  shadow?: boolean;
}

/** Mesh that casts and receives shadows, placed and optionally parented in one call. */
export function part(
  geometry: BufferGeometry,
  material: Material | Material[],
  options: PartOptions = {},
  parent?: Object3D,
): Mesh {
  const mesh = new Mesh(geometry, material);
  if (options.at) mesh.position.set(...options.at);
  if (options.turn) mesh.rotation.set(...options.turn);
  if (typeof options.scale === 'number') mesh.scale.setScalar(options.scale);
  else if (options.scale) mesh.scale.set(...options.scale);
  mesh.castShadow = mesh.receiveShadow = options.shadow ?? true;
  parent?.add(mesh);
  return mesh;
}

export function group(at: [number, number, number] = [0, 0, 0], parent?: Object3D): Group {
  const g = new Group();
  g.position.set(...at);
  parent?.add(g);
  return g;
}

/**
 * Melts a still model into one mesh per material, so it costs a handful of draw calls instead of dozens.
 * Clone the result freely: clones share the geometry.
 */
export function bake(model: Object3D): Group {
  model.updateMatrixWorld(true);
  const inverse = model.matrixWorld.clone().invert();
  const byMaterial = new Map<Material, { pieces: BufferGeometry[]; shadow: boolean }>();
  model.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    const add = (geometry: BufferGeometry, material: Material) => {
      const piece = geometry.index ? geometry.toNonIndexed() : geometry.clone();
      for (const name of Object.keys(piece.attributes)) {
        if (!['position', 'normal', 'uv'].includes(name)) piece.deleteAttribute(name);
      }
      piece.clearGroups();
      piece.applyMatrix4(node.matrixWorld).applyMatrix4(inverse);
      const entry = byMaterial.get(material) ?? { pieces: [], shadow: false };
      entry.pieces.push(piece);
      entry.shadow ||= node.castShadow;
      byMaterial.set(material, entry);
    };
    if (!Array.isArray(node.material)) {
      add(node.geometry, node.material);
      return;
    }
    const flat: BufferGeometry = node.geometry.toNonIndexed();
    for (const { start, count, materialIndex } of node.geometry.groups) {
      const piece = flat.clone();
      for (const [name, attribute] of Object.entries(piece.attributes)) {
        const size = attribute.itemSize;
        const slice = attribute.array.slice(start * size, (start + count) * size);
        piece.setAttribute(name, new BufferAttribute(slice, size));
      }
      add(piece, node.material[materialIndex ?? 0]);
    }
  });
  const baked = new Group();
  for (const [material, { pieces, shadow }] of byMaterial) {
    const merged = mergeGeometries(pieces);
    if (!merged) throw new Error('bake() could not merge these shapes');
    part(merged, material, { shadow }, baked);
  }
  return baked;
}
