import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { emissive, mix, mrt, output, pass, screenUV, smoothstep, uniform, vec4 } from 'three/tsl';
import {
  type Box3,
  Color,
  type ColorRepresentation,
  DirectionalLight,
  Fog,
  HemisphereLight,
  NeutralToneMapping,
  PCFShadowMap,
  PerspectiveCamera,
  PMREMGenerator,
  Quaternion,
  RenderPipeline,
  Scene,
  Vector3,
  WebGPURenderer,
} from 'three/webgpu';
import { fitBox, type Insets, screenBounds } from './fit.ts';
import { approach, damp } from './math.ts';
import { reducedMotion } from './motion.ts';
import { forceWebGL, type Quality, qualityFromUrl } from './params.ts';

export interface Look {
  /** Background gradient, top to bottom of the screen. */
  sky: [ColorRepresentation, ColorRepresentation];
  fog?: { color: ColorRepresentation; near: number; far: number } | null;
  sun: { color: ColorRepresentation; intensity: number; from: [number, number, number] };
  /** Light from the sky and light bounced off the ground. */
  ambient: { sky: ColorRepresentation; ground: ColorRepresentation; intensity: number };
  /** Strength of soft studio reflections. */
  reflections?: number;
  bloom?: { strength: number; radius?: number };
  exposure?: number;
  /** 0 for none, 1 for heavy darkening at the corners. */
  vignette?: number;
}

interface Tier {
  pixelRatio: number;
  shadow: number;
  bloom: boolean;
}

const TIERS: Record<Quality, Tier> = {
  high: { pixelRatio: 2, shadow: 2048, bloom: true },
  medium: { pixelRatio: 1.5, shadow: 1024, bloom: true },
  low: { pixelRatio: 1, shadow: 0, bloom: false },
};

/** Frames slower than this for a sustained stretch drop the quality one step. It never climbs back mid-visit. */
const SLOW_FRAME = 1 / 42;

export class Stage {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(38, 1, 0.1, 600);
  readonly sun = new DirectionalLight();
  readonly renderer: WebGPURenderer;
  quality: Quality;
  viewport = { width: 1, height: 1 };
  /** Space kept free of play area. The shell updates this from the real HUD size. */
  insets: Insets = { top: 72, right: 16, bottom: 16, left: 16 };
  onResize: () => void = () => {};
  /** Slides the whole picture by this many CSS pixels, to make room for a menu panel. Eased by `render`. */
  slide = { x: 0, y: 0 };
  private readonly slid = { x: 0, y: 0 };
  private readonly hemisphere = new HemisphereLight();
  private readonly skyTop = uniform(new Color());
  private readonly skyBottom = uniform(new Color());
  private readonly vignette = uniform(0);
  private readonly bloomStrength = uniform(0.5);
  private readonly bloomRadius = uniform(0.4);
  private pipeline: RenderPipeline | null = null;
  private passes: { dispose(): void }[] = [];
  private slowFor = 0;
  private readonly qualityLocked: boolean;
  private readonly offset = new Vector3();
  private readonly restPosition = new Vector3();
  private readonly restTurn = new Quaternion();
  /** Where the camera is heading. It glides there, so starting a run feels like one continuous shot. */
  private readonly goal = { position: new Vector3(), turn: new Quaternion(), placed: false };
  private area = { left: 0, top: 0, right: 0, bottom: 0 };

  private readonly host: HTMLElement;

  private constructor(host: HTMLElement) {
    this.host = host;
    this.renderer = new WebGPURenderer({ antialias: true, forceWebGL, powerPreference: 'high-performance' });
    const fromUrl = qualityFromUrl();
    this.qualityLocked = fromUrl !== null;
    this.quality = fromUrl ?? (matchMedia('(pointer: coarse)').matches ? 'medium' : 'high');
  }

  static async create(host: HTMLElement): Promise<Stage> {
    const stage = new Stage(host);
    await stage.init();
    return stage;
  }

  get backend(): 'webgpu' | 'webgl' {
    return 'isWebGPUBackend' in this.renderer.backend ? 'webgpu' : 'webgl';
  }

  private async init(): Promise<void> {
    const { renderer, scene, sun } = this;
    await renderer.init();
    renderer.toneMapping = NeutralToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    renderer.domElement.className = 'stage';
    renderer.domElement.setAttribute('aria-hidden', 'true');
    this.host.prepend(renderer.domElement);

    const pmrem = new PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    scene.backgroundNode = mix(this.skyTop, this.skyBottom, smoothstep(0.02, 0.98, screenUV.y));

    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    sun.shadow.radius = 4;
    scene.add(this.hemisphere, sun, sun.target);

    this.applyQuality();
    this.resize();
    new ResizeObserver(() => this.resize()).observe(this.host);
  }

  setLook(look: Look): void {
    this.skyTop.value.set(look.sky[0]);
    this.skyBottom.value.set(look.sky[1]);
    this.scene.fog = look.fog ? new Fog(look.fog.color, look.fog.near, look.fog.far) : null;
    this.sun.color.set(look.sun.color);
    this.sun.intensity = look.sun.intensity;
    this.sun.position.set(...look.sun.from);
    this.hemisphere.color.set(look.ambient.sky);
    this.hemisphere.groundColor.set(look.ambient.ground);
    this.hemisphere.intensity = look.ambient.intensity;
    this.scene.environmentIntensity = look.reflections ?? 0.35;
    this.bloomStrength.value = look.bloom?.strength ?? 0.45;
    this.bloomRadius.value = look.bloom?.radius ?? 0.5;
    this.renderer.toneMappingExposure = look.exposure ?? 1;
    this.vignette.value = look.vignette ?? 0.25;
  }

