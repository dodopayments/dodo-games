import { Group, type Mesh, type MeshStandardNodeMaterial, Vector3 } from 'three/webgpu';
import { clay, LIME, ownClay } from '../../engine/materials.ts';
import { easeInOutCubic, easeOutCubic, lerp } from '../../engine/math.ts';
import { coin } from '../../engine/models/props.ts';
import { bake, part, sphere, torus } from '../../engine/models/shapes.ts';
import { reducedMotion } from '../../engine/motion.ts';
import type { Stage } from '../../engine/stage.ts';
import { BotModel } from './bots.ts';
import type { BotKind } from './sim.ts';

interface Ring {
  mesh: Mesh;
  skin: MeshStandardNodeMaterial;
  age: number;
  size: number;
}

interface Ghost {
  model: BotModel;
  age: number;
  size: number;
}

interface Flight {
  model: Group;
  from: Vector3;
  /** Client pixels. */
  to: { x: number; y: number };
  age: number;
  lands: () => void;
}

const RING_SECONDS = 0.42;
const GHOST_SECONDS = 0.13;
const FLIGHT_SECONDS = 0.62;

/** Short-lived things that are only for show: shock rings, squashed bots and coins on their way to the HUD. */
export class Effects extends Group {
  private readonly rings: Ring[];
  private readonly ghosts: Ghost[] = [];
  private readonly flights: Flight[];
  private nextRing = 0;
  private readonly goal = new Vector3();
  private readonly stage: Stage;

  constructor(stage: Stage) {
    super();
    this.stage = stage;
    this.rings = Array.from({ length: 12 }, () => {
      const skin = ownClay(LIME, { rough: 0.6, opacity: 0.9 });
      const mesh = part(torus(1, 0.07), skin, { turn: [Math.PI / 2, 0, 0], shadow: false }, this);
      mesh.visible = false;
      return { mesh, skin, age: 1, size: 1 };
    });
    const model = bake(coin());
    this.flights = Array.from({ length: 10 }, () => {
      const g = new Group();
      g.add(model.clone());
      g.visible = false;
      this.add(g);
      return { model: g, from: new Vector3(), to: { x: 0, y: 0 }, age: 1, lands: () => {} };
    });
  }

  /** A ring that spreads over the plate. */
  ring(at: Vector3, color: string, size: number): void {
    if (reducedMotion()) return;
    const ring = this.rings[this.nextRing];
    this.nextRing = (this.nextRing + 1) % this.rings.length;
    if (!ring) return;
    ring.age = 0;
    ring.size = size;
    ring.skin.color.set(color);
    ring.mesh.position.set(at.x, at.y + 0.08, at.z);
    ring.mesh.visible = true;
  }

  /** The popped bot, flattened for a moment before it is gone. */
  squash(kind: BotKind, at: Vector3, turn: number): void {
    if (reducedMotion()) return;
    let ghost = this.ghosts.find((g) => g.model.kind === kind && !g.model.visible);
    if (!ghost) {
      ghost = { model: new BotModel(kind), age: 1, size: 1 };
      this.ghosts.push(ghost);
      this.add(ghost.model);
    }
    ghost.age = 0;
    ghost.model.reset();
    ghost.model.update(1, 0, 0);
    ghost.size = ghost.model.scale.x;
    ghost.model.hurt();
    ghost.model.position.copy(at);
    ghost.model.rotation.y = turn;
    ghost.model.visible = true;
  }

  /** Sends a coin to a spot on the screen, and calls `lands` when it gets there. */
  coin(from: Vector3, to: { x: number; y: number }, lands: () => void): void {
    const flight = this.flights.find((f) => !f.model.visible);
    if (!flight || reducedMotion()) {
      lands();
      return;
    }
    flight.from.copy(from);
    flight.to = to;
    flight.age = 0;
    flight.lands = lands;
    flight.model.visible = true;
    flight.model.position.copy(from);
  }

  clearAll(): void {
    for (const { mesh } of this.rings) mesh.visible = false;
    for (const { model } of this.ghosts) model.visible = false;
    for (const { model } of this.flights) model.visible = false;
  }

  update(dt: number): void {
    for (const ring of this.rings) {
      if (!ring.mesh.visible) continue;
      ring.age += dt / RING_SECONDS;
      const spread = ring.size * (0.25 + 0.75 * easeOutCubic(Math.min(1, ring.age)));
      ring.mesh.scale.set(spread, spread, 0.6);
      ring.skin.opacity = 0.9 * (1 - ring.age);
      if (ring.age >= 1) ring.mesh.visible = false;
    }
    for (const ghost of this.ghosts) {
      if (!ghost.model.visible) continue;
      ghost.age += dt / GHOST_SECONDS;
      const flat = Math.min(1, ghost.age);
      ghost.model.scale.set(
        ghost.size * (1 + flat * 0.7),
        ghost.size * (1 - flat * 0.85),
        ghost.size * (1 + flat * 0.7),
      );
      if (ghost.age >= 1) {
        ghost.model.visible = false;
        ghost.model.reset();
      }
    }
    const { camera, viewport } = this.stage;
    for (const flight of this.flights) {
      const { model, from, to } = flight;
      if (!model.visible) continue;
      flight.age += dt / FLIGHT_SECONDS;
      const t = Math.min(1, flight.age);
      // A point under the HUD, two thirds of the way from the camera to the plate.
      this.goal.set((to.x / viewport.width) * 2 - 1, 1 - (to.y / viewport.height) * 2, 0.5).unproject(camera);
      this.goal
        .sub(camera.position)
        .normalize()
        .multiplyScalar(camera.position.length() * 0.66)
        .add(camera.position);
      model.position.lerpVectors(from, this.goal, easeInOutCubic(t));
      model.position.y += Math.sin(t * Math.PI) * 1.6;
      model.scale.setScalar(lerp(0.85, 0.62, t));
      model.rotation.y += dt * 14;
      if (t < 1) continue;
      model.visible = false;
      flight.lands();
    }
  }
}

/** A turret shot. */
export function bolt(): Group {
  const g = new Group();
  part(
    sphere(0.17, 14),
    clay(LIME, { glow: LIME, glowStrength: 1.6 }),
    { scale: [1, 1, 1.5], shadow: false },
    g,
  );
  return g;
}
