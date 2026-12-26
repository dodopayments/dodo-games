const query = typeof matchMedia === 'undefined' ? null : matchMedia('(prefers-reduced-motion: reduce)');

/** Live, so changing the system setting mid-game takes effect at once. */
export const reducedMotion = () => query?.matches ?? false;
