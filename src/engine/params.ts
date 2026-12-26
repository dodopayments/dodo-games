const params = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);

export type Quality = 'high' | 'medium' | 'low';

/** `?seed=` makes a run repeatable. */
export function seedFromUrl(): number | null {
  const seed = Number(params.get('seed'));
  return params.has('seed') && Number.isFinite(seed) ? seed : null;
}

export function qualityFromUrl(): Quality | null {
  const value = params.get('quality');
  return value === 'high' || value === 'medium' || value === 'low' ? value : null;
}

export const forceWebGL = params.get('renderer') === 'webgl';
