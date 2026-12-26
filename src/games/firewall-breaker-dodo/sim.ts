import { STEP } from '../../engine/loop.ts';
import { clamp } from '../../engine/math.ts';
import { chance, createRng, pick, type Rng, range } from '../../engine/rng.ts';

/** World units, measured like the original court: x runs right from the left wall, y runs down from the top. */
export const COURT = { w: 7.2, h: 10 } as const;

export const RULES = {
  lives: 3,
  maxStars: 3,
  paddleW: COURT.w * 0.2,
  paddleH: COURT.h * 0.02,
  /** Top face of the paddle. */
  paddleY: COURT.h * 0.942,
  wide: 1.6,
  keySpeed: COURT.w * 1.5,
  /** Share of the distance to the pointer covered per second. */
  follow: 22,
  ballR: COURT.w * 0.016,
  slow: 0.6,
  /** How much of the ball's speed turns sideways at the very end of the paddle. */
  english: 0.78,
  dropR: COURT.w * 0.042,
  dropSpeed: COURT.h * 0.28,
  dropChance: 0.16,
  dropChanceChained: 0.1,
  chainDelay: 0.07,
  /** Times the longer side of the exploding brick, centre to centre. */
  chainReach: 1.5,
  nextLayerIn: 0.85,
} as const;

/** L low risk, A anomaly, S suspicious, C critical fraud, H shielded, X explosive. */
export type BrickKind = 'L' | 'A' | 'S' | 'C' | 'H' | 'X';

export const BRICKS: Record<BrickKind, { hp: number; shield: number; score: number }> = {
  L: { hp: 1, shield: 0, score: 10 },
  A: { hp: 1, shield: 0, score: 20 },
  S: { hp: 2, shield: 0, score: 30 },
  C: { hp: 3, shield: 0, score: 50 },
  H: { hp: 2, shield: 1, score: 45 },
  X: { hp: 1, shield: 0, score: 40 },
};

export interface Level {
  name: string;
  sub: string;
  /** Rows whose bricks slide from side to side. */
  moving: number[];
  /** One brick kind per column, `.` for a gap. */
  map: string[];
}

export const LEVELS: Level[] = [
  {
    name: 'Perimeter Scan',
    sub: 'Basic fraud filters online.',
    moving: [],
    map: ['LLLLLLLLL', 'AAAAAAAAA', 'LLLLLLLLL'],
  },
  {
    name: 'Signature Filter',
    sub: 'Known bad patterns stacked up.',
    moving: [],
    map: ['AAAAAAAAA', 'SSSSSSSSS', 'AAAAAAAAA', 'LLLLLLLLL'],
  },
  {
    name: 'Risk Engine',
    sub: 'Critical fraud — three hits deep.',
    moving: [],
    map: ['CCCCCCCCC', 'SSSSSSSSS', 'AAAAAAAAA', 'SSSSSSSSS'],
  },
  {
    name: 'Rolling Audit',
    sub: 'Bricks on the move. Track them.',
    moving: [0, 2],
    map: ['.SSSSSSS.', 'CACACACAC', '.AAAAAAA.', 'LLLLLLLLL'],
  },
  {
    name: 'Hardened Gate',
    sub: 'Shielded nodes — crack the shield first.',
    moving: [],
    map: ['HHHHHHHHH', 'CSCSCSCSC', 'AHAHAHAHA', 'SSSSSSSSS'],
  },
  {
    name: 'Detonation Grid',
    sub: 'Explosive nodes chain-react.',
    moving: [],
    map: ['X.X.X.X.X', 'SSSSSSSSS', 'X.X.X.X.X', 'CCCCCCCCC'],
  },
  {
    name: 'Adaptive Mesh',
    sub: 'Moving shields meet live charges.',
    moving: [1],
    map: ['HSHSHSHSH', '.C.C.C.C.', 'XSXSXSXSX', 'AAAAAAAAA'],
  },
  {
    name: 'Zero Trust',
    sub: 'Everything, everywhere, at once.',
    moving: [1, 3],
    map: ['CHCHCHCHC', '.XSXSXSX.', 'HCHCHCHCH', '.X.X.X.X.', 'SSSSSSSSS'],
  },
  {
    name: 'Core Vault',
    sub: 'The final firewall. Breach it.',
    moving: [1, 3],
    map: ['CCCCCCCCC', '.HXHXHXH.', 'CSCSCSCSC', '.XHXHXHX.', 'CCCCCCCCC'],
  },
];

export const levelAt = (level: number): Level => {
  const found = LEVELS[level - 1];
  if (!found) throw new Error(`There is no level ${level}`);
  return found;
};

