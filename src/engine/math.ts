export const TAU = Math.PI * 2;

export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Frame-rate independent smoothing: how far to move toward a target in `dt` at `rate` per second. */
export const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

export const approach = (value: number, target: number, rate: number, dt: number) =>
  lerp(value, target, damp(rate, dt));

export const smoothstep = (edge0: number, edge1: number, x: number) => {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

export const easeOutBack = (t: number, overshoot = 1.70158) => {
  const u = t - 1;
  return 1 + (overshoot + 1) * u * u * u + overshoot * u * u;
};

export const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

export const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
