import {
  Box3,
  BoxGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  type Group,
  Mesh,
  MeshBasicNodeMaterial,
  NearestFilter,
  type Object3D,
  PlaneGeometry,
  PMREMGenerator,
  PointLight,
  Raycaster,
  Scene,
  SpotLight,
  SRGBColorSpace,
  Vector2,
  Vector3,
} from 'three/webgpu';
import { AudioEngine } from '../engine/audio.ts';
import type { Insets } from '../engine/fit.ts';
import { clay } from '../engine/materials.ts';
import { approach, clamp } from '../engine/math.ts';
import { Dodo } from '../engine/models/dodo.ts';
import { coin } from '../engine/models/props.ts';
import { bake, group, part, sphere } from '../engine/models/shapes.ts';
import { reducedMotion } from '../engine/motion.ts';
import { toScreen } from '../engine/project.ts';
import { Stage } from '../engine/stage.ts';
import { readNumber, writeBest } from '../engine/storage.ts';
import type { Slug } from '../manifest.ts';
import { buildMachine, type Machine } from './machine.ts';
import { advance, draw, drawIdle, HEIGHT, jump, months, newRunway, type Runway, WIDTH } from './runway.ts';
import { Screen } from './screen.ts';

const NAME = 'Dodo Games';
const BEST = 'dodo_runway_best';
const ROOM = new Color('#0E0E0F');
const ROOM_LIT = new Color('#4B4C50');
const LIGHTS_ON_FOR = 2.6;
const EYES_BACK_AFTER = 5;
const WALL_LIGHT = 190;
/** Drags shorter than this are clicks. */
const CLICK_TRAVEL = 8;
const SWIPE = 44;

export type Move = 'left' | 'right' | 'up' | 'down' | 'a' | 'b';
type Spot = 'screen' | 'sign' | 'stick' | 'play' | 'shuffle' | 'coin' | 'dodo';

export interface Arcade {
  showGame(slug: Slug): void;
  /** Tips the stick for a moment, when the keyboard or a button on the page did the work. */
  nudge(move: Move): void;
  dropCoin(): void;
  lightsOn(): void;
  breakSign(): void;
  startRunway(): void;
  /** Lets the hidden game have a key press. Returns false when it is not running. */
  runwayKey(key: string): boolean;
}

interface Options {
  /** Space the page's words take up over the picture. */
  free(): Insets;
  wide(): boolean;
  /** The player worked the stick, or pressed a button on the machine. */
  onMove(move: Move): void;
  onOpen(): void;
  onCoin(): void;
  onDodo(): void;
  onSign(): void;
  onRunwayEnd(): void;
}

/** Read-only view of the scene for the browser tests. */
declare global {
  interface Window {
    __dodoHub?: {
      backend: 'webgpu' | 'webgl';
      showing(): Slug | 'runway' | null;
      settled(): boolean;
      /** Frames drawn so far. */
      frames(): number;
      /** Where a part of the machine is on the page, in CSS pixels. */
      at(spot: Spot): { x: number; y: number };
      lit(): boolean;
      sign(): string;
      runway(): Runway | null;
    };
  }
}

/** Long soft lights that only show up as reflections, which is what gives black plastic its shape. */
function studio(stage: Stage): void {
  const room = new Scene();
  const light = (w: number, h: number, at: [number, number, number], strength: number, tint = '#FFFFFF') => {
    const material = new MeshBasicNodeMaterial({
      color: new Color(tint).multiplyScalar(strength),
      side: DoubleSide,
    });
    const mesh = new Mesh(new PlaneGeometry(w, h), material);
    mesh.position.set(...at);
    mesh.lookAt(0, 0, 0);
    room.add(mesh);
  };
  light(14, 2.2, [0, 10, 3], 5.5);
  light(1.6, 13, [-11, 3, 4], 5, '#F4F6FA');
  light(1, 11, [11, 2, 1], 2.6, '#FFF1DC');
  light(9, 1, [0, 3, 12], 0.5);
  const pmrem = new PMREMGenerator(stage.renderer);
  stage.scene.environment = pmrem.fromScene(room, 0.03).texture;
  pmrem.dispose();
}

