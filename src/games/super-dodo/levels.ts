/**
 * The three places as plain data. One unit is about the height of the dodo's body. x runs right, y runs up, and the
 * `y` of anything to stand on is its top.
 */
export type Point = readonly [x: number, y: number];

/** Solid on every side. Without `h` it reaches down out of sight. */
export interface Block {
  x: number;
  y: number;
  w: number;
  h?: number;
  /** Units per second that a conveyor carries things along. */
  belt?: number;
}

export type DeckKind = 'ledge' | 'spring' | 'tray' | 'lift' | 'slab';

/** Can be jumped through from below. Springs throw the dodo up, slabs crumble under it. */
export interface Deck {
  kind: DeckKind;
  x: number;
  y: number;
  w: number;
  /** Furthest offset from `x` and `y`, reached and left again once every `seconds`. */
  move?: { x: number; y: number; seconds: number; phase?: number };
}

/** A beam from the ground at `y` up to `y + h`. */
export interface Laser {
  x: number;
  y: number;
  h: number;
  on: number;
  off: number;
  phase?: number;
}

/** Rising air above a vent. It carries an open cape. */
export interface Draft {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type FoeKind = 'bot' | 'parcel' | 'phish';

/** `x` is the left end of a patrol `reach` long, or the place a phish hovers at. */
export interface FoePlan {
  kind: FoeKind;
  x: number;
  y: number;
  reach: number;
}

export type Power = 'shield' | 'payout';

export interface Level {
  /** Sent to analytics. Never changes once shipped. */
  id: string;
  name: string;
  note: string;
  /** Time until the bank's cut-off. */
  seconds: number;
  /** Falling below this loses a life. */
  bottom: number;
  start: Point;
  checkpoint: Point;
  /** Left edge of the deposit box. */
  box: Point;
  blocks: Block[];
  decks: Deck[];
  lasers: Laser[];
  drafts: Draft[];
  foes: FoePlan[];
  bubbles: { x: number; y: number; power: Power }[];
  coins: Point[];
  receipts: Point[];
  signs: { x: number; y: number; text: string }[];
}

const block = (x: number, y: number, w: number, rest: Partial<Block> = {}): Block => ({ x, y, w, ...rest });
const deck = (kind: DeckKind, x: number, y: number, w: number, move?: Deck['move']): Deck => ({
  kind,
  x,
  y,
  w,
  ...(move && { move }),
});
const foe = (kind: FoeKind, x: number, y: number, reach = 0): FoePlan => ({ kind, x, y, reach });

/** Coins from one point to another in a straight line. */
function line(count: number, from: Point, to: Point): Point[] {
  return Array.from({ length: count }, (_, i) => {
    const t = count === 1 ? 0 : i / (count - 1);
    return [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t] as const;
  });
}

/** Coins along a jump from one point to another that rises `up` above the straight line. */
function arc(count: number, from: Point, to: Point, up: number): Point[] {
  return line(count, from, to).map(([x, y], i) => {
    const t = count === 1 ? 0.5 : i / (count - 1);
    return [x, y + 4 * up * t * (1 - t)] as const;
  });
}

const street: Level = {
  id: 'checkout-street',
  name: 'Checkout Street',
  note: 'Rooftops, 9 am',
  seconds: 150,
  bottom: -7,
  start: [2, 0],
  checkpoint: [134, 1.6],
  box: [309.6, 3],
  blocks: [
    block(-14, 0, 32),
    block(-12.6, 2.4, 2.6, { h: 2.4 }),
    block(18, 1.6, 7),
    block(25, 0, 9),
    block(37.4, 0.8, 9.6),
    block(50.6, 0, 8),
    block(63.4, 5.2, 10),
    block(83, 3, 10),
    block(110, 6, 13),
    block(131, 1.6, 12),
    block(146, 1.6, 6.4),
    block(149, 3.4, 2, { h: 1.8 }),
    block(175, 3, 12),
    block(190.6, 2, 26),
    block(226, 1, 8),
    block(244.6, 5.6, 9),
    block(263.6, 2.4, 11),
    block(281.6, 7, 8.4),
    block(299.6, 3, 13),
    block(312.6, 15, 14),
  ],
  decks: [
    deck('ledge', 40, 3.7, 3.4),
    deck('ledge', 45, 6.2, 3.4),
    deck('ledge', 52, 7.6, 3.2),
    deck('spring', 59.6, 0.4, 3),
    deck('ledge', 96.2, 4.6, 3.2),
    deck('ledge', 100.8, 6.4, 3.2),
    deck('ledge', 105.4, 7.6, 3.2),
    deck('ledge', 125, 0.2, 2.8),
    deck('spring', 153.6, 1, 3),
    deck('spring', 160.8, 1, 3),
    deck('spring', 168, 1, 3),
    deck('ledge', 235.4, 3, 3.2),
    deck('ledge', 240, 4.6, 3.2),
    deck('spring', 276.6, 1.2, 3),
  ],
  lasers: [],
  drafts: [],
  foes: [
    foe('bot', 27, 0, 5.4),
    foe('bot', 52, 0, 5),
    foe('parcel', 85.6, 3, 5),
    foe('phish', 117.5, 10.4),
    foe('bot', 137, 1.6, 4.6),
    foe('parcel', 178, 3, 6),
    foe('bot', 196, 2, 4),
    foe('bot', 203, 2, 4),
    foe('bot', 210, 2, 4),
    foe('phish', 230.5, 6.2),
    foe('parcel', 246.8, 5.6, 4.4),
    foe('bot', 265.2, 2.4, 3.4),
    foe('bot', 269.6, 2.4, 3.4),
    foe('phish', 286, 11.6),
  ],
  bubbles: [
    { x: 112.4, y: 8.3, power: 'shield' },
    { x: 188.8, y: 5.4, power: 'payout' },
  ],
  coins: [
    ...line(5, [6, 0.7], [11, 0.7]),
    ...arc(5, [15, 1], [20.6, 2.4], 2),
    ...arc(5, [33.4, 1.2], [38.4, 1.8], 2),
    ...line(3, [40.6, 4.4], [42.8, 4.4]),
    ...line(3, [45.6, 6.9], [47.8, 6.9]),
    ...arc(5, [46.2, 1.8], [51.6, 1], 2),
    ...arc(6, [61, 2.4], [66, 6.2], 2.6),
    ...arc(9, [72, 7], [84.6, 4], 2.6),
    ...arc(5, [92.4, 4.2], [97.4, 5.4], 1.4),
    ...line(2, [101.8, 7.2], [103, 7.2]),
    ...line(2, [106.4, 8.4], [107.6, 8.4]),
    ...arc(8, [122, 7.6], [132, 2.8], 2.4),
    ...arc(5, [142, 2.8], [147, 2.8], 2),
    ...arc(5, [155.4, 3.2], [162, 3.2], 3.6),
    ...arc(5, [162.8, 3.2], [169.2, 3.2], 3.6),
    ...arc(5, [170.4, 3.4], [176.4, 4.4], 3.2),
    ...line(4, [179.4, 6.2], [183, 6.2]),
    ...line(12, [193, 2.8], [214, 2.8]),
    ...arc(8, [215.6, 3.8], [227, 2.4], 2.8),
    ...line(2, [236.4, 3.8], [237.6, 3.8]),
    ...line(2, [241, 5.4], [242.2, 5.4]),
    ...line(3, [247.8, 8.6], [250.4, 8.6]),
    ...arc(9, [253, 7.4], [264.6, 3.4], 2.6),
    ...arc(6, [278, 3.2], [283.4, 8], 3),
    ...arc(9, [289.4, 8.6], [300.6, 4], 2.4),
    ...line(4, [303, 3.8], [307, 3.8]),
  ],
  receipts: [
    [-11.3, 3.4],
    [53.6, 8.6],
    [126.4, 1.2],
  ],
  signs: [
    { x: 4.4, y: 0, text: 'BANK THIS WAY' },
    { x: 67.6, y: 5.2, text: 'HOLD JUMP TO GLIDE' },
  ],
};

/** The housing above a laser gate, so nobody hops over the beam. */
const gate = (x: number, y: number) => block(x - 0.6, 15, 1.2, { h: 15 - y });

const vault: Level = {
  id: 'the-vault',
  name: 'The Vault',
  note: 'Machine room, noon',
  seconds: 170,
  bottom: -7,
  start: [0, 0],
  checkpoint: [107, 0.6],
  box: [250, 3],
  blocks: [
    block(-8, 0, 30),
    gate(16, 4.2),
    block(32, 0.6, 7.6),
    block(43.6, 6, 9, { h: 1.2 }),
    block(44.4, 0.6, 7.4),
    gate(48, 10),
    block(55, 5, 12, { belt: -2.2 }),
    block(78.6, 6, 9.4),
    block(90, 0.6, 26),
    block(92.4, 6.4, 9.2, { h: 1 }),
    block(121, 5.6, 3.6, { h: 1.2 }),
    block(129.8, 10.4, 10),
    block(143.4, -1, 3.2),
    block(152.4, 4, 9),
    block(163.6, 4, 9, { belt: 2.2 }),
    gate(168, 8.2),
    block(182.6, 4.6, 8.6),
    block(193.6, 3, 24),
    gate(199.4, 7.2),
    gate(208, 7.2),
    block(222.6, 7, 6),
    block(237.4, 3, 15.6),
    block(253, 17, 14),
  ],
  decks: [
    deck('tray', 22.8, 0, 3, { x: 5.4, y: 0, seconds: 4.4 }),
    deck('lift', 40.2, 0.6, 2.8, { x: 0, y: 5.4, seconds: 5 }),
    deck('lift', 52.7, 0.6, 2.2, { x: 0, y: 4.6, seconds: 4.6 }),
    deck('ledge', 62.6, 9.8, 3),
    deck('tray', 68.2, 4.4, 2.8, { x: 0, y: 2.6, seconds: 4 }),
    deck('tray', 72.4, 6, 2.8, { x: 2.8, y: 0, seconds: 4.2 }),
    deck('lift', 117, 0.6, 2.8, { x: 0, y: 5, seconds: 4.8 }),
    deck('lift', 125.8, 5.6, 2.8, { x: 0, y: 5, seconds: 4.8, phase: 0.4 }),
    deck('lift', 148, -1, 2.8, { x: 0, y: 5.2, seconds: 5 }),
    deck('tray', 173.4, 4, 2.8, { x: 5.6, y: 0, seconds: 4.6 }),
    deck('lift', 218.4, 3, 2.8, { x: 0, y: 4.4, seconds: 4.6 }),
  ],
  lasers: [
    { x: 16, y: 0, h: 4.2, on: 1.3, off: 1.7 },
    { x: 48, y: 6, h: 4, on: 1.3, off: 1.7 },
    { x: 95, y: 0.6, h: 4.8, on: 1.4, off: 1.6 },
    { x: 99.4, y: 0.6, h: 4.8, on: 1.4, off: 1.6, phase: 0.6 },
    { x: 168, y: 4, h: 4.2, on: 1.2, off: 1.6 },
    { x: 199.4, y: 3, h: 4.2, on: 1.4, off: 1.4 },
    { x: 208, y: 3, h: 4.2, on: 1.4, off: 1.4, phase: 0.5 },
  ],
  drafts: [],
  foes: [
    foe('bot', 33, 0.6, 4.8),
    foe('bot', 58, 5, 5),
    foe('parcel', 80.2, 6, 5.6),
    foe('bot', 109.6, 0.6, 4.4),
    foe('phish', 135, 14.6),
    foe('bot', 154, 4, 5.6),
    foe('parcel', 184, 4.6, 5.4),
    foe('bot', 201, 3, 5),
    foe('bot', 210, 3, 5),
    foe('phish', 242, 8),
  ],
  bubbles: [
    { x: 114, y: 3, power: 'shield' },
    { x: 192.2, y: 7.4, power: 'payout' },
  ],
  coins: [
    ...line(4, [5, 0.7], [9, 0.7]),
    ...line(3, [17.8, 0.7], [20.2, 0.7]),
    ...line(4, [24, 1.6], [30, 1.6]),
    ...line(4, [41.6, 3], [41.6, 7.2]),
    ...line(3, [49.6, 6.8], [51.8, 6.8]),
    ...line(4, [46, 1.3], [48.6, 1.3]),
    ...line(5, [57, 5.8], [65, 5.8]),
    ...line(3, [69.6, 6.4], [69.6, 8.4]),
    ...line(3, [74, 7.6], [77, 7.6]),
    ...line(4, [81, 9], [85.6, 9]),
    ...arc(6, [87.4, 7.4], [93.6, 7.4], 2.4),
    ...line(3, [95, 7.2], [99, 7.2]),
    ...line(6, [92, 1.3], [102, 1.3]),
    ...line(4, [118.4, 2.6], [118.4, 6.8]),
    ...line(4, [127.2, 7.6], [127.2, 11.8]),
    ...line(4, [131.4, 11.2], [137, 11.2]),
    ...arc(10, [138.6, 12], [153.4, 5.2], 3),
    ...arc(4, [160.6, 5.2], [164.6, 5.2], 1.6),
    ...line(2, [165.4, 4.7], [166.6, 4.7]),
    ...line(4, [175, 5.6], [181, 5.6]),
    ...line(10, [195.4, 3.7], [215.6, 3.7]),
    ...line(4, [219.8, 5], [219.8, 8.6]),
    ...arc(8, [227.4, 8.4], [238.4, 4.2], 2.6),
    ...line(4, [243, 3.8], [247, 3.8]),
  ],
  receipts: [
    [50.4, 1.6],
    [64, 10.8],
    [145, 0],
  ],
  signs: [
    { x: 7, y: 0, text: 'LASERS CHECK TWICE' },
    { x: 103.1, y: 0.6, text: 'NO CASH LEFT HERE' },
    { x: 214.6, y: 3, text: 'DEPOSITS UP' },
  ],
};

const heights: Level = {
  id: 'settlement-heights',
  name: 'Settlement Heights',
  note: 'Bank towers, sunset',
  seconds: 180,
  bottom: -8,
  start: [0, 0],
  checkpoint: [110, 9],
  box: [255.4, 5],
  blocks: [
    block(-8, 0, 18),
    block(14.4, -4, 3.4),
    block(22.4, 2, 7.6),
    block(43.8, 3, 7.6),
    block(54, -3, 3.4),
    block(59.8, 10, 7),
    block(74, -4, 3.4),
    block(84.4, 4, 9),
    block(106.8, 9, 10),
    block(117.8, 2.6, 2.6),
    block(121.8, -3, 3.4),
    block(128.6, 8, 8),
    block(152.4, 9, 6),
    block(162, -3, 3),
    block(170, -3, 3),
    block(178, 10, 9),
    block(211.4, 7, 9),
    block(226, -4, 3),
    block(235.4, -4, 3),
    block(244.4, 5, 14),
    block(258.4, 21, 14),
  ],
  decks: [
    deck('slab', 31.4, 2.2, 2.8),
    deck('slab', 35.4, 2.8, 2.8),
    deck('slab', 39.4, 3.4, 2.8),
    deck('ledge', 48.4, 12.6, 3),
    deck('slab', 94.8, 5.6, 2.8),
    deck('slab', 98.8, 7.2, 2.8),
    deck('slab', 102.8, 8.6, 2.8),
    deck('tray', 138, 7, 3, { x: 0, y: 3.4, seconds: 4.4 }),
    deck('tray', 143, 9, 3, { x: 4.6, y: 0, seconds: 4.8 }),
    deck('slab', 189.4, 10, 2.8),
    deck('slab', 193, 9.6, 2.8),
    deck('slab', 196.6, 9.2, 2.8),
    deck('slab', 200.2, 8.8, 2.8),
    deck('slab', 203.8, 8.4, 2.8),
    deck('slab', 207.4, 8, 2.8),
    deck('ledge', 205.6, 15.2, 3),
  ],
  lasers: [],
  drafts: [
    { x: 14.6, y: -4, w: 3, h: 9 },
    { x: 54.2, y: -3, w: 3, h: 16.5 },
    { x: 74.2, y: -4, w: 3, h: 12.5 },
    { x: 122, y: -3, w: 3, h: 13.5 },
    { x: 162.2, y: -3, w: 2.6, h: 14 },
    { x: 170.2, y: -3, w: 2.6, h: 15.5 },
    { x: 213, y: 7, w: 2.6, h: 11 },
    { x: 226.2, y: -4, w: 2.6, h: 12.5 },
    { x: 235.6, y: -4, w: 2.6, h: 13 },
  ],
  foes: [
    foe('bot', 24.4, 2, 4.4),
    foe('parcel', 45.4, 3, 4.6),
    foe('phish', 66, 14.6),
    foe('parcel', 86.6, 4, 5),
    foe('bot', 112, 9, 3.8),
    foe('phish', 133.6, 12.6),
    foe('phish', 167, 13.4),
    foe('bot', 180, 10, 5.4),
    foe('phish', 218, 12),
    foe('bot', 247, 5, 5),
  ],
  bubbles: [
    { x: 131, y: 10.4, power: 'shield' },
    { x: 188.2, y: 12.8, power: 'payout' },
  ],
  coins: [
    ...line(4, [3, 0.7], [7, 0.7]),
    ...arc(4, [10.4, 2], [14.4, 1.6], 1.4),
    ...line(4, [16.1, 0.6], [16.1, 5.4]),
    ...arc(4, [18, 5.6], [23, 3.4], 0.8),
    ...line(3, [32.8, 3], [32.8 + 8, 4.2]),
    ...line(7, [55.7, 0], [55.7, 12.6]),
    ...line(3, [61.4, 10.8], [64.2, 10.8]),
    ...arc(6, [67, 11.8], [74.4, 7], 1.6),
    ...line(3, [75.7, 3.6], [75.7, 7.6]),
    ...arc(6, [77.6, 8], [85.4, 5], 1.2),
    ...line(3, [96.2, 6.5], [104.2, 9.5]),
    ...line(3, [113.4, 9.8], [115.8, 9.8]),
    ...arc(4, [117, 10.8], [121.6, 9], 1),
    ...line(5, [123.5, 3], [123.5, 10]),
    ...line(4, [139.5, 8.6], [139.5, 11.6]),
    ...line(4, [144.6, 10.4], [150, 10.4]),
    ...arc(4, [158.6, 11], [162.4, 9.6], 0.8),
    ...line(3, [163.5, 7], [163.5, 11]),
    ...line(3, [171.5, 8], [171.5, 12]),
    ...line(4, [180, 10.8], [185, 10.8]),
    ...line(6, [190.8, 10.8], [208.8, 8.8]),
    ...line(4, [214.3, 9], [214.3, 16]),
    ...arc(5, [220.6, 8.6], [226, 6], 1.4),
    ...line(3, [227.5, 4], [227.5, 8]),
    ...arc(5, [229.6, 8.2], [235, 6], 1),
    ...line(3, [236.9, 4], [236.9, 8]),
    ...arc(5, [239, 8.4], [245.4, 6], 1),
  ],
  receipts: [
    [49.8, 13.6],
    [119, 3.6],
    [207, 16.2],
  ],
  signs: [
    { x: 3.4, y: 0, text: 'HOT AIR AHEAD' },
    { x: 24, y: 2, text: 'PENDING SLABS FALL' },
    { x: 215.8, y: 7, text: 'NEARLY SETTLED' },
  ],
};

export const LEVELS: readonly Level[] = [street, vault, heights];

export function levelAt(index: number): Level {
  const level = LEVELS[index];
  if (!level) throw new Error(`No level ${index}`);
  return level;
}
