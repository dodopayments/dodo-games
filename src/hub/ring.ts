import { Box3, type Group, NoToneMapping, type Object3D, ShadowNodeMaterial, Vector3 } from 'three/webgpu';
import type { Insets } from '../engine/fit.ts';
import { clay, LIME } from '../engine/materials.ts';
import { approach, clamp, TAU } from '../engine/math.ts';
import { Dodo } from '../engine/models/dodo.ts';
import { EMBLEMS } from '../engine/models/props.ts';
import { bake, cylinder, group, part } from '../engine/models/shapes.ts';
import { reducedMotion } from '../engine/motion.ts';
import { pickTarget, type Target, toScreen } from '../engine/project.ts';
import { Stage } from '../engine/stage.ts';
import { GAMES, type Slug } from '../manifest.ts';

const PAPER = '#f7f7f2';
const RADIUS = 4.3;
const STEP = TAU / GAMES.length;
/** A press that travels further than this is a spin, not a click. */
const CLICK_TRAVEL = 6;

const PLINTHS: Record<Slug, string> = {
  'flappy-dodo': '#7CC8FF',
  'ddos-defense-dodo': '#FF6B57',
  'payment-invaders-dodo': '#23235B',
  'snake-game-dodo': '#2E9E5B',
  'checkout-rush-dodo': '#FFD23F',
  'dodo-dash': '#F2A65A',
  'merchant-hero-dodo': '#3B3FCF',
  'fraud-whacker-dodo': '#FFB3C7',
  'revenue-2048-dodo': '#16505B',
  'token-match-dodo': '#1E7A5A',
  'dodo-pong': '#2F6FED',
  'firewall-breaker-dodo': '#4A4E69',
  'api-wordle-dodo': '#B08CFF',
  'ledger-blocks-dodo': '#E9C46A',
};

export interface Ring {
  /** Spins the short way round until this game is at the front. */
  turnTo(index: number): void;
}

interface Options {
  /** Space the page's words take up over the picture. */
  free(): Insets;
  onTurn(index: number): void;
  onOpen(index: number): void;
}

/** Read-only view of the scene for the browser tests. */
declare global {
  interface Window {
    __dodoHub?: {
      backend: 'webgpu' | 'webgl';
      front(): number;
      settled(): boolean;
      /** Frames drawn so far. */
      frames(): number;
      /** Where a game's emblem is on the page, in CSS pixels. */
      at(index: number): { x: number; y: number };
    };
  }
}

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));
const wrap = (index: number) => ((index % GAMES.length) + GAMES.length) % GAMES.length;

class RingScene implements Ring {
  private readonly stage: Stage;
  private readonly options: Options;
  private readonly table = group();
  private readonly stands: { stand: Group; emblem: Group; rise: number }[] = [];
  private readonly targets: Target<number>[] = [];
  private readonly dodo = new Dodo();
  private spin = 0;
  private goal = 0;
  private speed = 0;
  private front = 0;
  private hovered: number | null = null;
  private cheerFor = 0;
  private time = 0;
  private last = 0;
  private visible = true;
  private frame = 0;
  private drawn = 0;
  private drag: {
    id: number;
    startX: number;
    startSpin: number;
    x: number;
    time: number;
    moved: boolean;
  } | null = null;

  constructor(stage: Stage, options: Options) {
    this.stage = stage;
    this.options = options;
    this.light();
    stage.onResize = () => this.aim();
    this.aim();
  }

  private light(): void {
    const { stage } = this;
    // The page's paper colour has to come out unchanged, so the picture has no edges.
    stage.renderer.toneMapping = NoToneMapping;
    stage.setLook({
      sky: [PAPER, PAPER],
      sun: { color: '#FFF4E0', intensity: 2.1, from: [-6, 9, 5] },
      ambient: { sky: '#FFFFFF', ground: '#E8E6DA', intensity: 0.75 },
      reflections: 0.3,
      bloom: { strength: 0.12 },
      vignette: 0,
    });
    stage.shadowArea(new Vector3(0, 0, 0.5), 6.4);
  }

