import { Box3, Color, Fog, Group, type Object3D, Vector3 } from 'three/webgpu';
import { clay, LIME } from '../../engine/materials.ts';
import { approach, clamp, easeOutCubic, lerp } from '../../engine/math.ts';
import { Dodo } from '../../engine/models/dodo.ts';
import { cylinder, group, part, sphere, torus } from '../../engine/models/shapes.ts';
import { reducedMotion } from '../../engine/motion.ts';
import type { GameContext } from '../../engine/runtime.ts';
import { building, heightOf, LIT, roofColor } from './buildings.ts';
import { buildCity, LOT, PITCH, plotX, plotZ, STREET_Y } from './city.ts';
import { type Direction, levelOf, type Merge, type State, type Tile, TOP_LEVEL } from './sim.ts';

export const LOOK = {
  sky: ['#DDB9BE', '#FFD0A0'] as [string, string],
  sun: { color: '#FFD09A', intensity: 3.3, from: [-9, 6.8, 4.2] as [number, number, number] },
  ambient: { sky: '#D9D6F2', ground: '#D9A67C', intensity: 1.05 },
};
const DUSK = { sky: ['#1B1B45', '#C0627A'], sun: '#B06AA8', haze: '#6E4468', ambient: '#8C86D8' };
const HAZE = '#F6C8A2';

/** Seconds a block takes to cross the board. Moves do not wait for it. */
const SLIDE = 0.14;
/** Houses in the menu are drawn taller, because its low camera has no labels to keep clear. */
const MENU_STRETCH = 1.9;
/** Camera angles. The long lens in play keeps the rows parallel, so tall blocks lean over others less. */
const FOV = { menu: 36, play: 26 };

interface Block {
  root: Group;
  /** Leans and squashes around the foot of the building. */
  rig: Group;
  level: number;
  cell: number;
  from: { x: number; z: number };
  /** 0 to 1 along the slide. */
  slid: number;
  /** Level it becomes in `nextIn` seconds, when the block it merges with has reached it. */
  next: number | null;
  nextIn: number;
  /** Merged into another block, gone once it has arrived. */
  eaten: boolean;
  /** Seconds before a new block comes out of the ground. */
  wait: number;
  fresh: boolean;
  /** Springs: height as a share of full height, and lean along x and z. */
  tall: number;
  tallSpeed: number;
  leanX: number;
  leanZ: number;
  leanXSpeed: number;
  leanZSpeed: number;
}

const CORNERS = [
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
] as const;
const PUSH: Record<Direction, [number, number]> = {
  left: [-1, 0],
  right: [1, 0],
  up: [0, -1],
  down: [0, 1],
};

/** The dodo in a hard hat. */
function builder(): Dodo {
  const dodo = new Dodo();
  const hat = new Group();
  const shell = clay('#FFB020', { rough: 0.35 });
  part(sphere(0.35, 24), shell, { scale: [1, 0.74, 0.96] }, hat);
  part(cylinder(0.43, 0.45, 0.05, 28), shell, { at: [0.05, 0.01, 0] }, hat);
  part(sphere(0.35, 24), clay('#FFF6E4'), { at: [0, 0.012, 0], scale: [1.03, 0.79, 0.2] }, hat);
  hat.position.set(-0.05, 0.4, 0);
  hat.rotation.z = 0.12;
  // The head is the highest group on the body. The hat hangs on it so that it nods and hops along.
  const body = dodo.children[0]?.children[0];
  const groups = body?.children.filter((child) => child instanceof Group) ?? [];
  groups.sort((a, b) => b.position.y - a.position.y)[0]?.add(hat);
  dodo.scale.setScalar(0.72);
  dodo.rotation.y = -Math.PI / 2 + 0.4;
  return dodo;
}