class ArcadeScene implements Arcade {
  private readonly stage: Stage;
  private readonly options: Options;
  private readonly audio = new AudioEngine();
  private readonly machine: Machine = buildMachine();
  private readonly screen = new Screen();
  private readonly glow = new PointLight('#FFFFFF', 0, 14, 1.6);
  private readonly wallLight = new SpotLight('#F1F2F4', WALL_LIGHT, 40, 0.62, 1, 1.4);
  private readonly spots = new Map<Object3D, Spot>();
  private readonly ray = new Raycaster();
  private readonly pointer = new Vector2();
  private readonly look = new Vector2();
  private readonly sway = new Vector3();
  private readonly sky = new Color();

  private readonly hideout = group([0, 5.3, -1.1]);
  private readonly eyes = group();
  private readonly dodo = new Dodo();
  private lit = 0;
  private lightsFor = 0;
  private eyesIn = 2.5;
  private blinkIn = 3;

  private readonly coin = bake(coin());
  private coinTime = 1;
  private coinGlow = 0;

  private signText = NAME;
  private signFor = 0;
  private flicker = 0;

  private readonly tilt = new Vector2();
  private readonly tiltGoal = new Vector2();
  private tiltFor = 0;
  private readonly pressed = { play: 0, shuffle: 0 };

  private showing: Slug | 'runway' | null = null;
  private runway: Runway | null = null;
  private best = readNumber(BEST);
  private readonly pixels: CanvasRenderingContext2D;
  private readonly pixelMap: CanvasTexture;

  private time = 0;
  private last = 0;
  private visible = true;
  private frame = 0;
  private drawn = 0;
  private drag: {
    id: number;
    spot: Spot | null;
    x: number;
    y: number;
    moved: boolean;
    used: boolean;
  } | null = null;

  constructor(stage: Stage, options: Options) {
    this.stage = stage;
    this.options = options;
    const canvas = document.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const pixels = canvas.getContext('2d');
    if (!pixels) throw new Error('This browser cannot draw the hidden game');
    this.pixels = pixels;
    this.pixelMap = new CanvasTexture(canvas);
    this.pixelMap.colorSpace = SRGBColorSpace;
    this.pixelMap.magFilter = NearestFilter;
    this.pixelMap.minFilter = NearestFilter;
    this.pixelMap.generateMipmaps = false;

    stage.camera.fov = 24;
    this.light();
    this.furnish();
    stage.onResize = () => this.aim();
    this.aim();
  }

  private light(): void {
    const { stage } = this;
    stage.setLook({
      sky: [ROOM, ROOM],
      sun: { color: '#FFF8EE', intensity: 1.3, from: [-8, 12, 9] },
      ambient: { sky: '#C9CBD0', ground: '#1A1A1C', intensity: 0.12 },
      reflections: 0.62,
      bloom: { strength: 0.12, radius: 0.5 },
      vignette: 0.35,
    });
    stage.shadowArea(new Vector3(0, 2, 0), 8);
    studio(stage);
    this.wallLight.position.set(-9, 10, 5);
    this.wallLight.target.position.set(-2.2, 2.6, -3.2);
    this.glow.position.set(0, 1.7, 2.1);
    stage.scene.add(this.wallLight, this.wallLight.target, this.glow);
  }

