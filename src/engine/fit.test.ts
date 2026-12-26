import { Box3, PerspectiveCamera, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { fitBox } from './fit.ts';

const board = new Box3(new Vector3(-5, 0, -8), new Vector3(5, 1, 8));

describe('fitBox', () => {
  it.each([
    ['desktop', 1280, 720],
    ['ultrawide', 2560, 1080],
    ['phone', 390, 844],
    ['small phone', 360, 640],
  ])('keeps the whole board inside the free area on %s', (_name, width, height) => {
    const camera = new PerspectiveCamera(35);
    const insets = { top: 80, right: 16, bottom: 110, left: 16 };
    fitBox(camera, board, new Vector3(0, 1, 0.7), { width, height }, insets);
    for (let i = 0; i < 8; i++) {
      const p = new Vector3(i & 1 ? 5 : -5, i & 2 ? 1 : 0, i & 4 ? 8 : -8).project(camera);
      const x = ((p.x + 1) / 2) * width;
      const y = ((1 - p.y) / 2) * height;
      expect(x).toBeGreaterThan(insets.left - 2);
      expect(x).toBeLessThan(width - insets.right + 2);
      expect(y).toBeGreaterThan(insets.top - 2);
      expect(y).toBeLessThan(height - insets.bottom + 2);
    }
  });
});
