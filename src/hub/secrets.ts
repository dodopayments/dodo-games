import { read, write } from '../engine/storage.ts';

export const SECRETS = ['coin', 'dodo', 'sign', 'runway'] as const;
export type Secret = (typeof SECRETS)[number];

const FOUND = 'dodo_secrets_found';
/** Typed on a keyboard, or played on the machine's own stick and buttons. */
const COMBO = ['up', 'up', 'down', 'down', 'left', 'right', 'left', 'right', 'b', 'a'];

const saved = (read(FOUND) ?? '').split(',');
const found = new Set<Secret>(SECRETS.filter((name) => saved.includes(name)));

export function secretsLine(): string {
  if (found.size === 0) return `This page hides ${SECRETS.length} secrets.`;
  if (found.size === SECRETS.length) return `All ${SECRETS.length} secrets found. Back to work.`;
  return `${found.size} of ${SECRETS.length} secrets found.`;
}

export function markFound(name: Secret): void {
  found.add(name);
  write(FOUND, [...found].join(','));
}

/** Follows moves and letters, and reports a word typed anywhere on the page or the classic ten-move code. */
export class Codes {
  private moves: string[] = [];
  private letters = '';

  /** Returns true when this move completes the code. */
  move(name: string): boolean {
    this.moves = [...this.moves, name].slice(-COMBO.length);
    const done = COMBO.every((move, i) => this.moves[i] === move);
    if (done) this.moves = [];
    return done;
  }

  letter(key: string): Secret | null {
    this.letters = (this.letters + key.toLowerCase()).slice(-8);
    const word = SECRETS.find((name) => name !== 'runway' && this.letters.endsWith(name));
    if (word) this.letters = '';
    return word ?? null;
  }
}