  private furnish(): void {
    const { scene } = this.stage;
    const { body, coinSlot } = this.machine;
    const wall = part(
      new PlaneGeometry(80, 50),
      clay('#2C2C2D', { rough: 0.95 }),
      { at: [0, 0, -3.2] },
      scene,
    );
    wall.castShadow = false;
    scene.add(body);
    body.add(this.screen.mesh);
    this.machine.writeSign(NAME);

    this.dodo.rotation.y = -Math.PI / 2;
    this.dodo.scale.setScalar(1.15);
    const white = clay('#F7F7F2', { rough: 0.4, glow: '#F7F7F2', glowStrength: 0.5 });
    for (const side of [-1, 1]) {
      const eye = part(
        sphere(0.115, 20),
        white,
        { at: [side * 0.23, 0, 0], scale: [1, 1, 0.5], shadow: false },
        this.eyes,
      );
      part(sphere(0.062, 14), clay('#050505'), { at: [0, 0, 0.09], scale: [1, 1, 0.6], shadow: false }, eye);
    }
    this.hideout.add(this.eyes, this.dodo);
    scene.add(this.hideout);
    this.hide(1.7);

    this.coin.visible = false;
    this.coin.scale.setScalar(0.3);
    coinSlot.add(this.coin);

    const { stick, play, shuffle, sign } = this.machine;
    this.spots.set(this.screen.mesh, 'screen');
    this.spots.set(sign, 'sign');
    this.touchBox('stick', stick, [1.7, 1.3, 1.5], [0, 0.45, 0]);
    this.touchBox('play', play, [0.82, 0.5, 1.2], [0, 0.1, 0.1]);
    this.touchBox('shuffle', shuffle, [0.82, 0.5, 1.2], [0, 0.1, 0.1]);
    this.touchBox('coin', coinSlot, [2.4, 0.6, 0.3], [-0.7, 0, 0.1]);
    this.touchBox('dodo', this.hideout, [1.7, 1.1, 0.6], [0, 0.3, 0.4]);
  }

  /** An unseen box that is easier to hit than the part itself. */
  private touchBox(
    spot: Spot,
    on: Group,
    size: [number, number, number],
    at: [number, number, number],
  ): void {
    const box = new Mesh(new BoxGeometry(...size));
    box.position.set(...at);
    box.visible = false;
    on.add(box);
    this.spots.set(box, spot);
  }

  /** Back into the dark, with only the eyes showing over the top of the machine. */
  private hide(x: number): void {
    this.hideout.position.x = x;
    this.dodo.visible = false;
    this.dodo.position.y = -2.6;
    this.eyes.position.set(0, 0.24, 0.3);
    this.eyes.visible = false;
  }

  /** Frames the machine from its sign to its controls in the space the page's words leave free. */
  private aim(): void {
    const { stage } = this;
    const wide = this.options.wide();
    stage.insets = this.options.free();
    const box = new Box3(
      new Vector3(-3.5, wide ? -1.9 : -0.85, wide ? -2 : 0),
      new Vector3(3.5, wide ? 6.5 : 6.2, 1.6),
    );
    stage.fit(box, wide ? new Vector3(-0.42, 0.27, 1) : new Vector3(-0.14, 0.27, 1));
    this.wake();
  }

  showGame(slug: Slug): void {
    this.runway = null;
    this.showing = slug;
    this.screen
      .showGame(slug)
      .catch((error: unknown) => console.warn('The machine has no picture to show.', error));
    this.wake();
  }

  nudge(move: Move): void {
    if (move === 'a' || move === 'b') {
      this.pressed[move === 'a' ? 'play' : 'shuffle'] = 1;
      return;
    }
    const x = move === 'left' ? -1 : move === 'right' ? 1 : 0;
    const y = move === 'up' ? -1 : move === 'down' ? 1 : 0;
    this.tiltGoal.set(x, y);
    this.tiltFor = 0.16;
    this.wake();
  }

  dropCoin(): void {
    this.coinTime = 0;
    this.audio.play('coin', { delay: 0.35 });
    this.wake();
  }

  lightsOn(): void {
    if (this.lightsFor > 0) return;
    this.lightsFor = LIGHTS_ON_FOR;
    this.eyes.visible = false;
    this.dodo.visible = true;
    this.dodo.pose = 'hit';
    this.audio.play('tick');
    this.audio.play('whoosh', { delay: 0.1 });
    this.wake();
  }

  breakSign(): void {
    if (this.signFor > 0) return;
    this.signFor = 6;
    this.flicker = 0.9;
    this.audio.play('hit', { volume: 0.4 });
    this.wake();
  }