  private setTable(): void {
    const { scene } = this.stage;
    const floor = new ShadowNodeMaterial({ color: '#0D0D0D', opacity: 0.16, transparent: true });
    part(cylinder(14, 14, 0.02, 48), floor, { at: [0, -0.21, 0] }, scene).castShadow = false;

    scene.add(this.table);
    part(
      cylinder(RADIUS + 0.95, RADIUS + 0.95, 0.2, 96),
      clay('#FFFFFF', { rough: 0.7 }),
      { at: [0, -0.1, 0] },
      this.table,
    );
    part(cylinder(1.5, 1.6, 0.5, 64), clay(LIME, { rough: 0.5 }), { at: [0, 0.25, 0] }, scene);
    this.dodo.position.y = 0.5;
    this.dodo.scale.setScalar(1.75);
    this.dodo.rotation.y = -Math.PI / 2;
    scene.add(this.dodo);
  }

  private addStand(slug: Slug, index: number): void {
    const angle = index * STEP;
    const stand = group([Math.sin(angle) * RADIUS, 0, Math.cos(angle) * RADIUS], this.table);
    stand.rotation.y = angle;
    const color = clay(PLINTHS[slug], { rough: 0.55 });
    part(cylinder(0.72, 0.72, 0.42, 48), color, { at: [0, 0.21, 0] }, stand);
    part(cylinder(0.69, 0.72, 0.03, 48), color, { at: [0, 0.435, 0] }, stand);
    const emblem = bake(EMBLEMS[slug]());
    emblem.position.y = 0.45;
    stand.add(emblem);
    this.stands.push({ stand, emblem, rise: 0 });
    this.targets.push({ id: index, position: emblem as Object3D, radius: 0.75 });
  }

  /** Frames the front of the ring in the space the page's words leave free. The rest may run off the edges. */
  private aim(): void {
    const { stage } = this;
    const wide = stage.viewport.width > 900;
    stage.insets = this.options.free();
    const half = wide ? 3.7 : 2.1;
    const box = new Box3(new Vector3(-half, 0, 0), new Vector3(half, 3.8, RADIUS + 0.8));
    stage.fit(box, new Vector3(0, wide ? 0.46 : 0.5, 1));
  }

  turnTo(index: number): void {
    const wanted = -index * STEP;
    this.goal = wanted + Math.round((this.spin - wanted) / TAU) * TAU;
    this.front = wrap(index);
    this.cheerFor = 0.9;
    if (reducedMotion()) this.spin = this.goal;
    this.wake();
  }

  private nearest(spin = this.spin): number {
    return wrap(Math.round(-spin / STEP));
  }

  private local(e: PointerEvent): { x: number; y: number } {
    const box = this.stage.renderer.domElement.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  }

  /** The emblem under the pointer, leaving out the ones hidden behind the dodo. */
  private pick(e: PointerEvent): number | null {
    const { x, y } = this.local(e);
    const facing = this.targets.filter(({ id }) => Math.cos(id * STEP + this.spin) > 0.1);
    return pickTarget(this.stage, x, y, facing, 6);
  }