  /** Background colours, for games that animate the time of day. */
  setSky(top: Color, bottom: Color): void {
    this.skyTop.value.copy(top);
    this.skyBottom.value.copy(bottom);
  }

  /** Light from the sky, for the same games. */
  setAmbient(sky: Color, intensity: number): void {
    this.hemisphere.color.copy(sky);
    this.hemisphere.intensity = intensity;
  }

  /** Points the shadow map at the area that matters. Smaller areas give crisper shadows. */
  shadowArea(center: Vector3, radius: number): void {
    const { sun } = this;
    const direction = sun.position.clone().sub(sun.target.position).normalize();
    sun.target.position.copy(center);
    sun.position.copy(center).addScaledVector(direction, radius * 2.5);
    const camera = sun.shadow.camera;
    camera.left = camera.bottom = -radius;
    camera.right = camera.top = radius;
    camera.near = 0.1;
    camera.far = radius * 6;
    camera.updateProjectionMatrix();
  }

  /** Frames `box` in the free part of the viewport, seen from `direction`. The camera glides there. */
  fit(box: Box3, direction: Vector3, extra: Partial<Insets> = {}): void {
    const insets = {
      top: this.insets.top + (extra.top ?? 0),
      right: this.insets.right + (extra.right ?? 0),
      bottom: this.insets.bottom + (extra.bottom ?? 0),
      left: this.insets.left + (extra.left ?? 0),
    };
    const { camera, goal, viewport } = this;
    this.restPosition.copy(camera.position);
    this.restTurn.copy(camera.quaternion);
    fitBox(camera, box, direction, viewport, insets);
    goal.position.copy(camera.position);
    goal.turn.copy(camera.quaternion);
    this.area = screenBounds(camera, box, viewport);
    if (!goal.placed || reducedMotion()) {
      goal.placed = true;
      return;
    }
    camera.position.copy(this.restPosition);
    camera.quaternion.copy(this.restTurn);
    camera.updateMatrixWorld();
  }

  /** Where the last fitted box sits on screen once the camera has settled, in CSS pixels. */
  playArea(): { left: number; top: number; right: number; bottom: number } {
    return this.area;
  }

  private applyQuality(): void {
    const tier = TIERS[this.quality];
    const { renderer, sun } = this;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, tier.pixelRatio));
    sun.castShadow = tier.shadow > 0;
    if (tier.shadow > 0) sun.shadow.mapSize.set(tier.shadow, tier.shadow);

    this.pipeline?.dispose();
    for (const old of this.passes) old.dispose();
    const scenePass = pass(this.scene, this.camera);
    this.passes = [scenePass];
    let color = vec4(scenePass.getTextureNode('output'));
    if (tier.bloom) {
      scenePass.setMRT(mrt({ output, emissive }));
      const glow = bloom(scenePass.getTextureNode('emissive'), 1, 0.5, 0);
      glow.strength = this.bloomStrength;
      glow.radius = this.bloomRadius;
      this.passes.push(glow);
      color = vec4(scenePass.getTextureNode('output').add(glow));
    }
    const corner = screenUV.sub(0.5).length().mul(1.25);
    const shade = smoothstep(0.35, 1, corner).mul(this.vignette).oneMinus();
    this.pipeline = new RenderPipeline(renderer, vec4(color.rgb.mul(shade), 1));
  }

  private resize(): void {
    const width = Math.max(1, this.host.clientWidth);
    const height = Math.max(1, this.host.clientHeight);
    this.viewport = { width, height };
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.goal.placed = false;
    this.onResize();
  }

  /** Compiles every material now in the scene, including hidden ones, so a first appearance does not stutter. */
  async warmUp(): Promise<void> {
    const hidden: { visible: boolean }[] = [];
    this.scene.traverse((object) => {
      if (object.visible) return;
      hidden.push(object);
      object.visible = true;
    });
    await this.renderer.compileAsync(this.scene, this.camera);
    for (const object of hidden) object.visible = false;
  }

  /** Draws one frame with the camera nudged by `shake` (world units), then puts the camera back. */
  render(dt: number, shake: Vector3): void {
    const { camera, goal } = this;
    camera.position.lerp(goal.position, damp(4.5, dt));
    camera.quaternion.slerp(goal.turn, damp(4.5, dt));
    this.restPosition.copy(camera.position);
    if (!reducedMotion()) {
      this.offset.copy(shake).applyQuaternion(camera.quaternion);
      camera.position.add(this.offset);
    }
    const { slide, slid, viewport } = this;
    slid.x = approach(slid.x, slide.x, 5, dt);
    slid.y = approach(slid.y, slide.y, 5, dt);
    const sliding = Math.abs(slid.x) > 0.5 || Math.abs(slid.y) > 0.5;
    if (sliding) {
      camera.setViewOffset(
        viewport.width,
        viewport.height,
        -slid.x,
        -slid.y,
        viewport.width,
        viewport.height,
      );
    }
    this.pipeline?.render();
    if (sliding) camera.clearViewOffset();
    camera.position.copy(this.restPosition);
    camera.updateMatrixWorld();
    this.watchFrameTime(dt);
  }

  private watchFrameTime(dt: number): void {
    if (this.qualityLocked || this.quality === 'low' || document.hidden) return;
    this.slowFor = dt > SLOW_FRAME ? this.slowFor + dt : Math.max(0, this.slowFor - dt * 2);
    if (this.slowFor < 2.5) return;
    this.slowFor = 0;
    this.quality = this.quality === 'high' ? 'medium' : 'low';
    this.applyQuality();
    this.resize();
  }
}