  startRunway(): void {
    this.runway = newRunway();
    this.showing = 'runway';
    draw(this.pixels, this.runway, this.best);
    this.pixelMap.needsUpdate = true;
    this.screen.showDrawing(this.pixelMap, new Color('#6F8F12'));
    this.audio.play('powerup');
    this.wake();
  }

  runwayKey(key: string): boolean {
    if (!this.runway) return false;
    if (key === 'Escape') {
      this.options.onRunwayEnd();
      return true;
    }
    if (key !== ' ' && key !== 'ArrowUp' && key !== 'Enter') return false;
    this.hop();
    return true;
  }

  private hop(): void {
    if (!this.runway) return;
    if (this.runway.over) {
      if (this.time < this.restartAt) return;
      this.runway = newRunway();
      this.audio.play('powerup');
      return;
    }
    if (jump(this.runway)) this.audio.play('tap');
  }

  /** A tap meant as one more jump must not skip the final score. */
  private restartAt = 0;

  private playRunway(dt: number): void {
    const { runway } = this;
    if (!runway) return;
    const wasOver = runway.over;
    advance(runway, dt, Math.random);
    if (runway.over && !wasOver) {
      this.best = writeBest(BEST, months(runway));
      this.restartAt = this.time + 0.5;
      this.audio.play('gameover');
    }
    draw(this.pixels, runway, this.best);
    this.pixelMap.needsUpdate = true;
  }

  private spotAt(e: { clientX: number; clientY: number }): Spot | null {
    const box = this.stage.renderer.domElement.getBoundingClientRect();
    this.pointer.set(
      ((e.clientX - box.left) / box.width) * 2 - 1,
      1 - ((e.clientY - box.top) / box.height) * 2,
    );
    this.ray.setFromCamera(this.pointer, this.stage.camera);
    const [hit] = this.ray.intersectObjects([...this.spots.keys()], false);
    const spot = hit ? (this.spots.get(hit.object) ?? null) : null;
    return spot === 'dodo' && !this.eyes.visible ? null : spot;
  }

