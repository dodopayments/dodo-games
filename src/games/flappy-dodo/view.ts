import { Box3, Fog, type Group, Vector3 } from 'three/webgpu';
import { clay } from '../../engine/materials.ts';
import { approach, clamp, easeOutCubic, lerp } from '../../engine/math.ts';
import { Dodo } from '../../engine/models/dodo.ts';
import { group, part, sphere } from '../../engine/models/shapes.ts';
import { Pool } from '../../engine/pool.ts';
import type { GameContext } from '../../engine/runtime.ts';
import { createCity } from './city.ts';
import { fadeGhosts, hasFace, PipeModel, PX, samplePipes } from './pipes.ts';
import { DODO_X, type Pipe, RULES, type State } from './sim.ts';
import { createWeather } from './weather.ts';

const DODO_SIZE = 0.52;
/** Middle of the dodo model above its feet. */
const DODO_MIDDLE = 0.8;

/** Distance the haze is set up for. A camera further back pushes the haze back with it. */
const HAZE = { from: 14, near: 12.5, far: 62 };

/** Shoulder angle while gliding, in radians from hanging down. */
const GLIDE = 1;

/** Long flight feathers for the shared model's stubby wings, hinged at the same shoulders. */
function flightWings(dodo: Dodo): (angle: number) => void {
  const feather = clay('#9AD30A', { rough: 0.6 });
  const tip = clay('#EDFFB8', { rough: 0.65 });
  const wings = ([1, -1] as const).map((side) => {
    const shoulder = group([-0.06, 0.78, side * 0.4], dodo);
    for (const [x, length, lean] of [
      [0.04, 0.27, -0.5],
      [-0.03, 0.35, -0.78],
      [-0.08, 0.36, -1.1],
    ] as const) {
      const quill = group([x, 0, 0], shoulder);
      quill.rotation.z = lean;
      part(sphere(1, 16), feather, { at: [0, -length, 0], scale: [0.16, length, 0.055] }, quill);
      part(sphere(1, 12), tip, { at: [0, -length * 1.7, 0], scale: [0.085, length * 0.27, 0.05] }, quill);
    }
    return { shoulder, side };
  });
  return (angle) => {
    for (const { shoulder, side } of wings) shoulder.rotation.x = -side * angle;
  };
}

/** A beat from 1 to 0: wings snap up, sweep down hard, then drift back to the glide. */
function beatAngle(beat: number): number {
  const t = 1 - beat;
  if (t < 0.2) return lerp(GLIDE, 2.35, t / 0.2);
  if (t < 0.6) return lerp(2.35, 0.35, easeOutCubic((t - 0.2) / 0.4));
  return lerp(0.35, GLIDE, (t - 0.6) / 0.4);
}

