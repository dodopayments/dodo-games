import { describe, expect, it } from 'vitest';
import { createStepper, STEP } from './loop.ts';

function counter() {
  const seen = { steps: 0, frames: 0, alpha: 0 };
  const stepper = createStepper({
    step: () => seen.steps++,
    frame: (alpha) => {
      seen.frames++;
      seen.alpha = alpha;
    },
  });
  return { seen, stepper };
}

describe('createStepper', () => {
  it('runs the same number of steps at 30, 60 and 144 fps', () => {
    for (const fps of [30, 60, 144]) {
      const { seen, stepper } = counter();
      for (let i = 0; i < fps * 10; i++) stepper.advance(1 / fps, true);
      expect(Math.abs(seen.steps - 600)).toBeLessThanOrEqual(1);
    }
  });

  it('draws but does not step while stopped', () => {
    const { seen, stepper } = counter();
    for (let i = 0; i < 30; i++) stepper.advance(STEP, false);
    expect(seen).toMatchObject({ steps: 0, frames: 30 });
  });

  it('drops time after a long stall instead of catching up', () => {
    const { seen, stepper } = counter();
    stepper.advance(20, true);
    expect(seen.steps).toBeLessThanOrEqual(6);
  });

  it('keeps the blend factor in range', () => {
    const { seen, stepper } = counter();
    for (let i = 0; i < 500; i++) {
      stepper.advance(1 / 91, true);
      expect(seen.alpha).toBeGreaterThanOrEqual(0);
      expect(seen.alpha).toBeLessThan(1);
    }
  });
});
