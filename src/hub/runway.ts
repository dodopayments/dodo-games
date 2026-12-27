/** The hidden game on the arcade machine's own screen: hop over the bills and keep the company alive. */

export const WIDTH = 192;
export const HEIGHT = 108;
const GROUND = 88;
const DODO_X = 30;
const DODO_WIDTH = 12;
const BILL_WIDTH = 9;
const GRAVITY = 620;
const JUMP = -212;
const STEP = 1 / 120;

export interface Runway {
  time: number;
  /** Above the ground when negative. */
  y: number;
  speedY: number;
  distance: number;
  bills: { x: number; height: number }[];
  nextBill: number;
  over: boolean;
}

export const newRunway = (): Runway => ({
  time: 0,
  y: 0,
  speedY: 0,
  distance: 0,
  bills: [],
  nextBill: 150,
  over: false,
});

export const speedAt = (time: number) => Math.min(178, 84 + time * 2.6);

/** The score: one month of runway for every second in business. */
export const months = (run: Runway) => Math.floor(run.time);

export function jump(run: Runway): boolean {
  if (run.over || run.y < 0) return false;
  run.speedY = JUMP;
  return true;
}

export function advance(run: Runway, dt: number, random: () => number): void {
  for (let left = dt; left > 0 && !run.over; left -= STEP) {
    const t = Math.min(STEP, left);
    run.time += t;
    const speed = speedAt(run.time);
    run.distance += speed * t;
    run.speedY += GRAVITY * t;
    run.y = Math.min(0, run.y + run.speedY * t);
    if (run.y === 0) run.speedY = 0;
    for (const bill of run.bills) bill.x -= speed * t;
    run.bills = run.bills.filter((bill) => bill.x > -BILL_WIDTH);
    run.nextBill -= speed * t;
    if (run.nextBill <= 0) {
      run.bills.push({ x: WIDTH + 4, height: 11 + Math.floor(random() * 11) });
      run.nextBill = speed * (0.98 + random() * 0.85);
    }
    // One forgiving pixel on each side.
    run.over = run.bills.some(
      (bill) =>
        bill.x < DODO_X + DODO_WIDTH - 1 && bill.x + BILL_WIDTH > DODO_X + 1 && -run.y < bill.height - 1,
    );
  }
}

const DODO = [
  '......xxxxx..',
  '.....xxxxxxx.',
  '.....xxoxxx##',
  '.....xxxxxx##',
  '.....xxxxx..#',
  'x...xxxxxx...',
  'xx.xxxxxxxx..',
  'xxxxxxxxxxx..',
  '.xxxxxxxxxx..',
  '..xxxxxxxx...',
  '...xxxxxx....',
];

/** Letters three wide and five high, one octal digit per row. */
const GLYPHS: Record<string, string> = {
  A: '25755',
  B: '65656',
  C: '34443',
  D: '65556',
  E: '74647',
  F: '74644',
  G: '34553',
  H: '55755',
  I: '72227',
  J: '11152',
  K: '55655',
  L: '44447',
  M: '57755',
  N: '65555',
  O: '25552',
  P: '65644',
  Q: '25563',
  R: '65655',
  S: '34216',
  T: '72222',
  U: '55557',
  V: '55552',
  W: '55775',
  X: '55255',
  Y: '55222',
  Z: '71247',
  0: '75557',
  1: '26227',
  2: '71747',
  3: '71717',
  4: '55711',
  5: '74717',
  6: '74757',
  7: '71122',
  8: '75757',
  9: '75717',
};

function write(g: CanvasRenderingContext2D, text: string, x: number, y: number, size = 1): void {
  [...text].forEach((letter, i) => {
    const rows = GLYPHS[letter];
    if (!rows) return;
    [...rows].forEach((row, r) => {
      for (let c = 0; c < 3; c++) {
        if (Number(row) & (4 >> c)) g.fillRect(x + (i * 4 + c) * size, y + r * size, size, size);
      }
    });
  });
}

const centred = (text: string, size: number) => Math.round((WIDTH - (text.length * 4 - 1) * size) / 2);

function drawDodo(g: CanvasRenderingContext2D, x: number, y: number, stride = 0): void {
  DODO.forEach((row, r) => {
    [...row].forEach((pixel, c) => {
      if (pixel === '.') return;
      g.fillStyle = pixel === 'x' ? '#c6fe1e' : pixel === 'o' ? '#0d0f0a' : '#f7f7f2';
      g.fillRect(x + c, y + r, 1, 1);
    });
  });
  g.fillStyle = '#f7f7f2';
  g.fillRect(x + 5, y + DODO.length, 1, 2 - stride);
  g.fillRect(x + 8, y + DODO.length, 1, 1 + stride);
}

/** What the machine shows until it has a game to show. */
export function drawIdle(g: CanvasRenderingContext2D): void {
  g.fillStyle = '#0d0f0a';
  g.fillRect(0, 0, WIDTH, HEIGHT);
  drawDodo(g, (WIDTH - 13) / 2, 34);
  g.fillStyle = '#c6fe1e';
  write(g, 'PICK A GAME', centred('PICK A GAME', 2), 58, 2);
}

export function draw(g: CanvasRenderingContext2D, run: Runway, best: number): void {
  g.fillStyle = '#0d0f0a';
  g.fillRect(0, 0, WIDTH, HEIGHT);
  g.fillStyle = '#5b6b24';
  g.fillRect(0, GROUND, WIDTH, 1);
  for (let x = -(run.distance % 32); x < WIDTH; x += 32) g.fillRect(Math.round(x), GROUND + 9, 16, 2);

  g.fillStyle = '#f7f7f2';
  for (const bill of run.bills) {
    const x = Math.round(bill.x);
    g.fillStyle = '#f7f7f2';
    g.fillRect(x, GROUND - bill.height, BILL_WIDTH, bill.height);
    g.fillStyle = '#ff4757';
    g.fillRect(x + 2, GROUND - bill.height + 2, 5, 2);
    g.fillStyle = '#8b8c86';
    for (let y = GROUND - bill.height + 6; y < GROUND - 1; y += 3) g.fillRect(x + 2, y, 5, 1);
  }

  const stride = run.y < 0 || run.over ? 0 : Math.floor(run.distance / 9) % 2;
  drawDodo(g, DODO_X - 1, GROUND - DODO.length - 2 + Math.round(run.y), stride);

  g.fillStyle = '#c6fe1e';
  write(g, `${months(run)} ${months(run) === 1 ? 'MONTH' : 'MONTHS'}`, 8, 8, 2);
  g.fillStyle = '#8b8c86';
  const record = `BEST ${best}`;
  if (best > 0) write(g, record, WIDTH - 8 - (record.length * 4 - 1) * 2, 8, 2);
  if (run.over) {
    g.fillStyle = '#f7f7f2';
    write(g, 'OUT OF RUNWAY', centred('OUT OF RUNWAY', 2), 34, 2);
    g.fillStyle = '#8b8c86';
    write(g, 'JUMP TO RAISE AGAIN', centred('JUMP TO RAISE AGAIN', 1), 52);
  } else if (run.time < 2.5) {
    g.fillStyle = '#f7f7f2';
    write(g, 'RUNWAY', centred('RUNWAY', 3), 26, 3);
    g.fillStyle = '#8b8c86';
    write(g, 'HOP OVER THE BILLS', centred('HOP OVER THE BILLS', 1), 48);
  }
}