const COLS = 9;
const GAP = COURT.w * 0.008;
const WALL_TOP = COURT.h * 0.085;
const WALL_BOTTOM = COURT.h * 0.46;
export const BRICK_W = (COURT.w - GAP * (COLS + 1)) / COLS;
/** How far a sliding brick strays from its column. */
const SLIDE = BRICK_W * 0.85;
const SLIDE_RATE = 1.1;

/** `x` and `y` are the top left corner. */
export interface Brick {
  id: number;
  kind: BrickKind;
  col: number;
  row: number;
  x: number;
  y: number;
  h: number;
  hp: number;
  shield: number;
  moving: boolean;
  /** Where a sliding brick is in its swing, in radians. */
  phase: number;
}

/** Speeds are at full pace: the rate limiter slows travel, not the stored speed. */
export interface Ball {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export type PowerUp = 'shield' | 'twofa' | 'ratelimiter';
const POWER_UPS: PowerUp[] = ['shield', 'twofa', 'ratelimiter'];
/** Seconds each one lasts. The extra ball has no clock. */
export const DURATION = { shield: 10, ratelimiter: 8 } as const;

export interface Drop {
  id: number;
  type: PowerUp;
  x: number;
  y: number;
}

export interface State {
  tick: number;
  rng: Rng;
  phase: 'play' | 'won' | 'lost';
  level: number;
  score: number;
  lives: number;
  /** Bricks broken since the ball last touched the paddle. */
  combo: number;
  bestCombo: number;
  /** What the star rating of this layer looks at. */
  layerCombo: number;
  layerLosses: number;
  /** Rating of the layer cleared last. */
  stars: number;
  /** Seconds until the next layer is built. 0 while one is standing. */
  nextIn: number;
  /** `x` is the middle. */
  paddle: { x: number; w: number };
  balls: Ball[];
  bricks: Brick[];
  drops: Drop[];
  /** Bricks about to be set off by an explosion. */
  chain: { brick: number; in: number }[];
  /** Seconds left on the wide paddle and the slow ball. */
  wide: number;
  slow: number;
  nextId: number;
}

export interface Controls {
  /** -1, 0 or 1 from the keys. */
  move: number;
  /** Court x the pointer asks for, or null when the pointer is not steering. */
  aim: number | null;
}

/** Positions are court units. `brick` is a copy from just before it broke. */
export type FirewallEvent =
  | { type: 'wall'; x: number; y: number }
  | { type: 'paddle'; x: number; combo: number }
  | { type: 'shield'; brick: Brick }
  | { type: 'crack'; brick: Brick }
  | { type: 'break'; brick: Brick; points: number; combo: number; chained: boolean }
  | { type: 'drop'; power: PowerUp; x: number; y: number }
  | { type: 'power'; power: PowerUp; x: number; y: number }
  | { type: 'clear'; level: number; stars: number }
  | { type: 'layer'; level: number }
  | { type: 'miss'; left: number }
  | { type: 'won' }
  | { type: 'lost' };

export const ballSpeed = (level: number) => COURT.h * Math.min(0.95, 0.6 + (level - 1) * 0.032);

export const comboMultiplier = (combo: number) => 1 + Math.min(combo, 20) * 0.12;

export const brickCentre = (brick: Brick) => ({ x: brick.x + BRICK_W / 2, y: brick.y + brick.h / 2 });

export function createState(seed: number): State {
  const state: State = {
    tick: 0,
    rng: createRng(seed),
    phase: 'play',
    level: 1,
    score: 0,
    lives: RULES.lives,
    combo: 0,
    bestCombo: 0,
    layerCombo: 0,
    layerLosses: 0,
    stars: 0,
    nextIn: 0,
    paddle: { x: COURT.w / 2, w: RULES.paddleW },
    balls: [],
    bricks: [],
    drops: [],
    chain: [],
    wide: 0,
    slow: 0,
    nextId: 1,
  };
  buildLayer(state, 1);
  return state;
}

/** Puts up a layer and serves a ball. Power-ups and the combo do not carry over. */
export function buildLayer(state: State, level: number): void {
  const { map, moving } = levelAt(level);
  const rowH = (WALL_BOTTOM - WALL_TOP) / map.length;
  state.level = level;
  state.bricks = map.flatMap((line, row) =>
    [...line].flatMap((mark, col) => {
      if (mark === '.') return [];
      const kind = mark as BrickKind;
      const brick: Brick = {
        id: state.nextId++,
        kind,
        col,
        row,
        x: columnX(col),
        y: WALL_TOP + row * rowH,
        h: rowH - GAP,
        hp: BRICKS[kind].hp,
        shield: BRICKS[kind].shield,
        moving: moving.includes(row),
        phase: range(state.rng, 0, Math.PI * 2),
      };
      if (brick.moving) slide(brick);
      return [brick];
    }),
  );
  state.drops = [];
  state.chain = [];
  state.wide = state.slow = 0;
  state.combo = state.layerCombo = state.layerLosses = 0;
  state.nextIn = 0;
  state.paddle = { x: COURT.w / 2, w: RULES.paddleW };
  serve(state);
}

const columnX = (col: number) => GAP + col * (BRICK_W + GAP);

function slide(brick: Brick): void {
  brick.x = clamp(columnX(brick.col) + Math.sin(brick.phase) * SLIDE, 0, COURT.w - BRICK_W);
}

function newBall(state: State, x: number, y: number): Ball {
  const speed = ballSpeed(state.level);
  const angle = range(state.rng, -0.4, 0.4);
  return { id: state.nextId++, x, y, vx: Math.sin(angle) * speed, vy: -Math.cos(angle) * speed };
}

function serve(state: State): void {
  state.balls = [newBall(state, state.paddle.x, RULES.paddleY - RULES.ballR - 0.026)];
}

export function step(state: State, input: Controls): FirewallEvent[] {
  const events: FirewallEvent[] = [];
  state.tick++;
  if (state.phase !== 'play') return events;
  movePaddle(state, input);
  runTimers(state);
  for (const brick of state.bricks) {
    if (!brick.moving) continue;
    brick.phase += SLIDE_RATE * STEP;
    slide(brick);
  }
  if (state.nextIn > 0) {
    state.nextIn -= STEP;
    if (state.nextIn > 0) return events;
    buildLayer(state, state.level + 1);
    events.push({ type: 'layer', level: state.level });
    return events;
  }
  moveDrops(state, events);
  runChain(state, events);
  state.balls = state.balls.filter((ball) => moveBall(state, ball, events));
  if (state.balls.length === 0) miss(state, events);
  else if (state.bricks.length === 0) clearLayer(state, events);
  return events;
}

function movePaddle(state: State, input: Controls): void {
  const { paddle } = state;
  paddle.x += input.move * RULES.keySpeed * STEP;
  if (input.aim !== null) paddle.x += (input.aim - paddle.x) * RULES.follow * STEP;
  fitPaddle(state);
}

function fitPaddle(state: State): void {
  const { paddle } = state;
  paddle.w = RULES.paddleW * (state.wide > 0 ? RULES.wide : 1);
  paddle.x = clamp(paddle.x, paddle.w / 2, COURT.w - paddle.w / 2);
}

function runTimers(state: State): void {
  state.slow = Math.max(0, state.slow - STEP);
  if (state.wide === 0) return;
  state.wide = Math.max(0, state.wide - STEP);
  fitPaddle(state);
}

function moveDrops(state: State, events: FirewallEvent[]): void {
  const { paddle } = state;
  const reach = paddle.w / 2 + RULES.dropR * 0.4;
  const half = RULES.dropR * 0.5;
  state.drops = state.drops.filter((drop) => {
    drop.y += RULES.dropSpeed * STEP;
    const caught =
      drop.y + half >= RULES.paddleY &&
      drop.y - half <= RULES.paddleY + RULES.paddleH &&
      Math.abs(drop.x - paddle.x) <= reach;
    if (!caught) return drop.y < COURT.h + RULES.dropR;
    applyPower(state, drop.type);
    events.push({ type: 'power', power: drop.type, x: drop.x, y: drop.y });
    return false;
  });
}

function applyPower(state: State, power: PowerUp): void {
  if (power === 'shield') {
    state.wide = DURATION.shield;
    fitPaddle(state);
  } else if (power === 'ratelimiter') {
    state.slow = DURATION.ratelimiter;
  } else {
    const source = state.balls[0];
    if (!source) return;
    const twin = newBall(state, source.x, source.y);
    twin.vx = -source.vx || Math.sin(0.5) * ballSpeed(state.level);
    state.balls.push(twin);
  }
}

function runChain(state: State, events: FirewallEvent[]): void {
  if (state.chain.length === 0) return;
  const due: number[] = [];
  state.chain = state.chain.filter((link) => {
    link.in -= STEP;
    if (link.in > 0) return true;
    due.push(link.brick);
    return false;
  });
  for (const id of due) {
    const brick = state.bricks.find((b) => b.id === id);
    if (brick) breakBrick(state, brick, true, events);
  }
}

/** Returns false once the ball has dropped out of the court. */
function moveBall(state: State, ball: Ball, events: FirewallEvent[]): boolean {
  const r = RULES.ballR;
  const pace = STEP * (state.slow > 0 ? RULES.slow : 1);
  const fromX = ball.x;
  const fromY = ball.y;
  ball.x += ball.vx * pace;
  ball.y += ball.vy * pace;

  if (ball.x < r || ball.x > COURT.w - r) {
    const left = ball.x < r;
    ball.x = left ? r : COURT.w - r;
    ball.vx = Math.abs(ball.vx) * (left ? 1 : -1);
    events.push({ type: 'wall', x: left ? 0 : COURT.w, y: ball.y });
  }
  if (ball.y < r) {
    ball.y = r;
    ball.vy = Math.abs(ball.vy);
    events.push({ type: 'wall', x: ball.x, y: 0 });
  }
  hitPaddle(state, ball, events);

  // One brick per ball and step, first in reading order, as in the original.
  for (const brick of state.bricks) {
    const dx = ball.x - clamp(ball.x, brick.x, brick.x + BRICK_W);
    const dy = ball.y - clamp(ball.y, brick.y, brick.y + brick.h);
    if (dx * dx + dy * dy > r * r) continue;
    const besideX = fromX < brick.x || fromX > brick.x + BRICK_W;
    const besideY = fromY < brick.y || fromY > brick.y + brick.h;
    if (besideX && !besideY) ball.vx = -ball.vx;
    else ball.vy = -ball.vy;
    hitBrick(state, brick, events);
    break;
  }
  return ball.y - r <= COURT.h + r * 2;
}

function hitPaddle(state: State, ball: Ball, events: FirewallEvent[]): void {
  const { paddle } = state;
  const r = RULES.ballR;
  if (ball.vy <= 0 || ball.y + r < RULES.paddleY || ball.y - r > RULES.paddleY + RULES.paddleH) return;
  if (Math.abs(ball.x - paddle.x) > paddle.w / 2 + r) return;
  const speed = ballSpeed(state.level);
  const offset = clamp((ball.x - paddle.x) / (paddle.w / 2), -1, 1);
  ball.vx = offset * speed * RULES.english;
  ball.vy = -Math.sqrt(speed * speed - ball.vx * ball.vx);
  ball.y = RULES.paddleY - r - 0.0065;
  events.push({ type: 'paddle', x: ball.x, combo: state.combo });
  state.combo = 0;
}

function hitBrick(state: State, brick: Brick, events: FirewallEvent[]): void {
  if (brick.shield > 0) {
    brick.shield--;
    events.push({ type: 'shield', brick: { ...brick } });
    return;
  }
  if (brick.hp > 1) {
    brick.hp--;
    events.push({ type: 'crack', brick: { ...brick } });
    return;
  }
  breakBrick(state, brick, false, events);
}

function breakBrick(state: State, brick: Brick, chained: boolean, events: FirewallEvent[]): void {
  state.bricks = state.bricks.filter((b) => b !== brick);
  state.combo++;
  state.layerCombo = Math.max(state.layerCombo, state.combo);
  state.bestCombo = Math.max(state.bestCombo, state.combo);
  const points = Math.round(BRICKS[brick.kind].score * comboMultiplier(state.combo));
  state.score += points;
  events.push({ type: 'break', brick: { ...brick }, points, combo: state.combo, chained });

  if (chance(state.rng, chained ? RULES.dropChanceChained : RULES.dropChance)) {
    const drop: Drop = {
      id: state.nextId++,
      type: pick(state.rng, POWER_UPS),
      x: brick.x + BRICK_W / 2,
      y: brick.y + brick.h,
    };
    state.drops.push(drop);
    events.push({ type: 'drop', power: drop.type, x: drop.x, y: drop.y });
  }
  if (brick.kind === 'X') lightNeighbours(state, brick);
}

function lightNeighbours(state: State, brick: Brick): void {
  const from = brickCentre(brick);
  const reach = Math.max(BRICK_W, brick.h) * RULES.chainReach;
  for (const other of state.bricks) {
    const at = brickCentre(other);
    if (Math.hypot(at.x - from.x, at.y - from.y) <= reach) {
      state.chain.push({ brick: other.id, in: RULES.chainDelay });
    }
  }
}

function miss(state: State, events: FirewallEvent[]): void {
  state.combo = 0;
  state.layerLosses++;
  state.lives--;
  events.push({ type: 'miss', left: state.lives });
  if (state.lives > 0) {
    serve(state);
    return;
  }
  state.phase = 'lost';
  events.push({ type: 'lost' });
}

function clearLayer(state: State, events: FirewallEvent[]): void {
  state.stars = state.layerLosses > 0 ? 1 : state.layerCombo >= 6 ? RULES.maxStars : 2;
  events.push({ type: 'clear', level: state.level, stars: state.stars });
  state.balls = [];
  state.drops = [];
  if (state.level >= LEVELS.length) {
    state.phase = 'won';
    events.push({ type: 'won' });
    return;
  }
  state.nextIn = RULES.nextLayerIn;
}
