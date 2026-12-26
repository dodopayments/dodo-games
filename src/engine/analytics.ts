import { gameBySlug, type Slug } from '../manifest.ts';

const MEASUREMENT_ID = 'G-GW1LSM5MKF';

declare global {
  interface Window {
    dataLayer?: unknown[];
  }
}

function gtag(..._args: unknown[]): void {
  window.dataLayer ??= [];
  // gtag.js only recognises the `arguments` object itself, not an array.
  // biome-ignore lint/complexity/noArguments: required by gtag.js
  window.dataLayer.push(arguments);
}

export function loadAnalytics(): void {
  const script = document.createElement('script');
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${MEASUREMENT_ID}`;
  document.head.append(script);
  gtag('js', new Date());
  gtag('config', MEASUREMENT_ID);
}

type Extra = Record<string, string | number | boolean>;

/** Event names and parameters are a contract with existing GA4 reports. */
export function gameAnalytics(slug: Slug) {
  const game_name = gameBySlug(slug).gameName;
  return {
    start: (difficulty = 'normal') => gtag('event', 'game_start', { game_name, difficulty }),
    over: (score: number, extra: Extra = {}) => gtag('event', 'game_over', { game_name, score, ...extra }),
    highScore: (score: number) => gtag('event', 'new_high_score', { game_name, score }),
    share: (platform: 'twitter' | 'clipboard') => gtag('event', 'share_score', { game_name, platform }),
    powerUp: (power_up: string) => gtag('event', 'power_up_used', { game_name, power_up }),
    wave: (wave: number) => gtag('event', 'wave_complete', { game_name, wave }),
  };
}

export type GameAnalytics = ReturnType<typeof gameAnalytics>;

export const trackBossMode = (activated: boolean) => gtag('event', 'boss_mode_toggle', { activated });
