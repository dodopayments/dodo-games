import {
  abs,
  float,
  length,
  max,
  mix,
  smoothstep,
  step,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import {
  Color,
  DataTexture,
  LinearFilter,
  Mesh,
  MeshStandardNodeMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  Texture,
} from 'three/webgpu';
import { approach } from '../engine/math.ts';
import { reducedMotion } from '../engine/motion.ts';
import type { Slug } from '../manifest.ts';
import { SCREEN } from './machine.ts';

const RATIO = SCREEN.width / SCREEN.height;
const DARK = new Color('#0B0C0D');

/** Colour the picture throws on the machine: the average of the image, leaning toward its most vivid parts. */
function averageColor(image: CanvasImageSource): Color {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 12;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  if (!g) return DARK.clone();
  g.drawImage(image, 0, 0, 12, 12);
  const { data } = g.getImageData(0, 0, 12, 12);
  const sum = [0, 0, 0];
  let total = 0;
  for (let i = 0; i < data.length; i += 4) {
    const rgb = [data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0];
    const weight = 0.15 + (Math.max(...rgb) - Math.min(...rgb)) / 255;
    rgb.forEach((value, c) => {
      sum[c] = (sum[c] ?? 0) + value * weight;
    });
    total += weight * 255;
  }
  const [r = 0, g2 = 0, b = 0] = sum.map((value) => value / total);
  return new Color().setRGB(r, g2, b, SRGBColorSpace);
}

const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Could not load ${src}`));
    image.src = src;
  });

function pictureOf(image: HTMLImageElement | HTMLCanvasElement): Texture {
  const picture = new Texture(image);
  picture.colorSpace = SRGBColorSpace;
  picture.minFilter = LinearFilter;
  picture.generateMipmaps = false;
  picture.needsUpdate = true;
  return picture;
}

/**
 * Footage goes to the screen by way of a canvas. Three's own `VideoTexture` has the wrong colours without WebGPU
 * when it takes the place of a still picture.
 */
interface Film {
  video: HTMLVideoElement;
  copy: CanvasRenderingContext2D | null;
  picture: Texture;
  /** Moment of the footage that was copied last, in seconds. */
  at: number;
}

/** One each: the renderer treats two nodes with the same picture as one, and then neither can change alone. */
function black(): Texture {
  const picture = new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  picture.needsUpdate = true;
  return picture;
}

/** The machine's display. It cuts from one game to the next like an old set changing channel. */
export class Screen {
  readonly mesh: Mesh;
  /** Colour of the light coming off the picture right now. */
  readonly light = DARK.clone();
  private readonly glow = DARK.clone();
  private readonly from = texture(black());
  private readonly to = texture(black());
  private readonly fromZoom = uniform(1);
  private readonly toZoom = uniform(1);
  private readonly change = uniform(1);
  private readonly power = uniform(0);
  private readonly stills = new Map<Slug, Promise<{ picture: Texture; glow: Color }>>();
  private film: Film | null = null;
  private leaving: Film | null = null;
  private turn = 0;
  private playing = true;
  private on = false;
  private loading = false;

  constructor() {
    const material = new MeshStandardNodeMaterial({ color: '#020203', roughness: 1 });
    // Slightly wider toward the corners, as behind curved glass.
    const centred = uv().sub(0.5);
    const bent = centred.mul(centred.dot(centred).mul(0.045).add(0.985)).add(0.5);
    const picture = (source: typeof this.from, zoom: typeof this.fromZoom) =>
      source.sample(vec2(bent.x.sub(0.5).mul(zoom).add(0.5), bent.y)).rgb;
    // The old picture leaves downward while the new one follows it in, with a dark band between them.
    const seam = bent.y.add(this.change.mul(1.16)).sub(1.08);
    const rolling = mix(picture(this.from, this.fromZoom), picture(this.to, this.toZoom), step(0, seam)).mul(
      smoothstep(0, 0.07, abs(seam)),
    );
    const corner = abs(centred).mul(vec2(RATIO, 1)).sub(vec2(RATIO, 1).mul(0.5).sub(0.045));
    const rounded = smoothstep(0.045, 0.039, length(max(corner, 0)));
    const shade = float(1).sub(centred.dot(centred).mul(0.42));
    const open = smoothstep(this.power.mul(0.52), this.power.mul(0.52).sub(0.012), abs(centred.y));
    const flash = float(1).sub(this.power).mul(1.6).add(1);
    material.emissiveNode = vec4(rolling.mul(shade).mul(rounded).mul(open).mul(flash), 1).rgb.max(vec3(0));
    this.mesh = new Mesh(new PlaneGeometry(SCREEN.width, SCREEN.height), material);
    this.mesh.position.set(...SCREEN.at);
    this.mesh.rotation.x = SCREEN.lean;
  }

  private still(slug: Slug): Promise<{ picture: Texture; glow: Color }> {
    const known = this.stills.get(slug);
    if (known) return known;
    const made = loadImage(`/assets/images/${slug}.webp`).then((image) => ({
      picture: pictureOf(image),
      glow: averageColor(image),
    }));
    this.stills.set(slug, made);
    return made;
  }

  /** Footage that leaves is only paused until the next cut, because it is still on screen while it rolls away. */
  private cutTo(picture: Texture, zoom: number, glow: Color, film: Film | null = null): void {
    this.from.value = this.to.value;
    this.fromZoom.value = this.toZoom.value;
    this.to.value = picture;
    this.toZoom.value = zoom;
    if (this.leaving) {
      unload(this.leaving.video);
      this.leaving.picture.dispose();
    }
    this.leaving = this.film;
    this.leaving?.video.pause();
    this.film = film;
    this.change.value = reducedMotion() ? 1 : 0;
    this.glow.copy(glow);
    this.on = true;
  }

  /** Shows the game's still at once, then its footage as soon as enough of it has arrived. */
  async showGame(slug: Slug): Promise<void> {
    const turn = ++this.turn;
    this.loading = true;
    const { picture, glow } = await this.still(slug);
    if (turn !== this.turn) return;
    this.loading = false;
    const { width, height } = picture.image as HTMLImageElement;
    this.cutTo(picture, RATIO / (width / height), glow);
    if (reducedMotion()) return;

    const video = document.createElement('video');
    video.muted = video.loop = video.playsInline = true;
    video.preload = 'auto';
    video.src = `/assets/loops/${slug}.mp4`;
    const started = await play(video);
    if (turn !== this.turn || !started) {
      unload(video);
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const film: Film = { video, picture: pictureOf(canvas), copy: canvas.getContext('2d'), at: -1 };
    this.cutTo(film.picture, 1, glow, film);
    if (!this.playing) video.pause();
  }

  /** Shows something drawn on a canvas. Call `needsUpdate` on the picture after drawing. */
  showDrawing(picture: Texture, glow: Color): void {
    this.turn++;
    this.loading = false;
    this.cutTo(picture, 1, glow);
  }

  /** Footage stops while nobody can see it. */
  setPlaying(playing: boolean): void {
    if (playing === this.playing) return;
    this.playing = playing;
    if (!this.film) return;
    if (playing) void play(this.film.video);
    else this.film.video.pause();
  }

  update(dt: number): void {
    const { film } = this;
    // The footage has 30 frames a second, so most screen refreshes have nothing new to copy.
    if (film && Math.abs(film.video.currentTime - film.at) > 1 / 31) {
      film.at = film.video.currentTime;
      film.copy?.drawImage(film.video, 0, 0);
      film.picture.needsUpdate = true;
    }
    const calm = reducedMotion();
    this.power.value = calm ? 1 : approach(this.power.value, this.on ? 1 : 0, 9, dt);
    this.change.value = calm ? 1 : approach(this.change.value, 1.02, 7, dt);
    this.light.lerp(this.glow, calm ? 1 : 1 - Math.exp(-6 * dt));
  }

  get settled(): boolean {
    return this.on && !this.loading && this.change.value > 0.98 && this.power.value > 0.98;
  }
}

/** False when the browser refuses, as phones do while saving power. The still picture is fine then. */
const play = (video: HTMLVideoElement) =>
  video.play().then(
    () => true,
    () => false,
  );

/** Lets go of the file, so a phone does not keep decoding footage nobody sees. */
function unload(video: HTMLVideoElement): void {
  video.pause();
  video.removeAttribute('src');
  video.load();
}
