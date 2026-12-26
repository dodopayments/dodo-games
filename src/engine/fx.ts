import {
  cos,
  exp,
  float,
  instancedDynamicBufferAttribute,
  max,
  positionLocal,
  sin,
  step,
  uniform,
  vec3,
} from 'three/tsl';
import {
  BoxGeometry,
  Color,
  type ColorRepresentation,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  Mesh,
  MeshStandardNodeMaterial,
  type Node,
  Vector3,
} from 'three/webgpu';
import { clamp } from './math.ts';
import { reducedMotion } from './motion.ts';
import { toScreen } from './project.ts';
import type { Stage } from './stage.ts';

const CAPACITY = 1024;

export interface Burst {
  count: number;
  color: ColorRepresentation | ColorRepresentation[];
  /** World units per second. */
  speed: number;
  /** Seconds. */
  life?: number;
  size?: number;
  gravity?: number;
  /** Higher values slow pieces down sooner. */
  drag?: number;
  /** Direction pieces favour, added to the random spread. */
  toward?: [number, number, number];
  /** Random offset of the start position. */
  spread?: number;
  /** 0 is matte debris, 1 and up glows. */
  glow?: number;
}

export interface FloatOptions {
  color?: string;
  /** CSS pixels. */
  size?: number;
}

/**
 * Particles, screen shake, flashes, hit-stop and floating text. Under reduced motion everything here is a
 * no-op except the text, which appears without moving.
 */