  private listen(): void {
    const canvas = this.stage.renderer.domElement;
    // Working the stick must not scroll the page. Everywhere else a finger scrolls as usual.
    canvas.addEventListener(
      'touchstart',
      (e) => {
        const touch = e.changedTouches[0];
        if (touch && this.spotAt(touch) === 'stick') e.preventDefault();
      },
      { passive: false },
    );
    window.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'mouse')
        this.look.set(e.clientX / innerWidth - 0.5, e.clientY / innerHeight - 0.5);
    });
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const spot = this.spotAt(e);
      this.drag = { id: e.pointerId, spot, x: e.clientX, y: e.clientY, moved: false, used: false };
      if (spot === 'play' || spot === 'shuffle') this.pressed[spot] = 1;
      if (spot === 'stick') canvas.setPointerCapture(e.pointerId);
      if (this.runway && (spot === 'screen' || spot === 'play')) this.hop();
    });
    canvas.addEventListener('pointermove', (e) => {
      const { drag } = this;
      if (!drag) {
        if (e.pointerType === 'mouse') canvas.style.cursor = this.spotAt(e) ? 'pointer' : '';
        return;
      }
      if (e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      drag.moved ||= Math.hypot(dx, dy) > CLICK_TRAVEL;
      if (drag.spot === 'stick') this.pull(drag, dx, dy);
      else if (drag.spot === 'screen' && !this.runway && !drag.used && Math.abs(dx) > SWIPE) {
        drag.used = true;
        this.options.onMove(dx > 0 ? 'left' : 'right');
      }
    });
    const release = (e: PointerEvent) => {
      const { drag } = this;
      if (!drag || e.pointerId !== drag.id) return;
      this.drag = null;
      this.tiltGoal.set(0, 0);
      if (e.type === 'pointercancel' || drag.moved) return;
      this.click(drag.spot, e);
    };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);

    new IntersectionObserver(([entry]) => {
      this.visible = entry?.isIntersecting ?? true;
      this.wake();
    }).observe(canvas);
    document.addEventListener('visibilitychange', () => this.wake());
  }

  /** Follows the hand, and counts one move each time the stick reaches an edge. */
  private pull(drag: { used: boolean }, dx: number, dy: number): void {
    const reach = 34;
    this.tiltGoal.set(clamp(dx / reach, -1, 1), clamp(dy / reach, -1, 1));
    const far = Math.max(Math.abs(dx), Math.abs(dy)) / reach;
    if (far < 0.4) drag.used = false;
    if (drag.used || far < 0.85) return;
    drag.used = true;
    const sideways = Math.abs(dx) > Math.abs(dy);
    this.options.onMove(sideways ? (dx < 0 ? 'left' : 'right') : dy < 0 ? 'up' : 'down');
  }

  private click(spot: Spot | null, e: PointerEvent): void {
    if (spot === 'stick') {
      const middle = this.place('stick').x;
      const move = e.clientX < middle ? 'left' : 'right';
      this.nudge(move);
      this.options.onMove(move);
    } else if (spot === 'play') {
      if (!this.runway) this.options.onMove('a');
    } else if (spot === 'shuffle') this.options.onMove('b');
    else if (spot === 'screen') {
      if (!this.runway) this.options.onOpen();
    } else if (spot === 'coin') this.options.onCoin();
    else if (spot === 'sign') this.options.onSign();
    else if (spot === 'dodo') this.options.onDodo();
  }

  private place(spot: Spot): { x: number; y: number } {
    const object = [...this.spots].find(([, name]) => name === spot)?.[0];
    if (!object) throw new Error(`The machine has no ${spot}`);
    const { x, y } = toScreen(this.stage, object.getWorldPosition(new Vector3()));
    const box = this.stage.renderer.domElement.getBoundingClientRect();
    return { x: x + box.left, y: y + box.top };
  }

  private wake(): void {
    const awake = this.visible && !document.hidden;
    this.screen.setPlaying(awake);
    if (this.frame || !awake) return;
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.draw);
  }

  private readonly draw = (now: number): void => {
    this.frame = 0;
    const dt = clamp((now - this.last) / 1000, 0, 0.05);
    this.last = now;
    this.time += dt;
    this.playRunway(dt);
    this.screen.update(dt);
    this.glow.color.copy(this.screen.light);
    this.glow.intensity = this.screen.settled ? 26 : 18;
    this.moveControls(dt);
    this.moveCoin(dt);
    this.moveDodo(dt);
    this.updateSign(dt);
    this.sway.x = approach(this.sway.x, this.look.x * 0.55, 4, dt);
    this.sway.y = approach(this.sway.y, -this.look.y * 0.3, 4, dt);
    this.stage.render(dt, this.sway);
    this.drawn++;
    this.wake();
  };

  private moveControls(dt: number): void {
    const { stick, play, shuffle } = this.machine;
    this.tiltFor -= dt;
    if (this.tiltFor <= 0 && !this.drag) this.tiltGoal.set(0, 0);
    this.tilt.x = approach(this.tilt.x, this.tiltGoal.x, 26, dt);
    this.tilt.y = approach(this.tilt.y, this.tiltGoal.y, 26, dt);
    stick.rotation.set(this.tilt.y * 0.32, 0, -this.tilt.x * 0.32);
    for (const [name, model] of [
      ['play', play],
      ['shuffle', shuffle],
    ] as const) {
      const held = this.drag?.spot === name;
      this.pressed[name] = approach(this.pressed[name], held ? 1 : 0, held ? 40 : 12, dt);
      const cap = model.getObjectByName('cap');
      if (cap) cap.position.y = 0.1 - this.pressed[name] * 0.07;
    }
  }

  private moveCoin(dt: number): void {
    this.coinTime = Math.min(1, this.coinTime + dt / 0.55);
    const t = this.coinTime;
    this.coin.visible = t < 1;
    const inward = clamp((t - 0.55) / 0.45, 0, 1);
    this.coin.position.set(-0.13, (1 - Math.min(1, t / 0.55)) ** 2 * 0.9, 0.4 - inward * 0.6);
    this.coin.rotation.y = Math.PI / 2 + (1 - Math.min(1, t / 0.5)) * 5;
    if (t > 0.6 && t < 0.7) this.coinGlow = 1;
    this.coinGlow = approach(this.coinGlow, 0, 2.2, dt);
    const waiting = reducedMotion() ? 0.7 : 0.45 + 0.35 * Math.sin(this.time * 2.4);
    this.machine.coinLight.emissiveIntensity = waiting + this.coinGlow * 3;
  }

  private moveDodo(dt: number): void {
    const { dodo, eyes, stage } = this;
    const calm = reducedMotion();
    if (this.lightsFor > 0) {
      const caught = LIGHTS_ON_FOR - this.lightsFor;
      this.lightsFor -= dt;
      dodo.pose = caught < 0.7 ? 'hit' : 'cheer';
      const height = this.lightsFor > 0.45 ? (this.options.wide() ? -0.9 : -1.2) : -2.6;
      dodo.position.y = calm ? height : approach(dodo.position.y, height, 11, dt);
      if (!calm) dodo.update(dt);
      if (this.lightsFor <= 0) {
        this.hide(-this.hideout.position.x);
        this.eyesIn = EYES_BACK_AFTER;
      }
    } else {
      this.eyesIn -= dt;
      eyes.visible = this.eyesIn <= 0;
      this.blinkIn -= dt;
      if (this.blinkIn < -0.13) this.blinkIn = 1.4 + Math.random() * 3.6;
      eyes.scale.y = this.blinkIn < 0 && !calm ? 0.08 : 1;
      eyes.rotation.set(this.look.y * 0.5, this.look.x * 0.9, 0);
    }
    const goal = this.lightsFor > 0.3 ? 1 : 0;
    this.lit = calm ? goal : approach(this.lit, goal, goal ? 16 : 7, dt);
    stage.setSky(this.sky.copy(ROOM).lerp(ROOM_LIT, this.lit), this.sky);
    stage.setAmbient(this.ambient, 0.12 + this.lit * 1.6);
    this.wallLight.intensity = WALL_LIGHT + this.lit * 420;
  }

  private readonly ambient = new Color('#C9CBD0');

  private updateSign(dt: number): void {
    if (this.signFor <= 0) return;
    this.signFor -= dt;
    this.flicker -= dt;
    const calm = reducedMotion();
    const steady = this.flicker <= 0 || calm;
    // The bulbs behind the second "do" give up, and the sign turns into an order.
    const dead = this.signFor > 0 && (steady || Math.sin(this.time * 47) > 0);
    const text = dead ? 'Do Games' : NAME;
    if (text === this.signText) return;
    this.signText = text;
    this.machine.writeSign(NAME, (i) => !dead || (i !== 2 && i !== 3));
  }

  async open(): Promise<void> {
    drawIdle(this.pixels);
    this.pixelMap.needsUpdate = true;
    this.screen.showDrawing(this.pixelMap, new Color('#4F660D'));
    await this.stage.warmUp();
    this.listen();
    window.__dodoHub = {
      backend: this.stage.backend,
      showing: () => this.showing,
      frames: () => this.drawn,
      settled: () => this.screen.settled,
      at: (spot) => this.place(spot),
      lit: () => this.lightsFor > 0,
      sign: () => this.signText,
      runway: () => (this.runway ? structuredClone(this.runway) : null),
    };
    this.wake();
  }
}

export async function createArcade(host: HTMLElement, options: Options): Promise<Arcade> {
  // The sign is drawn on a canvas, which does not wait for fonts by itself.
  await Promise.allSettled(
    [400, 700].map((weight) => document.fonts.load(`${weight} 100px "Apfel Grotezk"`)),
  );
  const stage = await Stage.create(host);
  const arcade = new ArcadeScene(stage, options);
  await arcade.open();
  host.classList.add('is-live');
  return arcade;
}
