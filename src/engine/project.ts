import { type Object3D, Vector3 } from 'three/webgpu';
import type { Stage } from './stage.ts';

const v = new Vector3();
const edge = new Vector3();

/** World position to client pixels. `visible` is false behind the camera. */
export function toScreen(stage: Stage, world: Vector3): { x: number; y: number; visible: boolean } {
  v.copy(world).project(stage.camera);
  return {
    x: ((v.x + 1) / 2) * stage.viewport.width,
    y: ((1 - v.y) / 2) * stage.viewport.height,
    visible: v.z < 1,
  };
}

export interface Target<T> {
  id: T;
  position: Vector3 | Object3D;
  /** World-space size of the thing being picked. */
  radius: number;
}

/**
 * Picks the target whose on-screen circle is nearest to the pointer. `tolerance` adds a fixed number of
 * pixels around each one, so small or fast things stay tappable however far the camera is.
 */
export function pickTarget<T>(
  stage: Stage,
  x: number,
  y: number,
  targets: Iterable<Target<T>>,
  tolerance = 12,
): T | null {
  let best: T | null = null;
  let bestDistance = Infinity;
  for (const target of targets) {
    const world =
      target.position instanceof Vector3 ? target.position : target.position.getWorldPosition(edge);
    const center = toScreen(stage, world);
    if (!center.visible) continue;
    const depth = v.copy(world).applyMatrix4(stage.camera.matrixWorldInverse).z;
    const pixels =
      (target.radius * stage.viewport.height) /
      (2 * Math.tan((stage.camera.fov * Math.PI) / 360) * Math.max(0.01, -depth));
    const distance = Math.hypot(center.x - x, center.y - y) - pixels;
    if (distance <= tolerance && distance < bestDistance) {
      bestDistance = distance;
      best = target.id;
    }
  }
  return best;
}

/** Where a pointer ray crosses a horizontal or vertical plane through the origin offset by `at`. */
export function pointerOnPlane(stage: Stage, x: number, y: number, normal: Vector3, at = 0): Vector3 | null {
  const { camera, viewport } = stage;
  edge.set((x / viewport.width) * 2 - 1, 1 - (y / viewport.height) * 2, 0.5).unproject(camera);
  const direction = edge.sub(camera.position).normalize();
  const facing = direction.dot(normal);
  if (Math.abs(facing) < 1e-6) return null;
  const distance = (at - camera.position.dot(normal)) / facing;
  return distance < 0 ? null : camera.position.clone().addScaledVector(direction, distance);
}