export function createView(ctx: GameContext) {
  const { stage } = ctx;
  const world: Group = group([0, 0, 0], stage.scene);
  const city = createCity();
  const weather = createWeather(ctx);
  world.add(city.root, weather.root);

  const pipes = new Pool<Pipe, PipeModel>(
    (pipe) => new PipeModel(pipe),
    (pipe) => `${pipe.mode} ${hasFace(pipe)}`,
  );
  world.add(pipes);
  // The first frame puts these away as spares, and the stage compiles hidden things too.
  pipes.sync([], samplePipes, () => {});

  /** Turns around its middle, which is where the rules put the dodo. */
  const bird = group([DODO_X / PX, 0, 0], world);
  const dodo = new Dodo();
  dodo.scale.setScalar(DODO_SIZE);
  dodo.position.y = -DODO_MIDDLE * DODO_SIZE;
  dodo.rotation.y = -0.42;
  bird.add(dodo);
  const spread = flightWings(dodo);

  const box = new Box3();
  let time = 0;
  let beat = 0;
  let wing = GLIDE;
  /** Edges of the picture where the pipes are. */
  const seen = { left: 0, right: 1 };

  /** World height of a y from the rules. */
  const up = (state: State, y: number) => (state.field.h - RULES.ground - y) / PX;

  return {
    layout(state: State) {
      const w = state.field.w / PX;
      const h = (state.field.h - RULES.ground) / PX;
      const { insets, viewport } = stage;
      const flush = { right: -insets.right };
      if (ctx.phase === 'menu') {
        box.min.set(-0.6, h * 0.16, -0.5);
        box.max.set(Math.min(w * 0.964, 4.7), h * 0.9, 0.5);
        stage.fit(box, new Vector3(-0.42, 0.1, 1), flush);
      } else {
        // Pipes start right at the edge of the picture. What a wide screen has to spare goes to the left.
        const free = (viewport.width - insets.left) / (viewport.height - insets.top - insets.bottom);
        const span = Math.max(w, 1.08 * (h + 0.15) * free);
        box.min.set(w - span, -0.15, -0.3);
        box.max.set(w - span * 0.036, h, 0.3);
        stage.fit(box, new Vector3(-0.1, 0.05, 1), flush);
      }
      const area = stage.playArea();
      const unit = (box.max.x - box.min.x) / (area.right - area.left);
      seen.left = box.min.x - area.left * unit;
      seen.right = box.max.x + (viewport.width - area.right) * unit;
      stage.shadowArea(
        new Vector3((seen.left + seen.right) / 2, h * 0.42, -1),
        Math.max(5, (seen.right - seen.left) * 0.6),
      );
    },

    /** A new run starts in the morning, whatever the last one ended in. */
    started: () => weather.clear(),

    render(prev: State, curr: State, alpha: number, dt: number) {
      const moving = ctx.phase !== 'paused';
      if (moving) time += dt;
      const scroll = lerp(prev.scroll, curr.scroll, alpha) / PX;
      city.scroll(scroll, time);
      const size = { width: curr.field.w / PX, height: curr.field.h / PX, ...seen };
      const wind = moving ? dt : 0;
      weather.update(wind, curr, { scroll, time, ...size }, ctx.phase === 'playing');
      city.light(clamp((weather.gloom - 0.35) * 1.5, 0, 1));
      const { fog } = stage.scene;
      if (fog instanceof Fog) {
        const back = Math.max(0, stage.camera.position.z - HAZE.from);
        fog.near = HAZE.near + back;
        fog.far = HAZE.far + back;
      }

      const y = lerp(prev.dodo.y, curr.dodo.y, alpha);
      fadeGhosts(curr.tick);
      pipes.sync(prev.pipes, curr.pipes, (model, pipe, before) => {
        model.place(pipe, before, alpha, curr.field.h, y);
      });

      const crashed = curr.phase === 'crashed';
      // Knocked back and out towards the camera, so it lands in front of the pipes instead of inside one.
      bird.position.x = crashed ? approach(bird.position.x, DODO_X / PX - 0.35, 2.5, dt) : DODO_X / PX;
      bird.position.z = crashed ? approach(bird.position.z, 0.95, 5, dt) : 0;
      bird.position.y = up(curr, y);
      if (crashed) {
        bird.rotation.z = approach(bird.rotation.z, -Math.PI * 0.55, 5, dt);
      } else {
        const tilt = clamp(curr.dodo.vy * 0.12, -Math.PI / 3, Math.PI / 4);
        bird.rotation.z = approach(bird.rotation.z, -tilt, 9.75, moving ? dt : 0);
      }
      if (moving) beat = Math.max(0, beat - dt * 3.2);
      wing = approach(wing, crashed ? 1.7 : beatAngle(beat), 34, moving ? dt : 0);
      spread(wing);
      dodo.pose = crashed ? 'hit' : 'fly';
      dodo.pace = 1.1 + beat * 6.5;
      dodo.update(moving ? dt : 0);
    },

    /** One strong wing beat. */
    flap(): void {
      beat = 1;
      dodo.bounce(-0.5);
    },
    hit: () => dodo.bounce(1.1),
    /** World position of the dodo. */
    dodoAt: (state: State) => new Vector3(DODO_X / PX, up(state, state.dodo.y), 0),
    /** World position of the mouth of the upper pipe. */
    pipeAt(state: State, id: number): Vector3 | null {
      const pipe = state.pipes.find((p) => p.id === id);
      return pipe
        ? new Vector3((pipe.x + RULES.pipeWidth / 2) / PX, up(state, pipe.top + pipe.dropY), 0.4)
        : null;
    },
  };
}
