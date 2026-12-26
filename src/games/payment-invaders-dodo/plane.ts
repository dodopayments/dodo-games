import type { Vector3 } from 'three/webgpu';
import { FIELD } from './sim.ts';

/** Field pixels per world unit. */
export const UNIT = 40;

/** The flat plane the rules run on, laid at y = 0 with the ship's end towards the camera. */
export class Plane {
  /** Stretches the picture away from the camera on tall screens. The rules never see it. */
  depth = 1;

  x(px: number): number {
    return (px - FIELD.w / 2) / UNIT;
  }

  z(py: number): number {
    return ((py - FIELD.h / 2) / UNIT) * this.depth;
  }

  place(out: Vector3, px: number, height: number, py: number): Vector3 {
    return out.set(this.x(px), height, this.z(py));
  }
}