  private listen(): void {
    const canvas = this.stage.renderer.domElement;
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      this.drag = {
        id: e.pointerId,
        startX: e.clientX,
        startSpin: this.spin,
        x: e.clientX,
        time: e.timeStamp,
        moved: false,
      };
      this.speed = 0;
    });
    canvas.addEventListener('pointermove', (e) => {
      const { drag } = this;
      if (!drag) {
        this.hovered = e.pointerType === 'mouse' ? this.pick(e) : null;
        canvas.style.cursor = this.hovered === null ? 'grab' : 'pointer';
        return;
      }
      if (e.pointerId !== drag.id) return;
      if (!drag.moved) {
        if (Math.abs(e.clientX - drag.startX) < CLICK_TRAVEL) return;
        drag.moved = true;
        canvas.setPointerCapture(e.pointerId);
        canvas.style.cursor = 'grabbing';
      }
      // One emblem's width of drag moves the front emblem by about its own width.
      const perPixel = STEP / (Math.min(this.stage.viewport.width, 1100) * 0.2);
      this.goal = drag.startSpin + (e.clientX - drag.startX) * perPixel;
      const seconds = Math.max(1, e.timeStamp - drag.time) / 1000;
      this.speed = this.speed * 0.6 + (((e.clientX - drag.x) * perPixel) / seconds) * 0.4;
      drag.x = e.clientX;
      drag.time = e.timeStamp;
      const nearest = this.nearest(this.goal);
      if (nearest !== this.front) {
        this.front = nearest;
        this.options.onTurn(nearest);
      }
    });
    const release = (e: PointerEvent) => {
      const { drag } = this;
      if (!drag || e.pointerId !== drag.id) return;
      this.drag = null;
      canvas.style.cursor = 'grab';
      if (drag.moved) {
        const index = this.nearest(this.goal + clamp(this.speed, -9, 9) * 0.22);
        this.turnTo(index);
        this.options.onTurn(index);
        return;
      }
      if (e.type === 'pointercancel') return;
      const index = this.pick(e);
      if (index === null) return;
      if (index === this.front) {
        this.options.onOpen(index);
        return;
      }
      this.turnTo(index);
      this.options.onTurn(index);
    };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    canvas.addEventListener('pointerleave', () => {
      this.hovered = null;
    });

    new IntersectionObserver(([entry]) => {
      this.visible = entry?.isIntersecting ?? true;
      this.wake();
    }).observe(canvas);
    document.addEventListener('visibilitychange', () => this.wake());
  }

  private wake(): void {
    if (this.frame || !this.visible || document.hidden) return;
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.draw);
  }

  private readonly draw = (now: number): void => {
    this.frame = 0;
    const dt = clamp((now - this.last) / 1000, 0, 0.05);
    this.last = now;
    this.time += dt;
    const calm = reducedMotion();
    const before = this.spin;
    this.spin = calm ? this.goal : approach(this.spin, this.goal, this.drag?.moved ? 22 : 6.5, dt);
    this.table.rotation.y = this.spin;

    this.stands.forEach((item, index) => {
      const lifted = index === this.front ? 1 : index === this.hovered ? 0.45 : 0;
      item.rise = calm ? lifted : approach(item.rise, lifted, 9, dt);
      item.stand.scale.setScalar(1 + item.rise * 0.22);
      item.emblem.position.y = 0.45 + item.rise * (calm ? 0.12 : 0.12 + Math.sin(this.time * 1.8) * 0.03);
      item.emblem.rotation.y = calm ? 0 : item.rise * Math.sin(this.time * 0.8) * 0.32;
    });

    if (!calm) {
      this.cheerFor = Math.max(0, this.cheerFor - dt);
      this.dodo.pose = this.cheerFor > 0 ? 'cheer' : 'idle';
      const turning = dt > 0 ? (this.spin - before) / dt : 0;
      this.dodo.rotation.y = approach(
        this.dodo.rotation.y,
        -Math.PI / 2 + clamp(turning * 0.35, -0.7, 0.7),
        6,
        dt,
      );
      this.dodo.update(dt);
    }
    this.stage.render(dt, REST);
    this.drawn++;
    this.wake();
  };

  /**
   * Builds the scene one emblem per frame, drawing each as it arrives. Doing it all at once would freeze a
   * phone for a noticeable moment while the page is still being read.
   */
  async open(): Promise<void> {
    this.setTable();
    this.dodo.update(0.016);
    for (const [index, { slug }] of GAMES.entries()) {
      this.addStand(slug, index);
      this.stage.render(0, REST);
      await nextFrame();
    }
    this.listen();
    window.__dodoHub = {
      backend: this.stage.backend,
      front: () => this.front,
      frames: () => this.drawn,
      settled: () => Math.abs(this.spin - this.goal) < 0.01,
      at: (index) => {
        const target = this.stands[wrap(index)];
        if (!target) throw new Error(`No emblem ${index}`);
        const { x, y } = toScreen(this.stage, target.emblem.getWorldPosition(new Vector3()));
        const box = this.stage.renderer.domElement.getBoundingClientRect();
        return { x: x + box.left, y: y + box.top };
      },
    };
    this.wake();
  }
}

const REST = new Vector3();

export async function createRing(host: HTMLElement, options: Options): Promise<Ring> {
  const stage = await Stage.create(host);
  const ring = new RingScene(stage, options);
  await ring.open();
  host.classList.add('is-live');
  return ring;
}