export function createView(ctx: GameContext) {
  const { stage, fx } = ctx;
  const { scene, camera } = stage;
  const world = group([0, 0, 0], scene);
  const haze = new Fog(HAZE, 20, 60);
  scene.fog = haze;
  const city = buildCity(world);

  /** One of each level, made as the city behind the menu goes up. All at once would freeze a phone at the start. */
  const models: Group[] = [];
  const modelOf = (level: number) => {
    models[level] ??= building(level);
    return models[level];
  };

  const dodo = builder();
  const stand = group([0, 0, 0], world);
  stand.add(dodo);
  let cheering = 0;

  const ring = part(torus(1, 0.028), clay(LIME, { glow: LIME, glowStrength: 1.1 }), { shadow: false }, world);
  ring.rotation.x = Math.PI / 2;
  ring.visible = false;
  let ringAge = 1;
  /** A push against blocks that cannot move: they all give a little and come back. */
  const shove = { x: 0, z: 0, age: 1 };
  /** A milestone waiting for its building to land. */
  let party: { cell: number; level: number; wait: number } | null = null;

  const blocks = new Map<number, Block>();
  /** Where blocks merged into others, so a refund can bring them back out of there. */
  const absorbed = new Map<number, number>();
  const spare = new Map<number, Object3D[]>();
  const box = new Box3();
  const at = new Vector3();
  let portrait = false;
  let stretch = MENU_STRETCH;
  let dusk = 0;
  const duskSky = DUSK.sky.map((c) => new Color(c)) as [Color, Color];
  const daySky = LOOK.sky.map((c) => new Color(c)) as [Color, Color];
  const [top, bottom, light, air] = [new Color(), new Color(), new Color(), new Color()];

  /** Keeps the building for the next block of its level. The renderer never lets go of a mesh it has drawn. */
  function strip(block: Block): void {
    const old = block.rig.children[0];
    if (!old) return;
    block.rig.remove(old);
    const kept = spare.get(block.level);
    if (kept) kept.push(old);
    else spare.set(block.level, [old]);
  }

  function dress(block: Block, level: number): void {
    strip(block);
    block.rig.add(spare.get(level)?.pop() ?? modelOf(level).clone());
    block.level = level;
  }

  function make(tile: Tile, wait: number): Block {
    const root = group([0, 0, 0], world);
    const block: Block = {
      root,
      rig: group([0, 0, 0], root),
      level: levelOf(tile.value),
      cell: tile.cell,
      from: { x: 0, z: 0 },
      slid: 1,
      next: null,
      nextIn: 0,
      eaten: false,
      wait,
      fresh: true,
      tall: reducedMotion() ? 1 : 0,
      tallSpeed: 0,
      leanX: 0,
      leanZ: 0,
      leanXSpeed: 0,
      leanZSpeed: 0,
    };
    const home = absorbed.get(tile.id);
    if (home !== undefined) {
      dress(block, block.level);
      absorbed.delete(tile.id);
      block.fresh = false;
      block.tall = 1;
      block.wait = 0;
      block.cell = home;
      send(block, tile.cell);
    }
    blocks.set(tile.id, block);
    return block;
  }

  function drop(id: number, block: Block): void {
    strip(block);
    world.remove(block.root);
    blocks.delete(id);
  }

  function absorb(id: number, block: Block): void {
    absorbed.set(id, block.cell);
    drop(id, block);
  }

  const spot = (block: Block) => {
    const t = easeOutCubic(block.slid);
    at.set(lerp(block.from.x, plotX(block.cell), t), 0, lerp(block.from.z, plotZ(block.cell), t));
    return at;
  };

  function send(block: Block, cell: number): void {
    const { x, z } = spot(block);
    block.from = { x, z };
    block.cell = cell;
    block.slid = reducedMotion() ? 1 : 0;
  }

  /** The merge itself: the block grows into the next building where it stands. */
  function build(block: Block, level: number): void {
    const before = heightOf(block.level) / heightOf(level);
    dress(block, level);
    block.next = null;
    const roof = roofColor(level);
    const { x, z } = spot(block);
    // Out of the four corners, which leaves the new label clear.
    for (const [sx, sz] of CORNERS) {
      fx.burst(at.set(x + sx * 0.5, heightOf(level) * stretch, z + sz * 0.5), {
        count: 2 + Math.ceil(level / 4),
        color: [roof, LIME, '#FFF6E4'],
        speed: 1.5 + level * 0.08,
        life: 0.55,
        size: 0.1,
        gravity: 8,
        toward: [sx * 1.7, 2.4, sz * 1.7],
        glow: 0.25,
      });
    }
    dust(x, z, 6);
    if (reducedMotion()) return;
    block.tall = before * 0.62;
    block.tallSpeed = 5;
  }

  function dust(x: number, z: number, count: number): void {
    fx.burst(at.set(x, 0.08, z), {
      count,
      color: ['#F1DDBB', '#D9BE96'],
      speed: 2.1,
      life: 0.4,
      size: 0.11,
      drag: 4,
      spread: 0.4,
    });
  }

  /** Ends every slide still running, so the next move starts from a settled board. */
  function settle(): void {
    for (const [id, block] of blocks) {
      if (block.eaten) absorb(id, block);
      else if (block.next !== null) build(block, block.next);
    }
  }

  function sync(tiles: readonly Tile[]): void {
    const present = new Set<number>();
    const opening = blocks.size === 0;
    let added = 0;
    for (const tile of tiles) {
      present.add(tile.id);
      const block = blocks.get(tile.id) ?? make(tile, SLIDE * 0.7 + (opening ? added++ * 0.035 : 0));
      if (block.cell !== tile.cell) send(block, tile.cell);
      const level = levelOf(tile.value);
      if (block.next === null && block.level !== level) dress(block, level);
    }
    for (const [id, block] of blocks) if (!present.has(id) && !block.eaten) drop(id, block);
  }

  function animate(id: number, block: Block, dt: number): void {
    const { root, rig } = block;
    const beforeX = root.position.x;
    const beforeZ = root.position.z;
    block.slid = Math.min(1, block.slid + dt / SLIDE);
    if (block.slid === 1 && block.eaten) {
      absorb(id, block);
      return;
    }
    const moving = block.slid < 1;
    root.position.copy(spot(block));
    const give = Math.sin(shove.age * Math.PI) * 0.1;
    root.position.x += shove.x * give;
    root.position.z += shove.z * give;
    // Hops onto the block it merges with, so the two never cut through each other.
    if (block.eaten) root.position.y = 0.05 + Math.sin(block.slid * Math.PI) * 0.24;
    block.nextIn -= dt;
    if (block.next !== null && block.nextIn <= 0) build(block, block.next);

    if (block.wait > 0) {
      block.wait -= dt;
      rig.visible = block.wait <= 0;
      if (!rig.visible) return;
      dress(block, block.level);
      block.tallSpeed = 9;
      dust(root.position.x, root.position.z, 7);
    }
    const step = Math.min(dt, 1 / 40);
    if (reducedMotion()) {
      rig.rotation.set(0, 0, 0);
      rig.scale.set(1, stretch, 1);
      return;
    }
    block.tallSpeed += ((1 - block.tall) * 430 - block.tallSpeed * 21) * step;
    block.tall += block.tallSpeed * step;
    if (block.fresh && block.tall >= 1) block.fresh = false;
    const wide = block.fresh
      ? clamp(0.5 + block.tall * 0.55, 0.5, 1)
      : 1 + clamp(1 - block.tall, -0.3, 0.6) * 0.22;
    rig.scale.set(wide, Math.max(0.02, block.tall) * stretch, wide);

    const speedX = moving && dt > 0 ? (root.position.x - beforeX) / dt : 0;
    const speedZ = moving && dt > 0 ? (root.position.z - beforeZ) / dt : 0;
    const lean = (speed: number) => clamp(speed * 0.011, -0.2, 0.2);
    block.leanXSpeed += ((lean(speedX) - block.leanX) * 420 - block.leanXSpeed * 17) * step;
    block.leanZSpeed += ((lean(speedZ) - block.leanZ) * 420 - block.leanZSpeed * 17) * step;
    block.leanX += block.leanXSpeed * step;
    block.leanZ += block.leanZSpeed * step;
    rig.rotation.set(-block.leanZ, 0, block.leanX);
  }

  function celebrate(cell: number, level: number): void {
    party = null;
    ringAge = reducedMotion() ? 1 : 0;
    const height = heightOf(level);
    ring.position.set(plotX(cell), height + 0.1, plotZ(cell));
    // From both sides, so the building it is about stays in view.
    for (const side of [-0.95, 0.95]) {
      fx.confetti(at.set(plotX(cell) + side, height + 0.2, plotZ(cell)), 20 + level * 3, 2.6);
    }
  }

  /** Golden hour while playing. The sun goes down once the run is over. */
  function daylight(over: boolean, dt: number): void {
    dusk = approach(dusk, over ? 1 : 0, over ? 1.6 : 5, dt);
    stage.setSky(top.lerpColors(daySky[0], duskSky[0], dusk), bottom.lerpColors(daySky[1], duskSky[1], dusk));
    stage.sun.color.set(LOOK.sun.color).lerp(light.set(DUSK.sun), dusk);
    stage.sun.intensity = lerp(LOOK.sun.intensity, 1.5, dusk);
    stage.setAmbient(
      light.set(LOOK.ambient.sky).lerp(air.set(DUSK.ambient), dusk),
      lerp(LOOK.ambient.intensity, 0.85, dusk),
    );
    haze.color.set(HAZE).lerp(air.set(DUSK.haze), dusk);
    LIT.emissiveIntensity = 0.55 + dusk * 0.9;

    const distance = camera.position.length();
    const steep = clamp((camera.position.y / distance - 0.4) / 0.45, 0, 1);
    haze.near = distance + lerp(4, 2.5, steep);
    haze.far = distance + lerp(58, 15, steep);
  }

  return {
    layout() {
      const { width, height } = stage.viewport;
      portrait = height > width;
      const shown = camera.fov;
      if (ctx.phase === 'menu') {
        camera.fov = FOV.menu;
        box.min.set(-LOT, 0, -LOT);
        box.max.set(LOT, heightOf(TOP_LEVEL) * MENU_STRETCH, LOT);
        // Beside the title on wide screens.
        stage.fit(box, new Vector3(-0.42, portrait ? 0.4 : 0.27, 1), {
          left: portrait ? 0 : width * 0.29,
          right: portrait ? 0 : width * 0.19,
        });
      } else {
        camera.fov = FOV.play;
        const edge = LOT + 0.12;
        box.min.set(-edge, 0, -PITCH * 2);
        box.max.set(edge, heightOf(TOP_LEVEL), LOT + 0.26);
        const side = portrait ? -8 : 0;
        // The refund button stands beside the board there, see style.css.
        const low = height <= 560 && width >= height * 1.5;
        stage.fit(box, new Vector3(0, 1, portrait ? 0.42 : 0.36), {
          bottom: low ? 16 - stage.insets.bottom : 0,
          left: side,
          right: side,
        });
      }
      camera.fov = shown;
      camera.updateProjectionMatrix();
      stage.shadowArea(new Vector3(0, 0, -0.4), 8);
    },

    render(_prev: State, curr: State, _alpha: number, dt: number) {
      const still = ctx.phase === 'paused' ? 0 : dt;
      const menu = ctx.phase === 'menu';
      stretch = approach(stretch, menu ? MENU_STRETCH : 1, 8, dt);
      camera.fov = reducedMotion()
        ? FOV[menu ? 'menu' : 'play']
        : approach(camera.fov, FOV[menu ? 'menu' : 'play'], 4.5, dt);
      camera.updateProjectionMatrix();
      sync(curr.tiles);
      // The towers above $1B, before a run can need them.
      if (
        blocks.size > 0 &&
        [...blocks.values()].every((block) => block.wait <= 0) &&
        models.length <= TOP_LEVEL
      ) {
        modelOf(models.length);
      }
      shove.age = Math.min(1, shove.age + still / 0.16);
      for (const [id, block] of blocks) animate(id, block, still);
      city.update(still, dusk);
      daylight(curr.phase === 'over', dt);

      cheering = Math.max(0, cheering - still);
      if (menu) stand.position.set(portrait ? 0.9 : -0.35, STREET_Y, 3.7);
      else if (portrait) stand.position.set(-1.9, STREET_Y, 3.8);
      else stand.position.set(-3.45, STREET_Y, 2.2);
      // Leans back to look up at the player.
      stand.rotation.x = menu ? 0 : -0.5;
      dodo.pose = curr.phase === 'over' ? 'hit' : cheering > 0 || curr.phase === 'won' ? 'cheer' : 'idle';
      dodo.pace = dodo.pose === 'cheer' ? 2.2 : 1.2;
      dodo.update(still);

      if (party) {
        party.wait -= still;
        if (party.wait <= 0) celebrate(party.cell, party.level);
      }
      ringAge = Math.min(1, ringAge + still / 0.6);
      ring.visible = ringAge < 1;
      const spread = 0.65 + easeOutCubic(ringAge) * 1.35;
      ring.scale.set(spread, spread, Math.max(0.01, 1 - ringAge));
    },

    /** Forgets the last run's blocks, whose ids the next run uses again. */
    clear() {
      for (const [id, block] of blocks) drop(id, block);
      absorbed.clear();
      party = null;
    },
    moved(merges: Merge[]) {
      settle();
      absorbed.clear();
      for (const { id, eaten, cell, value } of merges) {
        const keeper = blocks.get(id);
        if (keeper) {
          keeper.next = levelOf(value);
          keeper.nextIn = reducedMotion() ? 0 : SLIDE;
        }
        const guest = blocks.get(eaten);
        if (!guest) continue;
        guest.eaten = true;
        send(guest, cell);
      }
    },
    refunded() {
      settle();
    },
    nudge(direction: Direction) {
      if (reducedMotion() || shove.age < 1) return;
      [shove.x, shove.z] = PUSH[direction];
      shove.age = 0;
    },
    cheer(seconds: number) {
      cheering = Math.max(cheering, seconds);
    },
    milestone(cell: number, value: number) {
      party = { cell, level: levelOf(value), wait: reducedMotion() ? 0 : SLIDE };
    },
  };
}
