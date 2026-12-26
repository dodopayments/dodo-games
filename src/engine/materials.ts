import {
  Color,
  type ColorRepresentation,
  MeshStandardNodeMaterial,
  type Side,
  type Texture,
} from 'three/webgpu';

export const LIME = '#C6FE1E';
export const INK = '#0D0D0D';

export interface ClayOptions {
  rough?: number;
  metal?: number;
  /** Glow colour. Anything with `glow` feeds the bloom pass. */
  glow?: ColorRepresentation;
  glowStrength?: number;
  flat?: boolean;
  opacity?: number;
  map?: Texture;
  side?: Side;
}

const cache = new Map<string, MeshStandardNodeMaterial>();

/** Matte moulded-plastic look shared by every game. Same options give the same material, so meshes batch well. */
export function clay(color: ColorRepresentation, options: ClayOptions = {}): MeshStandardNodeMaterial {
  const key = JSON.stringify([
    new Color(color).getHex(),
    options.rough,
    options.metal,
    options.glow === undefined ? null : new Color(options.glow).getHex(),
    options.glowStrength,
    options.flat,
    options.opacity,
    options.map?.uuid,
    options.side,
  ]);
  const hit = cache.get(key);
  if (hit) return hit;
  const material = ownClay(color, options);
  cache.set(key, material);
  return material;
}

/** Same look, but a private copy that can be animated without affecting other meshes. */
export function ownClay(color: ColorRepresentation, options: ClayOptions = {}): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial({
    color,
    roughness: options.rough ?? 0.62,
    metalness: options.metal ?? 0,
    flatShading: options.flat ?? false,
  });
  if (options.glow !== undefined) {
    material.emissive = new Color(options.glow);
    material.emissiveIntensity = options.glowStrength ?? 1;
  }
  if (options.opacity !== undefined && options.opacity < 1) {
    material.transparent = true;
    material.opacity = options.opacity;
    material.depthWrite = false;
  }
  if (options.map) material.map = options.map;
  if (options.side !== undefined) material.side = options.side;
  return material;
}
