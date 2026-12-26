export type SwipeDirection = 'left' | 'right' | 'up' | 'down';

export interface PointerInfo {
  /** Client pixels. */
  x: number;
  y: number;
  /** Movement since the last event, in client pixels. */
  dx: number;
  dy: number;
  touch: boolean;
}

interface Handlers {
  key: { codes: string[]; run: () => void; repeat: boolean }[];
  press: ((p: PointerInfo) => void)[];
  move: ((p: PointerInfo) => void)[];
  drag: ((p: PointerInfo) => void)[];
  release: ((p: PointerInfo) => void)[];
  swipe: ((direction: SwipeDirection) => void)[];
  tap: ((p: PointerInfo) => void)[];
}

const SWIPE_PX = 28;
/** A press that travels further than this is a drag, not a tap. */
const TAP_PX = 10;
/** Keys that scroll the page or trigger focused buttons. Only swallowed while a run is active. */
const PAGE_KEYS = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

/**
 * Keyboard, pointer and touch for one game. Handlers only fire while `active` is true, so menus keep normal
 * browser behaviour. On-screen buttons go through `press`/`release` with a key code and share the same path.
 */
export class Input {
  active = false;
  /** Last pointer position in client pixels, or null before any pointer has been seen. */
  pointer: { x: number; y: number } | null = null;
  private readonly held = new Set<string>();
  private readonly on: Handlers = { key: [], press: [], move: [], drag: [], release: [], swipe: [], tap: [] };
  private gesture: {
    id: number;
    startX: number;
    startY: number;
    x: number;
    y: number;
    moved: boolean;
  } | null = null;

  constructor(surface: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      if (!this.active || e.metaKey || e.ctrlKey || e.altKey) return;
      if (PAGE_KEYS.has(e.code)) e.preventDefault();
      this.press(e.code, e.repeat);
    });
    window.addEventListener('keyup', (e) => this.release(e.code));
    window.addEventListener('blur', () => this.clear());

    surface.addEventListener('pointerdown', (e) => {
      if (!this.active || (e.pointerType === 'mouse' && e.button !== 0) || this.gesture) return;
      e.preventDefault();
      surface.setPointerCapture(e.pointerId);
      this.pointer = { x: e.clientX, y: e.clientY };
      this.gesture = {
        id: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        x: e.clientX,
        y: e.clientY,
        moved: false,
      };
      this.emit('press', e, 0, 0);
    });
    surface.addEventListener('pointermove', (e) => {
      // A finger that went down on a button, or a second finger, is not the one playing.
      if (e.pointerType === 'touch' && this.gesture?.id !== e.pointerId) return;
      this.pointer = { x: e.clientX, y: e.clientY };
      if (!this.active) return;
      const g = this.gesture;
      if (!g || g.id !== e.pointerId) {
        if (!g) this.emit('move', e, 0, 0);
        return;
      }
      const dx = e.clientX - g.x;
      const dy = e.clientY - g.y;
      g.x = e.clientX;
      g.y = e.clientY;
      if (Math.hypot(g.x - g.startX, g.y - g.startY) > TAP_PX) g.moved = true;
      this.emit('move', e, dx, dy);
      this.emit('drag', e, dx, dy);
      this.detectSwipe(g);
    });
    const end = (e: PointerEvent) => {
      const g = this.gesture;
      if (g?.id !== e.pointerId) return;
      this.gesture = null;
      if (!this.active) return;
      this.emit('release', e, 0, 0);
      if (!g.moved && e.type === 'pointerup') this.emit('tap', e, 0, 0);
    };
    surface.addEventListener('pointerup', end);
    surface.addEventListener('pointercancel', end);
  }

  private emit(
    kind: 'press' | 'move' | 'drag' | 'release' | 'tap',
    e: PointerEvent,
    dx: number,
    dy: number,
  ): void {
    const info: PointerInfo = { x: e.clientX, y: e.clientY, dx, dy, touch: e.pointerType !== 'mouse' };
    for (const run of this.on[kind]) run(info);
  }

  /** Fires as soon as the finger has clearly moved, not on release, and re-arms so one drag can chain turns. */
  private detectSwipe(g: NonNullable<Input['gesture']>): void {
    if (this.on.swipe.length === 0) return;
    const dx = g.x - g.startX;
    const dy = g.y - g.startY;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_PX) return;
    g.startX = g.x;
    g.startY = g.y;
    const direction: SwipeDirection =
      Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
    for (const run of this.on.swipe) run(direction);
  }

  press(code: string, repeat = false): void {
    if (!this.active) return;
    this.held.add(code);
    for (const handler of this.on.key) {
      if ((!repeat || handler.repeat) && handler.codes.includes(code)) handler.run();
    }
  }

  release(code: string): void {
    this.held.delete(code);
  }

  /** Forget held keys, for example when a dialog opens. */
  clear(): void {
    this.held.clear();
    this.gesture = null;
  }

  /** True while any of these keys is down. */
  down(...codes: string[]): boolean {
    return codes.some((code) => this.held.has(code));
  }

  /** True while a finger or mouse button is down on the play surface. */
  get touching(): boolean {
    return this.gesture !== null;
  }

  /** -1, 0 or 1 from a pair of opposite key groups. */
  axis(negative: string[], positive: string[]): number {
    return Number(this.down(...positive)) - Number(this.down(...negative));
  }

  onKey(codes: string | string[], run: () => void, options: { repeat?: boolean } = {}): void {
    this.on.key.push({
      codes: typeof codes === 'string' ? [codes] : codes,
      run,
      repeat: options.repeat ?? false,
    });
  }

  onPress(run: (p: PointerInfo) => void): void {
    this.on.press.push(run);
  }

  /** Any pointer movement, pressed or not. */
  onMove(run: (p: PointerInfo) => void): void {
    this.on.move.push(run);
  }

  /** Movement while pressed. */
  onDrag(run: (p: PointerInfo) => void): void {
    this.on.drag.push(run);
  }

  onRelease(run: (p: PointerInfo) => void): void {
    this.on.release.push(run);
  }

  /** A press released where it started. Games that act on touch-down use `onPress` instead. */
  onTap(run: (p: PointerInfo) => void): void {
    this.on.tap.push(run);
  }

  onSwipe(run: (direction: SwipeDirection) => void): void {
    this.on.swipe.push(run);
  }
}