export class Fx {
  /** Shake requests that were honoured. Read by tests. */
  shakes = 0;
  /** Particles spawned so far. Read by tests. */
  emitted = 0;
  readonly shakeOffset = new Vector3();
  private time = 0;
  private cursor = 0;
  private trauma = 0;
  private shakeSize = 0;
  private freeze = 0;
  private readonly clock = uniform(0);
  private readonly mesh: Mesh;
  private readonly start = new InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4);
  private readonly velocity = new InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4);
  private readonly tint = new InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4);
  private readonly physics = new InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4);
  private readonly labels: HTMLElement;
  private readonly flashLayer: HTMLElement;
  private readonly color = new Color();
  private readonly stage: Stage;

  constructor(stage: Stage, overlay: HTMLElement) {
    this.stage = stage;
    this.labels = document.createElement('div');
    this.labels.className = 'floats';
    this.labels.setAttribute('aria-hidden', 'true');
    this.flashLayer = document.createElement('div');
    this.flashLayer.className = 'flash';
    overlay.append(this.flashLayer, this.labels);

    for (const attribute of [this.start, this.velocity, this.tint, this.physics]) {
      attribute.setUsage(DynamicDrawUsage);
    }
    this.mesh = new Mesh(new BoxGeometry(1, 1, 1), this.material());
    this.mesh.count = CAPACITY;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    stage.scene.add(this.mesh);
  }

  /** All motion is worked out on the GPU from the spawn data, so live particles cost no CPU time. */
  private material(): MeshStandardNodeMaterial {
    const start = instancedDynamicBufferAttribute<'vec4'>(this.start, 'vec4');
    const velocity = instancedDynamicBufferAttribute<'vec4'>(this.velocity, 'vec4');
    const tint = instancedDynamicBufferAttribute<'vec4'>(this.tint, 'vec4');
    const physics = instancedDynamicBufferAttribute<'vec4'>(this.physics, 'vec4');
    const age = this.clock.sub(start.w);
    const life = max(velocity.w, 0.0001);
    const t = age.div(life);
    const alive = step(0, age).mul(step(t, 1));
    const drag = max(physics.y, 0.001);
    const travel = velocity.xyz.mul(
      float(1)
        .sub(exp(drag.mul(age).negate()))
        .div(drag),
    );
    const fall = vec3(0, physics.x.mul(age).mul(age).mul(-0.5), 0);
    const size = tint.w.mul(float(1).sub(t.mul(t))).mul(alive);
    const angle = physics.z.mul(age);
    const spin = (v: Node<'vec3'>) => {
      const x = v.x.mul(cos(angle)).sub(v.y.mul(sin(angle)));
      const y = v.x.mul(sin(angle)).add(v.y.mul(cos(angle)));
      const half = angle.mul(0.7);
      return vec3(x, y.mul(cos(half)).sub(v.z.mul(sin(half))), y.mul(sin(half)).add(v.z.mul(cos(half))));
    };
    const material = new MeshStandardNodeMaterial({ roughness: 0.5 });
    material.positionNode = spin(positionLocal).mul(size).add(start.xyz).add(travel).add(fall);
    material.colorNode = tint.xyz;
    material.emissiveNode = tint.xyz.mul(physics.w);
    return material;
  }

  burst(at: Vector3, options: Burst): void {
    if (reducedMotion()) return;
    const colors = Array.isArray(options.color) ? options.color : [options.color];
    const life = options.life ?? 0.7;
    const [tx, ty, tz] = options.toward ?? [0, 0, 0];
    const spread = options.spread ?? 0;
    for (let n = 0; n < options.count; n++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % CAPACITY;
      const z = Math.random() * 2 - 1;
      const angle = Math.random() * Math.PI * 2;
      const flat = Math.sqrt(1 - z * z);
      const speed = options.speed * (0.35 + Math.random() * 0.65);
      const seconds = life * (0.6 + Math.random() * 0.4);
      const jitter = () => (Math.random() - 0.5) * 2 * spread;
      this.start.setXYZW(i, at.x + jitter(), at.y + jitter(), at.z + jitter(), this.time);
      this.velocity.setXYZW(
        i,
        Math.cos(angle) * flat * speed + tx,
        Math.sin(angle) * flat * speed + ty,
        z * speed + tz,
        seconds,
      );
      this.color.set(colors[n % colors.length] ?? '#ffffff');
      const size = (options.size ?? 0.12) * (0.5 + Math.random() * 0.7);
      this.tint.setXYZW(i, this.color.r, this.color.g, this.color.b, size);
      this.physics.setXYZW(
        i,
        options.gravity ?? 0,
        options.drag ?? 1.5,
        (Math.random() - 0.5) * 18,
        options.glow ?? 0,
      );
    }
    this.emitted += options.count;
    for (const attribute of [this.start, this.velocity, this.tint, this.physics])
      attribute.needsUpdate = true;
  }

  /** Party paper for wins and milestones. `size` is roughly how wide the cloud gets, in world units. */
  confetti(at: Vector3, count = 40, size = 5): void {
    this.burst(at, {
      count,
      color: ['#C6FE1E', '#FFB020', '#FF4757', '#4DA3FF', '#FFFFFF'],
      speed: size * 1.5,
      life: 1.7,
      size: size * 0.04,
      gravity: size * 1.6,
      drag: 1.6,
      toward: [0, size * 0.8, 0],
      spread: size * 0.12,
      glow: 0.15,
    });
  }

  /** `strength` 0 to 1. `size` is the furthest the camera moves, in world units. */
  shake(strength: number, size = 0.35): void {
    if (reducedMotion()) return;
    this.shakes++;
    this.trauma = clamp(this.trauma + strength, 0, 1);
    this.shakeSize = size;
  }

  /** Freezes the simulation for a few frames so a big hit lands. */
  hitStop(seconds: number): void {
    if (!reducedMotion()) this.freeze = Math.max(this.freeze, seconds);
  }

  get frozen(): boolean {
    return this.freeze > 0;
  }

  flash(color: string, opacity = 0.35): void {
    if (reducedMotion()) return;
    this.flashLayer.style.background = color;
    this.flashLayer.animate([{ opacity }, { opacity: 0 }], { duration: 260, easing: 'ease-out' });
  }

  /** Short text that rises from a world position. */
  text(at: Vector3, message: string, options: FloatOptions = {}): void {
    const screen = toScreen(this.stage, at);
    if (!screen.visible) return;
    if (this.labels.childElementCount > 14) this.labels.firstElementChild?.remove();
    const label = document.createElement('span');
    label.textContent = message;
    label.style.top = `${clamp(screen.y, 64, this.stage.viewport.height - 32)}px`;
    if (options.color) label.style.color = options.color;
    if (options.size) label.style.fontSize = `${options.size}px`;
    this.labels.append(label);
    // Kept whole on narrow screens. It grows to 1.12 of its size below.
    const { width } = this.stage.viewport;
    const half = Math.min(label.offsetWidth * 0.56 + 8, width / 2);
    label.style.left = `${clamp(screen.x, half, width - half)}px`;
    const still = 'translate(-50%, -50%)';
    const frames = reducedMotion()
      ? [{ opacity: 1, transform: still }, { opacity: 1, transform: still, offset: 0.8 }, { opacity: 0 }]
      : [
          { opacity: 0, transform: `${still} scale(0.6)` },
          { opacity: 1, transform: 'translate(-50%, -90%) scale(1.12)', offset: 0.14 },
          { opacity: 1, transform: 'translate(-50%, -120%) scale(1)', offset: 0.6 },
          { opacity: 0, transform: 'translate(-50%, -200%) scale(1)' },
        ];
    label.animate(frames, { duration: 900, easing: 'ease-out' }).onfinish = () => label.remove();
  }

  update(dt: number): void {
    this.time += dt;
    this.clock.value = this.time;
    this.freeze = Math.max(0, this.freeze - dt);
    this.trauma = Math.max(0, this.trauma - dt * 1.9);
    const amount = this.trauma * this.trauma * this.shakeSize;
    this.shakeOffset.set(
      Math.sin(this.time * 71) * amount,
      Math.sin(this.time * 83 + 1.7) * amount,
      Math.sin(this.time * 59 + 4.1) * amount * 0.4,
    );
  }
}
