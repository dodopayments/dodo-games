import { type Box3, type PerspectiveCamera, Vector3 } from 'three/webgpu';

/** Screen space taken by HUD and controls, in CSS pixels. */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

const corner = new Vector3();
const right = new Vector3();
const up = new Vector3();

/** Rectangle around the eight corners of `box` on screen, in pixels from the top left. */
export function screenBounds(
  camera: PerspectiveCamera,
  box: Box3,
  viewport: { width: number; height: number },
): { left: number; top: number; right: number; bottom: number } {
  const area = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (let c = 0; c < 8; c++) {
    corner.set(c & 1 ? box.max.x : box.min.x, c & 2 ? box.max.y : box.min.y, c & 4 ? box.max.z : box.min.z);
    corner.project(camera);
    const x = ((corner.x + 1) / 2) * viewport.width;
    const y = ((1 - corner.y) / 2) * viewport.height;
    area.left = Math.min(area.left, x);
    area.right = Math.max(area.right, x);
    area.top = Math.min(area.top, y);
    area.bottom = Math.max(area.bottom, y);
  }
  return area;
}

/**
 * Moves the camera along `direction` until every corner of `box` sits inside the viewport minus `insets`,
 * centred in that area. Works for any aspect ratio, which is what keeps whole boards visible on phones.
 */
export function fitBox(
  camera: PerspectiveCamera,
  box: Box3,
  direction: Vector3,
  viewport: { width: number; height: number },
  insets: Insets,
): void {
  const target = box.getCenter(new Vector3());
  const back = direction.clone().normalize();
  let distance = box.getSize(corner).length();
  const spanX = Math.max(0.2, 2 * (1 - (insets.left + insets.right) / viewport.width));
  const spanY = Math.max(0.2, 2 * (1 - (insets.top + insets.bottom) / viewport.height));
  const centerX = (insets.left - insets.right) / viewport.width;
  const centerY = (insets.bottom - insets.top) / viewport.height;
  camera.aspect = viewport.width / viewport.height;
  camera.updateProjectionMatrix();

  for (let i = 0; i < 14; i++) {
    camera.position.copy(target).addScaledVector(back, distance);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    const area = screenBounds(camera, box, viewport);
    // Back to the -1 to 1 range the camera works in.
    const minX = (area.left / viewport.width) * 2 - 1;
    const maxX = (area.right / viewport.width) * 2 - 1;
    const minY = 1 - (area.bottom / viewport.height) * 2;
    const maxY = 1 - (area.top / viewport.height) * 2;
    distance *= Math.max((maxX - minX) / spanX, (maxY - minY) / spanY);
    const halfHeight = distance * Math.tan((camera.fov * Math.PI) / 360);
    right.setFromMatrixColumn(camera.matrixWorld, 0);
    up.setFromMatrixColumn(camera.matrixWorld, 1);
    target.addScaledVector(right, ((minX + maxX) / 2 - centerX) * halfHeight * camera.aspect);
    target.addScaledVector(up, ((minY + maxY) / 2 - centerY) * halfHeight);
  }
  camera.position.copy(target).addScaledVector(back, distance);
  camera.lookAt(target);
  camera.updateMatrixWorld();
}
